//! Signing out on disk: a durable request marker,
//! the account (or device) files removed, then the consumed requests removed and the
//! directory synced. A request left behind by a crash is completed before the next session.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// How much a sign-out removes. An account sign-out keeps the device identity, so signing
/// in again here normally needs no code; a device sign-out ("Forget This Device") removes
/// it too. Ordered: device wins when requests merge.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Scope {
    Account,
    Device,
}

impl Scope {
    fn name(self) -> &'static str {
        match self {
            Scope::Account => "account",
            Scope::Device => "device",
        }
    }

    /// A marker exists, so it asks for at least an account sign-out: anything other than
    /// "device" (the old "1", empty, unreadable) is an account sign-out.
    fn parse(text: &[u8]) -> Scope {
        if String::from_utf8_lossy(text).trim() == "device" {
            Scope::Device
        } else {
            Scope::Account
        }
    }
}

const MARKER: &str = "logout-pending";
const BACKSTOP_PREFIX: &str = "logout-pending.backstop-";
/// An uncommitted backstop write older than this is abandoned.
const STALE_TMP_AGE: Duration = Duration::from_secs(5 * 60);

/// `logout-pending.backstop-<32 lowercase hex>`, with `.tmp` when `tmp`
/// (crash-recovery backstop markers).
fn is_backstop(name: &str, tmp: bool) -> bool {
    let Some(rest) = name.strip_prefix(BACKSTOP_PREFIX) else {
        return false;
    };
    let Some(hex) = (if tmp {
        rest.strip_suffix(".tmp")
    } else {
        Some(rest)
    }) else {
        return false;
    };
    hex.len() == 32 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Every sign-out request on disk, merged.
#[derive(Debug, Default)]
pub(crate) struct Pending {
    pub(crate) scope: Option<Scope>,
    files: Vec<PathBuf>,
}

/// Lists the sign-out requests in `dir`. A missing directory has none.
pub(crate) fn pending(dir: &Path) -> io::Result<Pending> {
    let mut p = Pending::default();
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(p),
        Err(e) => return Err(e),
    };
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if (name != MARKER && !is_backstop(name, false))
            || entry.file_type().is_ok_and(|t| t.is_dir())
        {
            continue;
        }
        let path = entry.path();
        let scope = Scope::parse(&fs::read(&path).unwrap_or_default());
        p.scope = p.scope.max(Some(scope));
        p.files.push(path);
    }
    Ok(p)
}

/// Whether a sign-out request is on disk. An unreadable directory counts as pending: no
/// session may be used while that is unknown.
pub(crate) fn has_pending(dir: &Path) -> bool {
    pending(dir).map_or(true, |p| p.scope.is_some())
}

/// Durably records a sign-out request before anything is deleted, merged with a marker
/// that is already there (device wins). An error means nothing was recorded.
pub(crate) fn mark_pending(dir: &Path, scope: Scope) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let path = dir.join(MARKER);
    let scope = match fs::read(&path) {
        Ok(text) => scope.max(Scope::parse(&text)),
        Err(_) => scope,
    };
    write_durable(&path, scope.name().as_bytes())
}

/// The Apple account: login database, tokens, session marker, FairPlay's per-account key
/// files (40 upper-case hex digits) and the sign-in pause.
fn account_files(dir: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = [
        "mpl_db",
        "STOREFRONT_ID",
        "MUSIC_TOKEN",
        "drm-state",
        crate::session::SESSION_READY,
        "2fa.txt",
        crate::signin::PAUSE_FILE,
    ]
    .iter()
    .map(|name| dir.join(name))
    .collect();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let key_file = name.to_str().is_some_and(|n| {
                n.len() == 40 && n.bytes().all(|b| matches!(b, b'0'..=b'9' | b'A'..=b'F'))
            });
            if key_file && !entry.file_type().is_ok_and(|t| t.is_dir()) {
                paths.push(entry.path());
            }
        }
    }
    paths
}

/// The device identity Apple recognises the machine by.
fn device_files(dir: &Path) -> Vec<PathBuf> {
    ["device-id", "adi.pb", "IC-Info.sids", "fsi.pdat"]
        .iter()
        .map(|name| dir.join(name))
        .collect()
}

