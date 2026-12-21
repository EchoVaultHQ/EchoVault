//! Apple's Android FairPlay libraries, driven from Rust.
//!
//! libhybris-core.so (the Android linker for glibc) loads libstoreservicescore.so,
//! libandroidappmusic.so and libCoreFP.so into this process. [`apple`] resolves the C++
//! functions EchoVault calls by their mangled names, [`abi`] lays out the NDK libc++ types they
//! take, and [`client`] runs the session: sign-in, the playback lease, tokens, key contexts
//! and sample decryption. The `extern "C"` functions at the bottom fill [`crate::ffi::Api`].

mod abi;
mod apple;
mod client;
mod dns;
mod loader;
mod recovery;

use crate::ffi::{self, AuthCallback, DrmConfig};
use crate::lock;
use apple::Apple;
use client::Client;
use loader::Android;
use std::ffi::{CStr, CString, OsStr, c_char, c_int, c_uint, c_ulong, c_void};
use std::os::unix::ffi::OsStrExt;
use std::panic::{AssertUnwindSafe, catch_unwind, resume_unwind};
use std::path::Path;
use std::ptr;
use std::sync::{Mutex, OnceLock};

unsafe extern "C" {
    /// guard.c: calls `body(ctx)`; 0 when it returned, 1 when Apple's code aborted in it.
    fn echovault_guarded_call(body: unsafe extern "C" fn(*mut c_void), ctx: *mut c_void) -> c_int;
}

/// Apple's code aborted (an uncaught C++ exception) inside a guarded call.
#[derive(Debug)]
pub struct Aborted;

/// Runs `f`, returning [`Aborted`] instead of ending the process when Apple's code aborts in
/// it. `f` must hold nothing that needs dropping across its calls into Apple's code: an abort
/// skips the rest of it without unwinding.
pub(crate) fn guarded<R, F: FnOnce() -> R>(f: F) -> Result<R, Aborted> {
    type State<F, R> = (Option<F>, Option<std::thread::Result<R>>);

    unsafe extern "C" fn body<R, F: FnOnce() -> R>(ctx: *mut c_void) {
        // SAFETY: ctx is the State below, borrowed for this call alone.
        let state = unsafe { &mut *ctx.cast::<State<F, R>>() };
        if let Some(f) = state.0.take() {
            state.1 = Some(catch_unwind(AssertUnwindSafe(f)));
        }
    }

    let mut state: State<F, R> = (Some(f), None);
    // SAFETY: body matches the state's types, and the state outlives the call.
    let aborted = unsafe { echovault_guarded_call(body::<R, F>, (&raw mut state).cast()) } != 0;
    match state.1 {
        Some(Ok(r)) if !aborted => Ok(r),
        Some(Err(panic)) => resume_unwind(panic),
        _ => Err(Aborted),
    }
}

