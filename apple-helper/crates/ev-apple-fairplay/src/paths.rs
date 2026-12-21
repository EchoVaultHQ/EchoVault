use std::env;
use std::path::{Path, PathBuf};

const LIBRARY: &str = "libhybris-core.so";

/// Where libhybris-core.so (the Android linker), the hybris linker shim, Apple's Android libraries and the
/// saved FairPlay session live.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Paths {
    /// libhybris-core.so.
    pub library: PathBuf,
    /// Directory holding the hybris linker shim (q.so).
    pub linker_dir: PathBuf,
    /// rootfs/system/lib64 with the Android libraries.
    pub lib64_dir: PathBuf,
    /// The session directory (device-id, session-ready, MUSIC_TOKEN, STOREFRONT_ID, mpl_db/).
    pub base_dir: PathBuf,
}

/// Directories discovery looks in. Separate from the environment for tests.
#[derive(Default)]
pub(crate) struct Roots {
    /// Directory of the running executable (installed: ~/.local/lib/echovault-apple).
    pub exe_dir: Option<PathBuf>,
    /// Default install directory, ~/.local/lib/echovault-apple.
    pub install_dir: Option<PathBuf>,
    /// User config directory ($XDG_CONFIG_HOME or ~/.config).
    pub config_dir: Option<PathBuf>,
    /// Working directory, for the repo layout (android/, resources/apple/).
    pub cwd: Option<PathBuf>,
}

impl Roots {
    fn from_env() -> Roots {
        let home = env::var_os("HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute());
        // $XDG_CONFIG_HOME when absolute, else ~/.config (the XDG rule).
        let config_dir = env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| home.as_ref().map(|h| h.join(".config")));
        Roots {
            exe_dir: env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(Path::to_path_buf)),
            install_dir: home.map(|h| h.join(".local/lib/echovault-apple")),
            config_dir,
            cwd: env::current_dir().ok(),
        }
    }

    fn app_drm_dir(&self) -> Option<PathBuf> {
        self.config_dir
            .as_ref()
            .map(|c| c.join("echovault").join("apple").join("fairplay"))
    }
}

impl Paths {
    /// Finds the installed layout (~/.local/lib/echovault-apple + ~/.config/echovault/apple/fairplay) or a repo
    /// checkout's (android/ or resources/apple/ under the working directory). None when libhybris-core.so
    /// or the session directory is missing. The linker and lib64 directories are only
    /// resolved here; [`crate::FairPlay::start`] checks that they exist.
    pub fn discover() -> Option<Paths> {
        Self::discover_in(&Roots::from_env())
    }

    pub(crate) fn discover_in(roots: &Roots) -> Option<Paths> {
        let mut lib_dirs: Vec<PathBuf> = Vec::new();
        lib_dirs.extend(roots.exe_dir.clone());
        lib_dirs.extend(roots.install_dir.clone());
        if let Some(cwd) = &roots.cwd {
            lib_dirs.push(cwd.join("android"));
            lib_dirs.push(cwd.join("resources").join("apple"));
        }
        let drm_dir = lib_dirs.into_iter().find(|d| d.join(LIBRARY).is_file())?;

        // The session lives in ~/.config/echovault/apple/fairplay/files; a checkout without one uses
        // files/ next to the library. On a fresh install before the first sign-in, files/ may
        // not exist yet; keep the per-user path so Account can initialize and create it on sign-in.
        let base_dir = roots
            .app_drm_dir()
            .map(|d| d.join("files"))
            .into_iter()
            .chain([drm_dir.join("files")])
            .find(|d| d.is_dir())
            .or_else(|| roots.app_drm_dir().map(|d| d.join("files")))?;

        Some(Paths {
            library: drm_dir.join(LIBRARY),
            linker_dir: linker_dir(roots, &drm_dir, &base_dir),
            lib64_dir: lib64_dir(roots, &base_dir),
            base_dir,
        })
    }
}

fn parent(dir: &Path) -> &Path {
    dir.parent().unwrap_or(dir)
}

/// The Android libraries: rootfs/system/lib64 beside the session, else the app's drm dir.
fn lib64_dir(roots: &Roots, base_dir: &Path) -> PathBuf {
    let cand = parent(base_dir).join("rootfs/system/lib64");
    if cand.exists() {
        return cand;
    }
    roots
        .app_drm_dir()
        .map(|d| d.join("rootfs/system/lib64"))
        .filter(|d| d.exists())
        .unwrap_or(cand)
}

