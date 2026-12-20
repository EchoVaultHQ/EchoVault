//! Loads Apple's Android libraries into this process with libhybris, the Android linker for
//! glibc systems.

use libloading::os::unix::{Library, RTLD_GLOBAL, RTLD_NOW};
use std::ffi::{CStr, CString, c_char, c_int, c_void};
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

type DlOpen = unsafe extern "C" fn(*const c_char, c_int) -> *mut c_void;
type DlSym = unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void;
type DlError = unsafe extern "C" fn() -> *const c_char;
type Hook = unsafe extern "C" fn(*const c_char, *const c_char) -> *mut c_void;
type SetHook = unsafe extern "C" fn(Hook);

/// Apple's libraries, loaded, and the Android linker's lookup into them.
pub struct Android {
    dlsym: DlSym,
    /// libstoreservicescore.so, libandroidappmusic.so and libCoreFP.so, searched in order.
    handles: [*mut c_void; 3],
}

// SAFETY: library handles are process-wide tokens; android_dlsym may be called from any thread.
unsafe impl Send for Android {}
// SAFETY: as above; nothing in Android is mutated after load.
unsafe impl Sync for Android {}

impl Android {
    /// Loads libhybris-core.so from `core`, then Apple's libraries from `lib64`. Process-wide
    /// and permanent: libhybris cannot be unloaded. Call once.
    pub fn load(core: &Path, linker_dir: &Path, lib64: &Path) -> Result<Android, String> {
        set_environment(linker_dir, lib64);

        // SAFETY: libhybris-core.so's initialisers only set up its own state; it stays loaded.
        let core_lib = unsafe { Library::open(Some(core), RTLD_NOW | RTLD_GLOBAL) }
            .map_err(|e| format!("cannot load {}: {e}", core.display()))?;
        // SAFETY: the types match libhybris's exports (android_dlopen and friends).
        let (dlopen, dlsym, dlerror, set_hook) = unsafe {
            (
                export::<DlOpen>(&core_lib, b"android_dlopen\0")?,
                export::<DlSym>(&core_lib, b"android_dlsym\0")?,
                export::<DlError>(&core_lib, b"android_dlerror\0")?,
                export::<SetHook>(&core_lib, b"hybris_set_hook_callback\0")?,
            )
        };
        let _ = core_lib.into_raw();
        // SAFETY: `hook` is a valid callback for the life of the process.
        unsafe { set_hook(hook) };

        let open = |name: &CStr, flags: c_int| -> *mut c_void {
            // SAFETY: a NUL-terminated name; android_dlopen returns NULL on failure.
            unsafe { dlopen(name.as_ptr(), flags) }
        };
        let why = || {
            // SAFETY: android_dlerror returns NULL or a NUL-terminated message.
            let e = unsafe { dlerror() };
            if e.is_null() {
                "unknown error".to_owned()
            } else {
                // SAFETY: non-NULL and NUL-terminated.
                unsafe { CStr::from_ptr(e) }.to_string_lossy().into_owned()
            }
        };

        // libandroidappmusic.so needs libCoreFP.so and libstoreservicescore.so loaded first.
        let corefp = open(c"libCoreFP.so", RTLD_NOW);
        if corefp.is_null() {
            log::warn!("libCoreFP.so did not load: {}", why());
        }
        open(c"libstoreservicescore.so", RTLD_NOW | RTLD_GLOBAL);
        if open(c"libandroidappmusic.so", RTLD_NOW).is_null() {
            return Err(format!("cannot load libandroidappmusic.so: {}", why()));
        }
        // Then by path, global, with the C runtime ahead of them so the symbol version checks
        // pass. These return the handles symbols are looked up in.
        for name in ["libdl.so", "libc.so", "libm.so"] {
            open(&path_in(lib64, name)?, RTLD_NOW | RTLD_GLOBAL);
        }
        let ssc = open(
            &path_in(lib64, "libstoreservicescore.so")?,
            RTLD_NOW | RTLD_GLOBAL,
        );
        if ssc.is_null() {
            return Err(format!("cannot load libstoreservicescore.so: {}", why()));
        }
        let apm = open(
            &path_in(lib64, "libandroidappmusic.so")?,
            RTLD_NOW | RTLD_GLOBAL,
        );
        if apm.is_null() {
            return Err(format!("cannot load libandroidappmusic.so: {}", why()));
        }
        Ok(Android {
            dlsym,
            handles: [ssc, apm, corefp],
        })
    }