/// The FairPlay application certificate Apple's Android app sends with key requests.
pub(crate) const FAIRPLAY_CERT: &CStr = match CStr::from_bytes_with_nul(
    concat!(
        "MIIEzjCCA7agAwIBAgIIAXAVjHFZDjgwDQYJKoZIhvcNAQEFBQAwfzELMAkGA1UEBhMCVVMxEzAR",
        "BgNVBAoMCkFwcGxlIEluYy4xJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5",
        "MTMwMQYDVQQDDCpBcHBsZSBLZXkgU2VydmljZXMgQ2VydGlmaWNhdGlvbiBBdXRob3JpdHkwHhcN",
        "MTIwNzI1MTgwMjU4WhcNMTQwNzI2MTgwMjU4WjAwMQswCQYDVQQGEwJVUzESMBAGA1UECgwJQXBw",
        "bGUgSW5jMQ0wCwYDVQQDDARGUFMxMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCqZ9IbMt0J",
        "0dTKQN4cUlfeQRY9bcnbnP95HFv9A16Yayh4xQzRLAQqVSmisZtBK2/nawZcDmcs+XapBojRb+jD",
        "M4Dzk6/Ygdqo8LoA+BE1zipVyalGLj8Y86hTC9QHX8i05oWNCDIlmabjjWvFBoEOk+ezOAPg8c0S",
        "ET38x5u+TwIDAQABo4ICHzCCAhswHQYDVR0OBBYEFPP6sfTWpOQ5Sguf5W3Y0oibbEc3MAwGA1Ud",
        "EwEB/wQCMAAwHwYDVR0jBBgwFoAUY+RHVMuFcVlGLIOszEQxZGcDLL4wgeIGA1UdIASB2jCB1zCB",
        "1AYJKoZIhvdjZAUBMIHGMIHDBggrBgEFBQcCAjCBtgyBs1JlbGlhbmNlIG9uIHRoaXMgY2VydGlm",
        "aWNhdGUgYnkgYW55IHBhcnR5IGFzc3VtZXMgYWNjZXB0YW5jZSBvZiB0aGUgdGhlbiBhcHBsaWNh",
        "YmxlIHN0YW5kYXJkIHRlcm1zIGFuZCBjb25kaXRpb25zIG9mIHVzZSwgY2VydGlmaWNhdGUgcG9s",
        "aWN5IGFuZCBjZXJ0aWZpY2F0aW9uIHByYWN0aWNlIHN0YXRlbWVudHMuMDUGA1UdHwQuMCwwKqAo",
        "oCaGJGh0dHA6Ly9jcmwuYXBwbGUuY29tL2tleXNlcnZpY2VzLmNybDAOBgNVHQ8BAf8EBAMCBSAw",
        "FAYLKoZIhvdjZAYNAQUBAf8EAgUAMBsGCyqGSIb3Y2QGDQEGAQH/BAkBAAAAAQAAAAEwKQYLKoZI",
        "hvdjZAYNAQMBAf8EFwF+bjsY57ASVFmeehD2bdu6HLGBxeC2MEEGCyqGSIb3Y2QGDQEEAQH/BC8B",
        "HrKviHJf/Se/ibc7T0/55Bt1GePzaYBVfgF3ZiNuV93z8P3qsawAqAXzzh9o5DANBgkqhkiG9w0B",
        "AQUFAAOCAQEAVGyCtuLYcYb/aPijBCtaemxuV0IokXJn3EgmwYHZynaR6HZmeGRUp9p3f8EXu6XP",
        "SekKCCQi+a86hXX9RfnGEjRdvtP+jts5MDSKuUIoaqce8cLX2dpUOZXdf3lR0IQM0kXHb5boNGBs",
        "mbTLVifqeMsexfZryGw2hE/4WDOJdGQm1gMJZU4jP1b/HSLNIUhHWAaMeWtcJTPRBucR4urAtvvt",
        "OWD88mriZNHG+veYw55b+qA36PSqDPMbku9xTY7fsMa6mxIRmwULQgi8nOk1wNhw3ZO0qUKtaCO3",
        "gSqWdloecxpxUQSZCSW7tWPkpXXwDZqegUkij9xMFS1pr37RIjCCBVAwggQ4oAMCAQICEEVKuaGr",
        "aq1Cp4z6TFOeVfUwDQYJKoZIhvcNAQELBQAwUDEsMCoGA1UEAwwjQXBwbGUgRlAgU2VydmljZSBF",
        "bmFibGUgUlNBIENBIC0gRzExEzARBgNVBAoMCkFwcGxlIEluYy4xCzAJBgNVBAYTAlVTMB4XDTIw",
        "MDQwNzIwMjY0NFoXDTIyMDQwNzIwMjY0NFowWjEhMB8GA1UEAwwYZnBzMjA0OC5pdHVuZXMuYXBw",
        "bGUuY29tMRMwEQYDVQQLDApBcHBsZSBJbmMuMRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQG",
        "EwJVUzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAJNoUHuTRLafofQgIRgGa2TFIf+b",
        "sFDMjs+y3Ep1xCzFLE4QbnwG6OG0duKUl5IoGUsouzZk9iGsXz5k3ESLOWKz2BFrDTvGrzAcuLpH",
        "66jJHGsk/l+ZzsDOJaoQ22pu0JvzYzW8/yEKvpE6JF/2dsC6V9RDTri3VWFxrl5uh8czzncoEQoR",
        "cQsSatHzs4tw/QdHFtBIigqxqr4R7XiCaHbsQmqbP9h7oxRs/6W/DDA2BgkuFY1ocX/8dTjmH6sz",
        "KPfGt3KaYCwy3fuRC+FibTyohtvmlXsYhm7AUzorwWIwN/MbiFQ0OHHtDomIy71wDcTNMnY0jZYt",
        "GmIlJETAgYcCAwEAAaOCAhowggIWMAwGA1UdEwEB/wQCMAAwHwYDVR0jBBgwFoAUrI/yBkpV623/",
        "IeMrXzs8fC7VkZkwRQYIKwYBBQUHAQEEOTA3MDUGCCsGAQUFBzABhilodHRwOi8vb2NzcC5hcHBs",
        "ZS5jb20vb2NzcDAzLWZwc3J2cnNhZzEwMzCBwwYDVR0gBIG7MIG4MIG1BgkqhkiG92NkBQEwgacw",
        "gaQGCCsGAQUFBwICMIGXDIGUUmVsaWFuY2Ugb24gdGhpcyBjZXJ0aWZpY2F0ZSBieSBhbnkgcGFy",
        "dHkgYXNzdW1lcyBhY2NlcHRhbmNlIG9mIGFueSBhcHBsaWNhYmxlIHRlcm1zIGFuZCBjb25kaXRp",
        "b25zIG9mIHVzZSBhbmQvb3IgY2VydGlmaWNhdGlvbiBwcmFjdGljZSBzdGF0ZW1lbnRzLjAdBgNV",
        "HQ4EFgQU2RpCSSHFXeoZQQWxbwJuRZ9RrIEwDgYDVR0PAQH/BAQDAgUgMBQGCyqGSIb3Y2QGDQEF",
        "AQH/BAIFADAjBgsqhkiG92NkBg0BBgEB/wQRAQAAAAMAAAABAAAAAgAAAAMwOQYLKoZIhvdjZAYN",
        "AQMBAf8EJwG+pUeWbeZBUI0PikyFwSggL5dHaeugSDoQKwcP28csLuh5wplpATAzBgsqhkiG92Nk",
        "Bg0BBAEB/wQhAfl9TGjP/UY9TyQzYsn8sX9ZvHChok9QrrUhtAyWR1yCMA0GCSqGSIb3DQEBCwUA",
        "A4IBAQBNMzZ6llQ0laLXsrmyVieuoW9+pHeAaDJ7cBiQLjM3ZdIO3Gq5dkbWYYYwJwymdxZ74WGZ",
        "MuVv3ueJKcxG1jAhCRhr0lb6QaPaQQSNW+xnoesb3CLA0RzrcgBp/9WFZNdttJOSyC93lQmiE0r5",
        "RqPpe/IWUzwoZxri8qnsghVFxCBEcMB+U4PJR8WeAkPrji8po2JLYurvgNRhGkDKcAFPuGEpXdF8",
        "6hPts+07zazsP0fBjBSVgP3jqb8G31w5W+O+wBW0B9uCf3s0vXU4LuJTAywws2ImZ7O/AaY/uXWO",
        "yIUMUKPgL1/QJieB7pBoENIJ2CeJS2M3iv00ssmCmTEJ",
        "\0"
    )
    .as_bytes(),
) {
    Ok(c) => c,
    Err(_) => panic!("the certificate has no NUL"),
};