fn remove_all(path: &Path) -> io::Result<()> {
    let result = match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(e) => Err(e),
    };
    match result {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

/// Removes a scope's files. Every file is tried; the first error is returned.
fn delete_scope(dir: &Path, scope: Scope) -> io::Result<()> {
    let mut paths = account_files(dir);
    if scope == Scope::Device {
        paths.extend(device_files(dir));
    }
    let mut first = None;
    for path in paths {
        if let Err(e) = remove_all(&path) {
            first.get_or_insert(e);
        }
    }
    first.map_or(Ok(()), Err)
}

/// Completes every sign-out request on disk: delete the merged scope,
/// remove exactly the request files consumed, sync the directory. A request written while
/// a pass runs has a new name and is picked up by the next round. Returns the scope done.
pub(crate) fn complete(dir: &Path) -> io::Result<Option<Scope>> {
    let mut done = None;
    for _ in 0..8 {
        let p = pending(dir)?;
        let Some(scope) = p.scope else {
            if done.is_some() {
                sync_dir(dir)?;
                remove_stale_tmp(dir);
            }
            return Ok(done);
        };
        delete_scope(dir, scope)?;
        for file in &p.files {
            remove_all(file)?;
        }
        done = done.max(Some(scope));
    }
    Err(io::Error::other("sign-out requests keep arriving"))
}

/// Drops uncommitted backstop writes old enough to be abandoned.
fn remove_stale_tmp(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let stale = entry
            .file_name()
            .to_str()
            .is_some_and(|n| is_backstop(n, true))
            && entry.metadata().and_then(|m| m.modified()).is_ok_and(|t| {
                SystemTime::now().duration_since(t).unwrap_or_default() > STALE_TMP_AGE
            });
        if stale {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Writes data so it survives a crash: temp file, fsync, rename, directory fsync.
fn write_durable(path: &Path, data: &[u8]) -> io::Result<()> {
    crate::session::write_private(path, data)?;
    sync_dir(path.parent().unwrap_or(Path::new(".")))
}

fn sync_dir(dir: &Path) -> io::Result<()> {
    File::open(dir)?.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;

    const BACKSTOP: &str = "logout-pending.backstop-0123456789abcdef0123456789abcdef";

    fn session(dir: &Path) {
        fs::create_dir_all(dir.join("mpl_db")).unwrap();
        for name in [
            "mpl_db/accounts.sqlitedb",
            "STOREFRONT_ID",
            "MUSIC_TOKEN",
            "drm-state",
            "session-ready",
            "2fa.txt",
            "signin-pause",
            "33F633BF6AC7D676168B84C3594A7941AF2BEC09",
            "device-id",
            "adi.pb",
            "IC-Info.sids",
            "fsi.pdat",
            "unrelated.txt",
            "33f633bf6ac7d676168b84c3594a7941af2bec09",
        ] {
            fs::write(dir.join(name), b"x").unwrap();
        }
    }

    fn exists(dir: &Path, name: &str) -> bool {
        dir.join(name).exists()
    }

    #[test]
    fn account_sign_out_keeps_the_device() {
        let t = TempDir::new("signout-account");
        session(&t.0);
        assert!(!has_pending(&t.0));
        mark_pending(&t.0, Scope::Account).unwrap();
        assert!(has_pending(&t.0));
        assert_eq!(fs::read_to_string(t.0.join(MARKER)).unwrap(), "account");
        assert_eq!(complete(&t.0).unwrap(), Some(Scope::Account));
        let gone = [
            "mpl_db",
            "STOREFRONT_ID",
            "MUSIC_TOKEN",
            "drm-state",
            "session-ready",
            "2fa.txt",
            "signin-pause",
            "33F633BF6AC7D676168B84C3594A7941AF2BEC09",
            MARKER,
        ];
        for f in gone {
            assert!(!exists(&t.0, f), "{f} survived");
        }
        let kept = [
            "device-id",
            "adi.pb",
            "IC-Info.sids",
            "fsi.pdat",
            "unrelated.txt",
            "33f633bf6ac7d676168b84c3594a7941af2bec09",
        ];
        for f in kept {
            assert!(exists(&t.0, f), "{f} removed");
        }
        assert!(!has_pending(&t.0) && complete(&t.0).unwrap().is_none());
    }

    #[test]
    fn requests_merge_and_device_wins() {
        let t = TempDir::new("signout-merge");
        session(&t.0);
        fs::write(t.0.join(BACKSTOP), b"device").unwrap();
        fs::write(t.0.join(format!("{BACKSTOP}.tmp")), b"device").unwrap();
        fs::write(t.0.join("logout-pending.backstop-nothex"), b"device").unwrap();
        mark_pending(&t.0, Scope::Account).unwrap();
        assert_eq!(pending(&t.0).unwrap().scope, Some(Scope::Device));
        assert_eq!(complete(&t.0).unwrap(), Some(Scope::Device));
        for gone in ["device-id", "adi.pb", "IC-Info.sids", "fsi.pdat", BACKSTOP] {
            assert!(!exists(&t.0, gone), "{gone} survived");
        }
        // Not requests: a fresh .tmp (uncommitted) and a malformed name.
        assert!(exists(&t.0, &format!("{BACKSTOP}.tmp")));
        assert!(exists(&t.0, "logout-pending.backstop-nothex"));
        assert!(exists(&t.0, "unrelated.txt"));

        // An existing device marker is not weakened by a later account request.
        mark_pending(&t.0, Scope::Device).unwrap();
        mark_pending(&t.0, Scope::Account).unwrap();
        assert_eq!(fs::read_to_string(t.0.join(MARKER)).unwrap(), "device");
        assert!(!exists(&t.0, &format!("{MARKER}.tmp")));
    }

    #[test]
    fn unreadable_scope_is_an_account_sign_out() {
        assert_eq!(Scope::parse(b"1"), Scope::Account);
        assert_eq!(Scope::parse(b""), Scope::Account);
        assert_eq!(Scope::parse(b" device\n"), Scope::Device);
        let t = TempDir::new("signout-missing");
        assert!(!has_pending(&t.0.join("nope")));
    }
}