/// The hybris linker shim directory (q.so): the first hybris-linker/ that exists next to the
/// executable, next to the library, beside the session or in the app's drm dir.
fn linker_dir(roots: &Roots, drm_dir: &Path, base_dir: &Path) -> PathBuf {
    let fallback = parent(base_dir).join("hybris-linker");
    roots
        .exe_dir
        .iter()
        .map(|d| d.join("hybris-linker"))
        .chain([drm_dir.join("hybris-linker"), fallback.clone()])
        .chain(roots.app_drm_dir().map(|d| d.join("hybris-linker")))
        .find(|d| d.exists())
        .unwrap_or(fallback)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;
    use std::fs;

    fn touch(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"").unwrap();
    }

    #[test]
    fn installed_layout() {
        let t = TempDir::new("paths-installed");
        let install = t.0.join("home/.local/lib/echovault-apple");
        let config = t.0.join("home/.config");
        let drm = config.join("echovault/apple/fairplay");
        touch(&install.join(LIBRARY));
        touch(&install.join("hybris-linker/q.so"));
        fs::create_dir_all(drm.join("files")).unwrap();
        fs::create_dir_all(drm.join("rootfs/system/lib64")).unwrap();
        // A repo checkout in the working directory must not win over the install.
        touch(&t.0.join("repo/android").join(LIBRARY));

        let roots = Roots {
            exe_dir: Some(t.0.join("home/.cargo/bin")),
            install_dir: Some(install.clone()),
            config_dir: Some(config),
            cwd: Some(t.0.join("repo")),
        };
        assert_eq!(
            Paths::discover_in(&roots).unwrap(),
            Paths {
                library: install.join(LIBRARY),
                linker_dir: install.join("hybris-linker"),
                lib64_dir: drm.join("rootfs/system/lib64"),
                base_dir: drm.join("files"),
            }
        );

        // Running the installed binary: the executable's directory is the install directory.
        let roots = Roots {
            exe_dir: Some(install.clone()),
            install_dir: None,
            ..roots
        };
        assert_eq!(
            Paths::discover_in(&roots).unwrap().library,
            install.join(LIBRARY)
        );
    }

    #[test]
    fn repo_layout_without_config() {
        let t = TempDir::new("paths-repo");
        let drm = t.0.join("repo/android");
        touch(&drm.join(LIBRARY));
        touch(&drm.join("hybris-linker/q.so"));
        fs::create_dir_all(drm.join("files")).unwrap();
        let config = t.0.join("config");
        fs::create_dir_all(config.join("echovault/apple/fairplay/rootfs/system/lib64")).unwrap();

        let roots = Roots {
            config_dir: Some(config.clone()),
            cwd: Some(t.0.join("repo")),
            ..Roots::default()
        };
        assert_eq!(
            Paths::discover_in(&roots).unwrap(),
            Paths {
                library: drm.join(LIBRARY),
                linker_dir: drm.join("hybris-linker"),
                // Not next to android/files, so the per-user rootfs is used.
                lib64_dir: config.join("echovault/apple/fairplay/rootfs/system/lib64"),
                base_dir: drm.join("files"),
            }
        );
    }

    #[test]
    fn fallbacks_when_linker_and_lib64_are_missing() {
        let t = TempDir::new("paths-fallback");
        let dist = t.0.join("repo/resources/apple");
        touch(&dist.join(LIBRARY));
        fs::create_dir_all(dist.join("files")).unwrap();
        let roots = Roots {
            cwd: Some(t.0.join("repo")),
            ..Roots::default()
        };
        let paths = Paths::discover_in(&roots).unwrap();
        assert_eq!(paths.linker_dir, dist.join("hybris-linker"));
        assert_eq!(paths.lib64_dir, dist.join("rootfs/system/lib64"));
    }

    #[test]
    fn none_without_library_or_session_dir() {
        let t = TempDir::new("paths-none");
        let config = t.0.join("config");
        fs::create_dir_all(config.join("echovault/apple/fairplay/files")).unwrap();
        let mut roots = Roots {
            exe_dir: Some(t.0.join("bin")),
            install_dir: Some(t.0.join("lib")),
            config_dir: Some(config),
            cwd: Some(t.0.clone()),
        };
        assert_eq!(Paths::discover_in(&roots), None);

        touch(&t.0.join("lib").join(LIBRARY));
        roots.config_dir = None;
        assert_eq!(Paths::discover_in(&roots), None);
    }

    #[test]
    fn fresh_install_before_session_dir_exists() {
        let t = TempDir::new("paths-fresh");
        let install = t.0.join("home/.local/lib/echovault-apple");
        let config = t.0.join("home/.config");
        touch(&install.join(LIBRARY));
        let roots = Roots {
            exe_dir: Some(install.clone()),
            install_dir: Some(install),
            config_dir: Some(config.clone()),
            ..Roots::default()
        };
        let paths = Paths::discover_in(&roots).unwrap();
        assert_eq!(paths.base_dir, config.join("echovault/apple/fairplay/files"));
        assert_eq!(
            paths.lib64_dir,
            config.join("echovault/apple/fairplay/rootfs/system/lib64")
        );
    }
}