/// Apple's libraries, loaded and resolved by `hybris_backend_init`.
static LOADED: OnceLock<(Android, &'static Apple)> = OnceLock::new();
/// The session, once `hybris_fairplay_init` succeeded. Never torn down.
static CLIENT: OnceLock<Client> = OnceLock::new();
/// Serializes starts, so two never build a session at once.
static STARTING: Mutex<()> = Mutex::new(());

pub(crate) fn client() -> Option<&'static Client> {
    CLIENT.get()
}

/// Runs an `Api` entry point, turning a panic into `failed`: a panic must not unwind into C.
fn boundary<R>(what: &str, failed: R, f: impl FnOnce() -> R) -> R {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| {
        log::error!("FairPlay {what} panicked");
        failed
    })
}

/// # Safety
/// `s` is NULL or a NUL-terminated string valid for the borrow.
unsafe fn borrow<'a>(s: *const c_char) -> Option<&'a CStr> {
    // SAFETY: forwarded from the caller.
    (!s.is_null()).then(|| unsafe { CStr::from_ptr(s) })
}

fn path(s: &CStr) -> &Path {
    Path::new(OsStr::from_bytes(s.to_bytes()))
}

/// The table `lib.rs` calls through: the same seam the tests fill with mocks.
pub fn api() -> ffi::Api {
    ffi::Api {
        drm_init,
        drm_shutdown,
        hybris_backend_init,
        hybris_fairplay_init,
        hybris_last_error,
        hybris_open_kd_ctx_from_uri,
        hybris_backend_decrypt,
        hybris_get_m3u8: Some(hybris_get_m3u8),
        hybris_free_string: Some(hybris_free_string),
    }
}