    /// The address of `name` in Apple's libraries, or an error naming it.
    pub fn symbol(&self, name: &CStr) -> Result<*mut c_void, String> {
        self.handles
            .iter()
            .filter(|h| !h.is_null())
            // SAFETY: a loaded library handle and a NUL-terminated name.
            .map(|&h| unsafe { (self.dlsym)(h, name.as_ptr()) })
            .find(|p| !p.is_null())
            .ok_or_else(|| {
                format!(
                    "Apple's libraries have no {}; reinstall the FairPlay libraries",
                    name.to_string_lossy()
                )
            })
    }
}

/// What libhybris-core and Bionic read from the environment.
fn set_environment(linker_dir: &Path, lib64: &Path) {
    let set = |key: &str, value: &Path, overwrite: bool| {
        if overwrite || std::env::var_os(key).is_none() {
            // SAFETY: runs once, before Apple's libraries exist; EchoVault reads none of these
            // variables, so no thread reads them concurrently.
            unsafe { std::env::set_var(key, value) };
        }
    };
    // libhybris-core loads its linker shim (q.so) from here.
    set("HYBRIS_LINKER_DIR", linker_dir, true);
    // Bionic's own libraries (libc, libm, libz, libcurl, ...) come from lib64.
    set("HYBRIS_LD_LIBRARY_PATH", lib64, true);
    set("HYBRIS_ANDROID_LIB64", lib64, true);
    // Bionic warns on every time-zone lookup without these. Neither holds tzdata.
    set("ANDROID_ROOT", &lib64.join(".."), false);
    set("ANDROID_DATA", &lib64.join("../../data"), false);
    // Resolve names through the system resolver, not Android's netd.
    set("ANDROID_DNS_MODE", Path::new("local"), true);
}

fn path_in(dir: &Path, name: &str) -> Result<CString, String> {
    CString::new(dir.join(name).as_os_str().as_bytes())
        .map_err(|_| format!("{} contains a NUL byte", dir.display()))
}

/// # Safety
/// `T` is the export's real function pointer type.
unsafe fn export<T: Copy>(lib: &Library, name: &[u8]) -> Result<T, String> {
    // SAFETY: per the caller.
    unsafe { lib.get::<T>(name) }
        .map(|s| *s)
        .map_err(|e| format!("libhybris-core.so: {e}"))
}

/// libhybris asks this first for every symbol an Android library imports. Two libc
/// functions Apple's libraries import are missing from the Bionic libc.so they ship with;
/// name lookups are replaced so unreachable CDN addresses are skipped.
unsafe extern "C" fn hook(symbol: *const c_char, _requester: *const c_char) -> *mut c_void {
    if symbol.is_null() {
        return std::ptr::null_mut();
    }
    // SAFETY: libhybris passes a NUL-terminated symbol name.
    match unsafe { CStr::from_ptr(symbol) }.to_bytes() {
        b"__register_atfork" => register_atfork as *mut c_void,
        b"__memchr_chk" => memchr_chk as *mut c_void,
        // Reachable addresses first: see dns.rs.
        b"getaddrinfo" => super::dns::getaddrinfo as *mut c_void,
        b"freeaddrinfo" => super::dns::freeaddrinfo as *mut c_void,
        _ => std::ptr::null_mut(),
    }
}

/// Nothing here forks, so fork handlers never run.
unsafe extern "C" fn register_atfork(
    _prepare: *const c_void,
    _parent: *const c_void,
    _child: *const c_void,
    _dso: *const c_void,
) -> c_int {
    0
}

/// `memchr` with Bionic's destination-size check, which is dropped.
unsafe extern "C" fn memchr_chk(s: *const c_void, c: c_int, n: usize, _size: usize) -> *mut c_void {
    // SAFETY: the caller passes a buffer of at least `n` bytes, as for memchr.
    unsafe { libc::memchr(s, c, n) }
}