/// Nothing to set up: the session state lives in this module's statics.
unsafe extern "C" fn drm_init(config: *const DrmConfig) -> c_int {
    if config.is_null() { -1 } else { 0 }
}

/// The session cannot be torn down: libhybris and Apple's libraries stay loaded.
unsafe extern "C" fn drm_shutdown() {}

/// Loads libhybris-core.so from `core` and Apple's libraries from `lib64`, once per process.
unsafe extern "C" fn hybris_backend_init(
    linker: *const c_char,
    lib64: *const c_char,
    core: *const c_char,
) -> c_int {
    boundary("load", -1, || {
        // SAFETY: the host passes NULL or NUL-terminated paths.
        let (Some(linker), Some(lib64), Some(core)) =
            (unsafe { (borrow(linker), borrow(lib64), borrow(core)) })
        else {
            log::error!("FairPlay load: a path is missing");
            return -1;
        };
        let _starting = lock(&STARTING);
        if LOADED.get().is_some() {
            return 0;
        }
        let loaded = Android::load(path(core), path(linker), path(lib64)).and_then(|android| {
            let apple = Apple::resolve(&android)?;
            Ok((android, &*Box::leak(Box::new(apple))))
        });
        match loaded {
            Ok(loaded) => {
                let _ = LOADED.set(loaded);
                0
            }
            Err(why) => {
                log::error!("FairPlay load: {why}");
                -1
            }
        }
    })
}

/// Starts the session (signing in when credentials are given), or signs the running one in.
unsafe extern "C" fn hybris_fairplay_init(
    base_dir: *const c_char,
    device_info: *const c_char,
    _lib64: *const c_char,
    user: *const c_char,
    password: *const c_char,
    auth: Option<AuthCallback>,
    auth_data: *mut c_void,
) -> c_int {
    boundary("start", -1, || {
        let Some((_, apple)) = LOADED.get() else {
            return -1;
        };
        // SAFETY: the host passes NULL or NUL-terminated strings valid for the call.
        let (base_dir, device_info, account) = unsafe {
            let account = borrow(user).zip(borrow(password));
            (borrow(base_dir), borrow(device_info), account)
        };
        client::set_auth_callback(auth, auth_data);
        let _starting = lock(&STARTING);
        if let Some(client) = CLIENT.get() {
            return match account {
                Some((user, password)) => match client.sign_in(user, password) {
                    Ok(()) => 0,
                    Err(why) => {
                        log::warn!("FairPlay sign-in failed: {why}");
                        -1
                    }
                },
                None => 0,
            };
        }
        let Some(base_dir) = base_dir else {
            return -1;
        };
        let device_info = device_info.map(CStr::to_string_lossy).unwrap_or_default();
        let config = client::Config {
            base_dir: path(base_dir),
            device_info: &device_info,
        };
        match Client::start(apple, &config, account) {
            Ok(client) => {
                let _ = CLIENT.set(client);
                renew_tokens_later();
                0
            }
            Err(why) => {
                log::warn!("FairPlay did not start: {why}");
                -1
            }
        }
    })
}

/// After a start on saved tokens, renews them once playback has had its head start.
fn renew_tokens_later() {
    if !client().is_some_and(Client::tokens_saved) {
        return;
    }
    if let Err(e) = crate::spawn_ffi("echovault-fp-tokens", || {
        std::thread::sleep(std::time::Duration::from_secs(5));
        if let Some(client) = client() {
            client.refresh_tokens();
        }
    }) {
        log::warn!("FairPlay tokens will not be renewed this run: {e}");
    }
}

unsafe extern "C" fn hybris_last_error() -> *const c_char {
    client::last_error()
}

/// A key context for `uri`, or NULL. `epoch` receives the lease generation it belongs to.
unsafe extern "C" fn hybris_open_kd_ctx_from_uri(
    adam: *const c_char,
    uri: *const c_char,
    epoch: *mut c_uint,
) -> *mut c_void {
    boundary("key open", ptr::null_mut(), || {
        // SAFETY: the host passes NULL or NUL-terminated strings valid for the call.
        let (Some(adam), Some(uri)) = (unsafe { (borrow(adam), borrow(uri)) }) else {
            return ptr::null_mut();
        };
        let Some((handle, generation)) = client().and_then(|c| c.open_key(adam, uri)) else {
            return ptr::null_mut();
        };
        if !epoch.is_null() {
            // SAFETY: the host passes a valid out pointer or NULL.
            unsafe { epoch.write(generation) };
        }
        handle as *mut c_void
    })
}

/// Decrypts `len` bytes at `data` in place: 0, [`ffi::HYBRIS_ERR_STALE_CONTEXT`] when a lease
/// refresh freed the context, or -1.
unsafe extern "C" fn hybris_backend_decrypt(
    handle: *mut c_void,
    epoch: c_uint,
    data: *mut u8,
    len: u32,
) -> c_int {
    boundary("decrypt", -1, || {
        let Some(client) = client() else {
            return -1;
        };
        if handle.is_null() || data.is_null() {
            return -1;
        }
        // SAFETY: the host passes a buffer of `len` bytes it owns for the call.
        let data = unsafe { std::slice::from_raw_parts_mut(data, len as usize) };
        match client.decrypt(handle as usize, epoch, data) {
            Ok(()) => 0,
            Err(true) => ffi::HYBRIS_ERR_STALE_CONTEXT,
            Err(false) => -1,
        }
    })
}

/// The HLS playlist URL for track `adam`, or NULL. Free with `hybris_free_string`.
unsafe extern "C" fn hybris_get_m3u8(adam: c_ulong) -> *mut c_char {
    boundary("playlist", ptr::null_mut(), || {
        client()
            .and_then(|c| c.playlist(adam))
            .and_then(|url| CString::new(url).ok())
            .map_or(ptr::null_mut(), CString::into_raw)
    })
}

unsafe extern "C" fn hybris_free_string(s: *mut c_char) {
    if !s.is_null() {
        // SAFETY: s came from CString::into_raw in hybris_get_m3u8.
        drop(unsafe { CString::from_raw(s) });
    }
}
