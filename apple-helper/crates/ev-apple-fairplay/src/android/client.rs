//! The Apple Music session inside Apple's libraries: the request context, sign-in, the
//! playback lease, account tokens, key contexts and device playlists.

use super::abi::{
    Callable, CallableVTable, SharedPtr, StdFunction, StdString, StdVector, emplace, read_string,
};
use super::apple::Apple;
use super::{guarded, recovery};
use crate::{PREFETCH_KEY, lock};
use std::ffi::{CStr, CString, c_char, c_int, c_ulong, c_void};
use std::fs;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr;
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

type P = *mut c_void;

/// `AuthenticateResponse::responseType()` of a completed sign-in.
const SIGNED_IN: c_int = 6;
/// `CredentialsResponse::ResponseType`: the dialog's first (Cancel) and second (OK) buttons.
const CANCEL: c_int = 0;
const SUBMIT: c_int = 2;
/// `NfcRKVnxuKZy04KWbdFu71Ou` selector for one CBCS sample.
const SAMPLE_SELECTOR: u32 = 5;
/// The 9-field device string used when none was saved.
const DEFAULT_DEVICE: &str = "Music/4.9/Android/10/Samsung S9/7663313/en-US/en-US/dc28071e981c439e";
const KEY_SERVER: &CStr = c"https://play.itunes.apple.com/WebObjects/MZPlay.woa/music/fps";
const BUNDLE_VERSION: &CStr = c"Music/4.9 Android/10 model/Samsung S9 build/7663313 (dt:66)";

/// The answerer of Apple's verification-code requests, given by the host.
pub type AuthCallback = unsafe extern "C" fn(*const c_char, *mut c_char, c_int, *mut c_void);

/// Apple's library functions, for the handlers it calls back into.
static APPLE: OnceLock<&'static Apple> = OnceLock::new();
/// The presentation interface the handlers answer through.
static PRESENTATION: AtomicPtr<c_void> = AtomicPtr::new(ptr::null_mut());
static SIGN_IN: Mutex<SignIn> = Mutex::new(SignIn {
    account: None,
    cancelled: false,
    dialog: String::new(),
});
static AUTH: Mutex<Option<(AuthCallback, usize)>> = Mutex::new(None);
/// Why the last sign-in or start failed, in words fit for the sign-in form.
static LAST_ERROR: Mutex<Option<CString>> = Mutex::new(None);

struct SignIn {
    /// The Apple ID and password while a sign-in runs. Dropped (zeroed) when it ends.
    account: Option<Account>,
    /// No verification code was given.
    cancelled: bool,
    /// "Title: message" of the last dialog Apple raised during the sign-in.
    dialog: String,
}

struct Account {
    user: CString,
    password: Vec<u8>,
}

impl Drop for Account {
    fn drop(&mut self) {
        crate::signin::zero(&mut self.password);
    }
}

pub fn set_auth_callback(cb: Option<AuthCallback>, user_data: *mut c_void) {
    *lock(&AUTH) = cb.map(|cb| (cb, user_data as usize));
}

fn set_last_error(why: impl Into<String>) {
    let why = why.into().replace('\0', " ");
    *lock(&LAST_ERROR) = CString::new(why).ok();
}

/// Valid until the next sign-in, which the host never runs concurrently with this read.
pub fn last_error() -> *const c_char {
    lock(&LAST_ERROR)
        .as_ref()
        .map_or(c"".as_ptr(), |s| s.as_ptr())
}

/// What a start or sign-in needs.
pub struct Config<'a> {
    pub base_dir: &'a Path,
    pub device_info: &'a str,
}

/// The running session. One per process, never torn down.
pub struct Client {
    apple: &'static Apple,
    req_ctx: SharedPtr,
    guid: SharedPtr,
    /// `SVPlaybackLeaseManager`, 16 bytes.
    lease: P,
    /// `SVFootHillSessionCtrl::instance()`.
    foothill: P,
    base_dir: PathBuf,
    /// The subscription allows downloads: playlists come from a purchase request.
    download_method: AtomicBool,
    /// The shared prefetch key context (adam "0").
    prefetch: Mutex<Option<usize>>,
    /// Serializes calls into Apple's FairPlay code: key opens, decrypts, playlist requests
    /// and the lease refresh, which frees every key context.
    calls: Mutex<()>,
    /// Bumped by every lease refresh; contexts opened before it are freed.
    epoch: AtomicU32,
    /// Serializes token fetches and writes: a sign-in and the background refresh.
    tokens: Mutex<()>,
    /// Started on saved tokens; [`Client::refresh_tokens`] renews them.
    tokens_saved: AtomicBool,
}

// SAFETY: the raw pointers are Apple's objects, used only under `calls` or before the client
// is shared.
unsafe impl Send for Client {}
// SAFETY: as above.
unsafe impl Sync for Client {}

/// Runs one call into Apple's code under the abort guard.
fn call<R>(what: &str, f: impl FnOnce() -> R) -> Result<R, String> {
    guarded(f).map_err(|_| {
        log::warn!("Apple's libraries aborted in {what}");
        format!("Apple's libraries failed in {what}")
    })
}

fn cstring(s: &str, what: &str) -> Result<CString, String> {
    CString::new(s).map_err(|_| format!("{what} contains a NUL byte"))
}

fn s(c: &CStr) -> StdString<'_> {
    StdString::borrowed(c)
}

fn save_err<T>(r: Result<T, String>) -> Result<T, String> {
    r.inspect_err(|e| set_last_error(e.clone()))
}

impl Client {
    /// Builds the request context and lease, signs in when `account` is given, and fetches
    /// the account's tokens. Blocks for Apple's network round trips.
    pub fn start(
        apple: &'static Apple,
        cfg: &Config<'_>,
        account: Option<(&CStr, &CStr)>,
    ) -> Result<Client, String> {
        let _ = APPLE.set(apple);
        set_last_error("");
        let fields = device_fields(cfg.device_info)?;
        let (android_id, empty) = (s(&fields[8]), s(c""));

        call("FootHill setup", || {
            // SAFETY: a valid string for the call.
            unsafe { (apple.foothill_config)(android_id.as_raw()) }
        })?;
        let mut guid = SharedPtr::NULL;
        let (api_level, flag, out) = (29u32, 1u8, leaked_slot());
        call("device setup", || {
            // SAFETY: out slots and argument pointers live through the calls.
            unsafe {
                (apple.device_guid_instance)(&mut guid);
                (apple.device_guid_configure)(
                    out,
                    guid.obj,
                    android_id.as_raw(),
                    empty.as_raw(),
                    &api_level,
                    &flag,
                );
            }
        })?;

        let req_ctx = request_context(apple, cfg.base_dir, &fields)?;
        let presentation = presentation(apple, &req_ctx)?;
        PRESENTATION.store(presentation.obj, Ordering::Release);

        let mut client = Client {
            apple,
            req_ctx,
            guid,
            lease: ptr::null_mut(),
            foothill: ptr::null_mut(),
            base_dir: cfg.base_dir.to_path_buf(),
            download_method: AtomicBool::new(false),
            prefetch: Mutex::new(None),
            calls: Mutex::new(()),
            epoch: AtomicU32::new(0),
            tokens: Mutex::new(()),
            tokens_saved: AtomicBool::new(false),
        };

        let signing_in = account.is_some();
        if let Some((user, password)) = account {
            client.run_login(user, password)?;
        }

        client.lease = client.start_lease()?;
        client.foothill = call("FairPlay session", || {
            // SAFETY: no arguments.
            unsafe { (apple.foothill_instance)() }
        })?;
        recovery::start()?;
        let download = client.subscription_downloads();
        client.download_method.store(download, Ordering::Relaxed);
        log::debug!("FairPlay subscription allows downloads: {download}");

        // A saved session already has its tokens on disk. Start on them and renew them in
        // the background (refresh_tokens): three round trips to Apple less before playback,
        // and a slow token service no longer holds up the start.
        if !signing_in && client.has_saved_tokens() {
            client.tokens_saved.store(true, Ordering::Relaxed);
            log::info!("FairPlay: starting on the saved tokens");
            return Ok(client);
        }
        let tokens = match client.fetch_tokens(true) {
            Ok(t) => t,
            Err(_) if !signing_in => {
                // The saved session gave no tokens. Let Apple renew the known account on its
                // own; anything that needs the user is cancelled, as no account is set.
                log::warn!("the saved session gave no tokens; trying a silent sign-in");
                if !client.login() {
                    set_last_error("Your Apple session has expired. Sign in again.");
                    return Err(last_error_string());
                }
                save_err(client.fetch_tokens(true))?
            }
            Err(e) => return save_err(Err(e)),
        };
        save_err(client.save_tokens(&tokens))?;
        Ok(client)
    }

    fn run_login(&self, user: &CStr, password: &CStr) -> Result<(), String> {
        begin_sign_in(user, password);
        let ok = self.login();
        end_sign_in();
        if ok { Ok(()) } else { Err(last_error_string()) }
    }

    /// Signs the running session in again (another account, or one that expired) and
    /// refreshes the saved tokens.
    ///
    /// Holds `calls` throughout, so the recovery worker cannot refresh the lease mid sign-in.
    /// Afterwards every key context of the previous account is dropped and the lease and
    /// subscription are taken for the new one.
    pub fn sign_in(&self, user: &CStr, password: &CStr) -> Result<(), String> {
        let _calls = lock(&self.calls);
        let _tokens = lock(&self.tokens);
        self.tokens_saved.store(false, Ordering::Relaxed);
        self.run_login(user, password)?;
        let tokens = save_err(self.fetch_tokens(false))?;
        save_err(self.save_tokens(&tokens))?;
        self.download_method
            .store(self.subscription_downloads(), Ordering::Relaxed);
        recovery::reset();
        if !self.reset_session() {
            log::warn!("FairPlay: the new account's lease or prefetch key is not ready yet");
            recovery::lease_ended_again();
        }
        Ok(())
    }

    /// Runs Apple's AuthenticateFlow. True when the account signed in. Fills LAST_ERROR.
    fn login(&self) -> bool {
        let a = self.apple;
        set_last_error("");
        {
            let mut st = lock(&SIGN_IN);
            st.cancelled = false;
            st.dialog.clear();
        }
        let mut flow = SharedPtr::NULL;
        let response = call("sign-in", || {
            // SAFETY: the request context lives for the process; `flow` is an out slot.
            unsafe {
                (a.auth_flow_make_shared)(&mut flow, &self.req_ctx);
                (a.auth_flow_run)(flow.obj);
                deref_obj((a.auth_flow_response)(flow.obj))
            }
        });
        let response = match response {
            Ok(Some(obj)) => obj,
            Ok(None) => {
                set_last_error("Apple did not answer the sign-in request");
                return false;
            }
            Err(e) => {
                set_last_error(e);
                return false;
            }
        };
        let kind = call("sign-in response", || {
            // SAFETY: a live AuthenticateResponse.
            unsafe { (a.auth_response_type)(response) }
        })
        .unwrap_or(-1);
        if kind == SIGNED_IN {
            // Only a completed sign-in replaces the old tokens: a wrong password must not
            // sign the existing session out.
            let _ = fs::remove_file(self.base_dir.join("STOREFRONT_ID"));
            let _ = fs::remove_file(self.base_dir.join("MUSIC_TOKEN"));
            return true;
        }
        let mut why = call("sign-in message", || {
            // SAFETY: a live AuthenticateResponse; the message is a string it owns.
            unsafe { read_string((a.auth_response_message)(response)) }
        })
        .unwrap_or_default();
        if !why.is_empty() {
            log::warn!("Apple's sign-in message: {why}");
        }
        let (dialog, cancelled) = {
            let st = lock(&SIGN_IN);
            (st.dialog.clone(), st.cancelled)
        };
        if !dialog.is_empty() {
            why = dialog;
        }
        let error = call("sign-in error", || {
            // SAFETY: a live AuthenticateResponse; error() returns a reference to its member.
            unsafe { deref_obj((a.auth_response_error)(response)) }
        })
        .ok()
        .flatten();
        match error {
            Some(err) => {
                let (code, what) = self.error_details(err);
                log::warn!("Apple's sign-in failed: code {code}, {what}");
            }
            None => log::warn!("Apple's sign-in failed: response type {kind}"),
        }
        set_last_error(if cancelled {
            crate::SIGN_IN_CANCELLED.to_owned()
        } else if why.is_empty() {
            "Apple rejected the sign-in".to_owned()
        } else {
            why
        });
        false
    }

    fn error_details(&self, err: P) -> (c_int, String) {
        let a = self.apple;
        call("error details", || {
            // SAFETY: a live StoreErrorCondition; errorCode() returns a reference into it and
            // what() a NUL-terminated string or NULL.
            unsafe {
                let code = (a.error_code)(err);
                let code = if code.is_null() { -1 } else { (*code).value };
                let what = (a.error_what)(err);
                let what = if what.is_null() {
                    "no message".to_owned()
                } else {
                    CStr::from_ptr(what).to_string_lossy().into_owned()
                };
                (code, what)
            }
        })
        .unwrap_or((-1, "unknown".to_owned()))
    }

    /// The playback lease: built, set to renew itself, and requested.
    fn start_lease(&self) -> Result<P, String> {
        let a = self.apple;
        static LEASE_ENDED: CallableVTable = CallableVTable::new(on_lease_ended as *const c_void);
        static PLAYBACK_FAILED: CallableVTable =
            CallableVTable::new(on_playback_failed as *const c_void);
        let ended = StdFunction::leaked(&LEASE_ENDED);
        let failed = StdFunction::leaked(&PLAYBACK_FAILED);
        let lease = Box::into_raw(Box::new([0u64; 2])).cast::<c_void>();
        let yes: u8 = 1;
        call("playback lease", || {
            // SAFETY: a 16-byte lease object that lives for the process; the functions are
            // copied by the constructor and stay alive anyway.
            unsafe {
                (a.lease_new)(lease, ended, failed);
                (a.lease_refresh_automatically)(lease, &yes);
                (a.lease_request)(lease, &yes);
            }
        })?;
        Ok(lease)
    }

    /// Whether FairPlay's subscription status lets this account play downloaded content.
    fn subscription_downloads(&self) -> bool {
        let a = self.apple;
        call("subscription status", || {
            let mut fairplay = SharedPtr::NULL;
            // SAFETY: the request context lives for the process; `fairplay` is an out slot.
            unsafe { (a.request_context_fairplay)(&mut fairplay, self.req_ctx.obj) };
            if fairplay.is_null() {
                return false;
            }
            // SAFETY: a live FairPlay object.
            let status = unsafe { (a.fairplay_subscription_status)(fairplay.obj) };
            downloads_allowed(&status)
        })
        .unwrap_or(false)
    }

    fn has_saved_tokens(&self) -> bool {
        ["MUSIC_TOKEN", "STOREFRONT_ID"]
            .iter()
            .all(|f| crate::session::read_trimmed(&self.base_dir.join(f)).is_some())
    }

    /// Whether the start used the saved tokens, so they want renewing.
    pub fn tokens_saved(&self) -> bool {
        self.tokens_saved.load(Ordering::Relaxed)
    }

    /// Renews the saved tokens. A failure keeps the saved ones: they still work until
    /// Apple expires them, and the next start tries again.
    pub fn refresh_tokens(&self) {
        let _tokens = lock(&self.tokens);
        if !self.tokens_saved.swap(false, Ordering::Relaxed) {
            return; // a sign-in renewed them meanwhile
        }
        match self.fetch_tokens(false).and_then(|t| self.save_tokens(&t)) {
            Ok(()) => log::info!("FairPlay tokens renewed"),
            Err(e) => log::warn!("FairPlay tokens not renewed ({e}); keeping the saved ones"),
        }
    }

    fn fetch_tokens(&self, may_use_saved: bool) -> Result<(String, String), String> {
        let storefront = self
            .storefront()
            .ok_or("Signed in, but Apple returned no storefront ID")?;
        // A transient edge timeout on the token service should not end a valid session.
        let dev_token = self.dev_token().or_else(|| self.dev_token());
        let music_token = dev_token
            .as_deref()
            .and_then(|dev| self.music_token(dev))
            .or_else(|| {
                let saved = may_use_saved
                    .then(|| crate::session::read_trimmed(&self.base_dir.join("MUSIC_TOKEN")))
                    .flatten()?;
                let why = if dev_token.is_none() {
                    "no developer token; "
                } else {
                    ""
                };
                log::info!("{why}using the saved music token");
                Some(saved)
            })
            .ok_or_else(|| {
                if dev_token.is_none() {
                    "Signed in, but Apple returned no dev token"
                } else {
                    "Signed in, but Apple returned no music token"
                }
                .to_owned()
            })?;
        Ok((storefront, music_token))
    }

    /// Writes each token to a temporary file and renames it into place. An empty music
    /// token is an error: the account would look signed in with nothing to sign requests.
    fn save_tokens(&self, (storefront, music_token): &(String, String)) -> Result<(), String> {
        if music_token.is_empty() {
            return Err("Apple returned no music token".into());
        }
        for (name, value) in [("STOREFRONT_ID", storefront), ("MUSIC_TOKEN", music_token)] {
            if value.is_empty() {
                continue;
            }
            if let Err(e) =
                crate::session::write_private(&self.base_dir.join(name), value.as_bytes())
            {
                log::warn!("could not save {name}: {e}");
                return Err(format!("Could not save the Apple session ({e})"));
            }
        }
        Ok(())
    }

    fn storefront(&self) -> Option<String> {
        let a = self.apple;
        call("storefront", || {
            let mut out = StdString::new();
            let no_bag = SharedPtr::NULL;
            // SAFETY: the request context lives for the process; `out` is an out slot.
            unsafe { (a.request_context_storefront)(&mut out, self.req_ctx.obj, &no_bag) };
            out.to_string_lossy()
        })
        .ok()
    }

    fn device_guid(&self) -> Option<String> {
        let a = self.apple;
        call("device GUID", || {
            let mut data = SharedPtr::NULL;
            // SAFETY: the DeviceGUID singleton lives for the process; `data` is an out slot.
            unsafe { (a.device_guid)(&mut data, self.guid.obj) };
            // SAFETY: a live Data object or NULL.
            unsafe { data_bytes(a, data.obj) }
        })
        .ok()
        .map(|b| String::from_utf8_lossy(&b).into_owned())
    }

    fn dev_token(&self) -> Option<String> {
        let url = "https://sf-api-token-service.itunes.apple.com/apiToken";
        let params = [(c"clientId", c"musicAndroid"), (c"version", c"1")];
        let body = self
            .http(url, "GET", &[], &params, None)
            .inspect_err(|e| log::warn!("developer token: {e}"))
            .ok()?;
        let json: serde_json::Value = serde_json::from_slice(&body).ok()?;
        Some(json.get("token")?.as_str()?.to_owned())
    }

    fn music_token(&self, dev_token: &str) -> Option<String> {
        let guid = self.device_guid()?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis());
        let body = serde_json::json!({
            "guid": guid,
            "assertion": dev_token,
            "tcc-acceptance-date": now.to_string(),
        })
        .to_string();
        let headers = [
            (c"Content-Type", c"application/json; charset=UTF-8"),
            (c"Expect", c""),
            (c"X-Apple-Requesting-Bundle-Id", c"com.apple.android.music"),
            (c"X-Apple-Requesting-Bundle-Version", BUNDLE_VERSION),
        ];
        let url = "https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/createMusicToken";
        let response = self
            .http(url, "POST", &headers, &[], Some(body))
            .inspect_err(|e| log::warn!("music token: {e}"))
            .ok()?;
        let json: serde_json::Value = serde_json::from_slice(&response).ok()?;
        if let Some(token) = json.get("music_token").and_then(|t| t.as_str()) {
            return Some(token.to_owned());
        }
        let field = |k: &str| json.get(k).and_then(|v| v.as_str()).unwrap_or("?");
        log::warn!(
            "createMusicToken failed: {} ({})",
            field("error_description"),
            field("error")
        );
        None
    }

    /// One request through Apple's URL stack, which signs it for the account. The body.
    fn http(
        &self,
        url: &str,
        method: &str,
        headers: &[(&CStr, &CStr)],
        params: &[(&CStr, &CStr)],
        body: Option<String>,
    ) -> Result<Vec<u8>, String> {
        let a = self.apple;
        let mut url = StdString::owned(url);
        let mut method = StdString::owned(method);
        // Apple keeps the pointer, not a copy, until the request has run: leaked.
        let body = body
            .map(|b| cstring(&b, "request body"))
            .transpose()?
            .map(|b| {
                let len = b.as_bytes().len() as c_ulong;
                (b.into_raw(), len)
            });

        // SAFETY: the HTTPMessage emplace vtable; libc++ puts the object 32 bytes in.
        let message = unsafe { emplace(a.http_message_block, 2048, 32) };
        // SAFETY: zeroed storage for a URLRequest, which needs well under 2 KiB.
        let request = unsafe { libc::calloc(1, 2048) };
        if request.is_null() {
            return Err("out of memory".into());
        }
        let error = call("HTTP request", || {
            // SAFETY: every string and object pointer lives through the calls.
            unsafe {
                (a.http_message_new)(
                    message.obj,
                    url.as_mut_ptr().cast(),
                    method.as_mut_ptr().cast(),
                );
                for &(k, v) in headers {
                    let (ks, vs) = (s(k), s(v));
                    (a.http_message_header)(message.obj, ks.as_raw(), vs.as_raw());
                }
                if let Some((ptr, len)) = body {
                    (a.http_message_body)(message.obj, ptr, len);
                }
                (a.url_request_new)(request, &message, &self.req_ctx);
                for &(k, v) in params {
                    let (ks, vs) = (s(k), s(v));
                    (a.url_request_parameter)(request, ks.as_raw(), vs.as_raw());
                }
                (a.url_request_run)(request);
                deref_obj((a.url_request_error)(request))
            }
        })?;
        if let Some(err) = error {
            let (code, what) = self.error_details(err);
            return Err(format!("code {code}, {what}"));
        }
        call("HTTP response", || {
            // SAFETY: a request that has run; each accessor returns a reference to a member.
            unsafe {
                let Some(resp) = deref_obj((a.url_request_response)(request)) else {
                    return Vec::new();
                };
                let Some(msg) = deref_obj((a.url_response_message)(resp)) else {
                    return Vec::new();
                };
                // The HTTPMessage keeps its body Data 48 bytes in.
                let data = *msg.cast::<u8>().add(48).cast::<P>();
                data_bytes(a, data)
            }
        })
    }

    /// The key context for (adam, key URI): from Apple's persistent key, then decryptContext.
    /// adam "0" is the shared prefetch key and is cached. Call under `calls`.
    fn key_context(&self, adam: &CStr, uri: &CStr) -> Option<usize> {
        let prefetch = adam.to_bytes() == b"0";
        if prefetch && let Some(ctx) = *lock(&self.prefetch) {
            return Some(ctx);
        }
        let a = self.apple;
        let (id, key_uri, format, version, server, protocol, cert) = (
            s(adam),
            s(uri),
            s(c"com.apple.streamingkeydelivery"),
            s(c"1"),
            s(KEY_SERVER),
            s(c"simplified"),
            s(super::FAIRPLAY_CERT),
        );
        let ctx = call("key request", || {
            let mut key = SharedPtr::NULL;
            // SAFETY: the FootHill session lives for the process; strings live through the call.
            unsafe {
                (a.foothill_persistent_key)(
                    &mut key,
                    self.foothill,
                    id.as_raw(),
                    id.as_raw(),
                    key_uri.as_raw(),
                    format.as_raw(),
                    version.as_raw(),
                    server.as_raw(),
                    protocol.as_raw(),
                    cert.as_raw(),
                );
            }
            if key.is_null() {
                return ptr::null_mut();
            }
            let mut context = SharedPtr::NULL;
            // SAFETY: a live persistent key; both shared pointers are kept (never released),
            // so the key context stays valid until a lease refresh resets it.
            unsafe {
                (a.foothill_decrypt_context)(
                    &mut context,
                    self.foothill,
                    key.obj,
                    ptr::null(),
                    ptr::null(),
                );
                if context.is_null() {
                    ptr::null_mut()
                } else {
                    *(a.context_kd)(context.obj)
                }
            }
        })
        .ok()
        .filter(|c| !c.is_null())? as usize;
        if prefetch {
            *lock(&self.prefetch) = Some(ctx);
        }
        Some(ctx)
    }

    /// Opens a key context; the handle and the epoch it belongs to.
    pub fn open_key(&self, adam: &CStr, uri: &CStr) -> Option<(usize, u32)> {
        if !self.ready("key context") {
            return None;
        }
        let _calls = lock(&self.calls);
        let epoch = self.epoch.load(Ordering::SeqCst);
        let ctx = self.key_context(adam, uri);
        if ctx.is_none() {
            super::dns::invalidate_reachability();
            log::warn!(
                "FairPlay gave no key context for adam {} ({})",
                adam.to_string_lossy(),
                uri.to_string_lossy()
            );
        }
        ctx.map(|c| (c, epoch))
    }

    /// Decrypts the whole 16-byte blocks of `data` in place. Err(true) when a lease refresh
    /// freed the context since `epoch`.
    pub fn decrypt(&self, handle: usize, epoch: u32, data: &mut [u8]) -> Result<(), bool> {
        let whole = data.len() & !0xf;
        if whole == 0 {
            return Ok(());
        }
        let _calls = lock(&self.calls);
        if epoch != self.epoch.load(Ordering::SeqCst) {
            return Err(true);
        }
        // SAFETY: the handle points at the context's key-context slot, valid in this epoch.
        let ctx = unsafe { *(handle as *const P) };
        if ctx.is_null() {
            return Err(false);
        }
        // SAFETY: a live key context; `data` is an exclusive buffer of at least `whole` bytes.
        unsafe {
            (self.apple.decrypt_sample)(
                ctx,
                SAMPLE_SELECTOR,
                data.as_mut_ptr(),
                data.as_mut_ptr(),
                whole,
            )
        };
        Ok(())
    }

    /// The device-authenticated HLS master playlist URL for `adam`.
    pub fn playlist(&self, adam: c_ulong) -> Option<String> {
        if adam == 0 || !self.ready("playlist") {
            return None;
        }
        let _calls = lock(&self.calls);
        let url = if self.download_method.load(Ordering::Relaxed) {
            self.purchase_playlist(adam)
        } else {
            self.lease_playlist(adam)
        };
        url.filter(|u| !u.is_empty())
    }

    fn lease_playlist(&self, adam: c_ulong) -> Option<String> {
        let a = self.apple;
        let hls = s(c"HLS");
        // The flavor list exactly as Apple's own callers have always built it: begin at the
        // string, end one byte past it. Apple reads it as a vector of zero strings.
        let begin = hls.as_raw().cast_mut().cast::<c_void>();
        // SAFETY: one byte into the 24-byte string.
        let end = unsafe { begin.cast::<u8>().add(1) }.cast();
        let flavors = StdVector {
            begin,
            end,
            cap: end,
        };
        let offline: u8 = 0;
        call("playlist request", || {
            let mut response = SharedPtr::NULL;
            // SAFETY: the lease lives for the process; arguments live through the calls.
            unsafe {
                (a.lease_request_asset)(&mut response, self.lease, &adam, &flavors, &offline);
                if response.is_null() || (a.asset_response_valid)(response.obj) == 0 {
                    return None;
                }
                let asset = deref_obj((a.asset_response_asset)(response.obj))?;
                let mut url = StdString::new();
                (a.playback_asset_url)(&mut url, asset);
                Some(url.to_string_lossy())
            }
        })
        .ok()
        .flatten()
    }

    fn purchase_playlist(&self, adam: c_ulong) -> Option<String> {
        let a = self.apple;
        let bag_key = s(c"subDownload");
        let params = CString::new(format!(
            "salableAdamId={adam}&price=0&pricingParameters=SUBS&productType=S"
        ))
        .ok()?;
        let params = s(&params);
        // SAFETY: zeroed storage for a PurchaseRequest, which needs well under 1 KiB.
        let request = unsafe { libc::calloc(1, 1024) };
        if request.is_null() {
            return None;
        }
        call("purchase request", || {
            // SAFETY: arguments live through the calls; each accessor returns a reference to a
            // member, a vector by value, or a string into `url`.
            unsafe {
                (a.purchase_new)(request, &self.req_ctx);
                (a.purchase_dialog_actions)(request, 1);
                (a.purchase_bag_key)(request, bag_key.as_raw());
                (a.purchase_buy_parameters)(request, params.as_raw());
                (a.purchase_run)(request);
                let resp = deref_obj((a.purchase_response)(request))?;
                if deref_obj((a.purchase_response_error)(resp)).is_some() {
                    return None;
                }
                let items = (a.purchase_response_items)(resp);
                let item = items.items::<SharedPtr>().first()?;
                let assets = (a.purchase_item_assets)(item.obj);
                let asset = assets.items::<SharedPtr>().last()?;
                let mut url = StdString::new();
                (a.purchase_asset_url)(&mut url, asset.obj);
                Some(url.to_string_lossy())
            }
        })
        .ok()
        .flatten()
    }

    /// Requests a new lease and resets every key context, then reopens the prefetch key.
    /// True when the prefetch key opened again.
    pub fn refresh(&self) -> bool {
        let _calls = lock(&self.calls);
        self.reset_session()
    }

    /// `refresh` with `calls` held.
    fn reset_session(&self) -> bool {
        let a = self.apple;
        self.epoch.fetch_add(1, Ordering::SeqCst);
        let yes: u8 = 1;
        let reset = call("lease refresh", || {
            // SAFETY: the lease and FootHill session live for the process.
            unsafe {
                (a.lease_request)(self.lease, &yes);
                (a.foothill_reset)(self.foothill);
            }
        });
        *lock(&self.prefetch) = None;
        if reset.is_err() {
            return false;
        }
        let ok = self.key_context(c"0", PREFETCH_KEY).is_some();
        log::info!(
            "FairPlay lease refreshed (prefetch key {})",
            if ok { "ready" } else { "failed" }
        );
        ok
    }

    /// False while lease recovery runs. After the lease ended, renews it first.
    fn ready(&self, what: &str) -> bool {
        if recovery::active() {
            log::warn!("FairPlay {what} refused: lease recovery in progress");
            return false;
        }
        if recovery::take_lease_lost() && !self.refresh() {
            log::warn!("FairPlay {what}: the lease could not be renewed");
            recovery::lease_ended_again();
            return false;
        }
        true
    }
}

/// The 9 slash-separated device fields, as C strings.
fn device_fields(device_info: &str) -> Result<Vec<CString>, String> {
    let fields: Vec<&str> = device_info.split('/').collect();
    let fields = if fields.len() >= 9 && fields[..9].iter().all(|f| !f.is_empty()) {
        fields
    } else {
        DEFAULT_DEVICE.split('/').collect()
    };
    fields
        .into_iter()
        .take(9)
        .map(|f| cstring(f, "device info"))
        .collect()
}

/// A zeroed buffer for a by-value return nobody reads, leaked like the object it holds.
fn leaked_slot() -> P {
    Box::into_raw(Box::new([0u64; 32])).cast()
}

/// Dereferences a `shared_ptr` reference Apple returned, returning `None` for NULL or empty.
///
/// # Safety
/// `sp` is NULL or points at a live `SharedPtr`.
unsafe fn deref_obj(sp: *const SharedPtr) -> Option<P> {
    if sp.is_null() {
        return None;
    }
    // SAFETY: per the caller.
    let obj = unsafe { (*sp).obj };
    (!obj.is_null()).then_some(obj)
}

/// A `mediaplatform::Data`'s bytes. Empty for NULL.
///
/// # Safety
/// `data` is NULL or a live Data object.
unsafe fn data_bytes(a: &Apple, data: P) -> Vec<u8> {
    if data.is_null() {
        return Vec::new();
    }
    // SAFETY: per the caller.
    let (bytes, len) = unsafe { ((a.data_bytes)(data), (a.data_length)(data)) };
    if bytes.is_null() || len == 0 {
        return Vec::new();
    }
    // SAFETY: Data holds `len` bytes at `bytes`.
    unsafe { std::slice::from_raw_parts(bytes, len) }.to_vec()
}

/// FairPlay's subscription records are 16 bytes each; the second one's state at offset 8
/// is 2 (can play) or 3 (can stream and play) when downloads are allowed.
fn downloads_allowed(status: &StdVector) -> bool {
    let (begin, end) = (status.begin as usize, status.end as usize);
    if begin == 0 || end < begin || end - begin < 32 {
        return false;
    }
    // SAFETY: the vector holds at least 32 bytes.
    let state = unsafe {
        status
            .begin
            .cast::<u8>()
            .add(24)
            .cast::<i32>()
            .read_unaligned()
    };
    matches!(state, 2 | 3)
}

fn request_context(a: &Apple, base_dir: &Path, fields: &[CString]) -> Result<SharedPtr, String> {
    let dir_cstr = |p: &Path| {
        CString::new(p.as_os_str().as_bytes())
            .map_err(|_| "the session directory contains a NUL byte".to_owned())
    };
    let (mpl_db_c, base_c) = (dir_cstr(&base_dir.join("mpl_db"))?, dir_cstr(base_dir)?);
    let (mpl_db, base) = (s(&mpl_db_c), s(&base_c));
    let f: Vec<StdString<'_>> = fields.iter().map(|f| s(f)).collect();
    // SAFETY: the RequestContextConfig emplace vtable; libc++ puts the object 32 bytes in.
    let config = unsafe { emplace(a.config_block, 480, 32) };
    let mut ctx = SharedPtr::NULL;
    let out = leaked_slot();
    let setters = [
        a.config_client_identifier,
        a.config_version_identifier,
        a.config_platform_identifier,
        a.config_product_version,
        a.config_device_model,
        a.config_build_version,
        a.config_locale_identifier,
        a.config_language_identifier,
    ];
    call("request context", || {
        // SAFETY: every string lives through the calls; the context and config live for the
        // process.
        unsafe {
            (a.request_context_make_shared)(&mut ctx, mpl_db.as_raw());
            (a.config_new)(config.obj);
            (a.config_base_directory)(config.obj, mpl_db.as_raw());
            for (set, val) in setters.into_iter().zip(&f) {
                set(config.obj, val.as_raw());
            }
            (a.request_context_manager_configure)(&ctx);
            (a.request_context_init)(out, ctx.obj, &config);
            (a.request_context_fairplay_directory)(ctx.obj, base.as_raw());
        }
    })?;
    if ctx.is_null() {
        return Err("Apple's libraries gave no request context".into());
    }
    Ok(ctx)
}

fn presentation(apple: &Apple, req_ctx: &SharedPtr) -> Result<SharedPtr, String> {
    let a = apple;
    let mut ui = SharedPtr::NULL;
    call("sign-in handlers", || {
        // SAFETY: `ui` is an out slot; the handlers are valid for the process.
        unsafe {
            (a.presentation_make_shared)(&mut ui);
            (a.presentation_dialog_handler)(ui.obj, on_dialog);
            (a.presentation_credentials_handler)(ui.obj, on_credentials);
            (a.request_context_presentation)(req_ctx.obj, &ui);
        }
    })?;
    Ok(ui)
}

fn begin_sign_in(user: &CStr, password: &CStr) {
    let mut s = lock(&SIGN_IN);
    s.account = Some(Account {
        user: user.to_owned(),
        password: password.to_bytes().to_vec(),
    });
}

/// A sign-in is over: forget the account so a later request cannot resubmit it.
fn end_sign_in() {
    lock(&SIGN_IN).account = None;
}

fn last_error_string() -> String {
    lock(&LAST_ERROR)
        .as_ref()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Asks the host for a verification code. "" when it gave none.
fn ask_code() -> Vec<u8> {
    let Some((cb, user_data)) = *lock(&AUTH) else {
        return Vec::new();
    };
    let mut buf = [0u8; 16];
    // SAFETY: a writable buffer of its size; the callback fills at most size - 1 bytes.
    unsafe {
        cb(
            c"2fa".as_ptr(),
            buf.as_mut_ptr().cast(),
            buf.len() as c_int,
            user_data as P,
        )
    };
    let code = buf
        .iter()
        .copied()
        .take_while(|&b| b != 0)
        .take(6)
        .collect();
    crate::signin::zero(&mut buf);
    code
}

/// Apple asks for the account (or a verification code). Answers with the sign-in in
/// progress; without one, cancels, so an expired session never resubmits an old password.
unsafe extern "C" fn on_credentials(request: *mut SharedPtr, _handler: *mut SharedPtr) {
    let Some(&a) = APPLE.get() else { return };
    // SAFETY: Apple passes a live CredentialsRequest.
    let request = unsafe { (*request).obj };
    let (need_code, title, message) = call("credentials request", || {
        // SAFETY: a live CredentialsRequest; the strings are members it owns.
        unsafe {
            (
                (a.credentials_need_code)(request) != 0,
                read_string((a.credentials_title)(request)),
                read_string((a.credentials_message)(request)),
            )
        }
    })
    .unwrap_or((false, String::new(), String::new()));
    log::info!("Apple asks for credentials: {title}: {message} (code: {need_code})");

    let account = lock(&SIGN_IN)
        .account
        .as_ref()
        .map(|acc| (acc.user.clone(), acc.password.clone()));
    let mut cancelled = account.is_none();
    if cancelled {
        log::warn!("no sign-in in progress; cancelling Apple's credentials request");
    }
    let (user, mut password) = account.unwrap_or_else(|| (CString::default(), Vec::new()));
    if need_code && !cancelled {
        log::info!("FairPlay state: WAITING_2FA");
        let mut code = ask_code();
        if code.is_empty() {
            // Answering with the bare password only counts as another wrong attempt.
            cancelled = true;
            lock(&SIGN_IN).cancelled = true;
        } else {
            password.extend_from_slice(&code);
        }
        crate::signin::zero(&mut code);
    }
    if cancelled {
        crate::signin::zero(&mut password);
        password.clear();
    }
    let user = if cancelled { CString::default() } else { user };
    let mut password = CString::new(password)
        .unwrap_or_default()
        .into_bytes_with_nul();
    let reply = (|| {
        let user_s = s(&user);
        let pass_s = s(CStr::from_bytes_with_nul(&password).ok()?);
        // SAFETY: the CredentialsResponse emplace vtable; libc++ puts it 24 bytes in. Apple
        // keeps the response after this returns, so it is never freed here.
        let response = unsafe { emplace(a.credentials_response_block, 80, 24) };
        let ui = PRESENTATION.load(Ordering::Acquire);
        call("credentials response", || {
            // SAFETY: live objects and strings for the calls.
            unsafe {
                (a.credentials_response_new)(response.obj);
                (a.credentials_response_user)(response.obj, user_s.as_raw());
                (a.credentials_response_password)(response.obj, pass_s.as_raw());
                (a.credentials_response_type)(
                    response.obj,
                    if cancelled { CANCEL } else { SUBMIT },
                );
                (a.presentation_credentials_response)(ui, &response);
            }
        })
        .ok()
    })();
    crate::signin::zero(&mut password);
    if reply.is_none() {
        log::warn!("could not answer Apple's credentials request");
    }
}

/// Apple raises a dialog. "Sign In" picks "Use Existing Apple ID"; anything else takes its
/// first button ("Not Now" for concurrent-stream dialogs), and is kept for the error text.
unsafe extern "C" fn on_dialog(id: i64, dialog: *mut SharedPtr, _handler: *mut SharedPtr) {
    let Some(&a) = APPLE.get() else { return };
    // SAFETY: Apple passes a live ProtocolDialog.
    let dialog = unsafe { (*dialog).obj };
    let read = call("dialog", || {
        // SAFETY: a live ProtocolDialog; the strings and buttons are members it owns.
        unsafe {
            let title = read_string((a.dialog_title)(dialog));
            let message = read_string((a.dialog_message)(dialog));
            let buttons = (a.dialog_buttons)(dialog);
            let buttons: Vec<(SharedPtr, String)> = if buttons.is_null() {
                Vec::new()
            } else {
                (*buttons)
                    .items::<SharedPtr>()
                    .iter()
                    .map(|b| (*b, read_string((a.button_title)(b.obj))))
                    .collect()
            };
            (title, message, buttons)
        }
    });
    let Ok((title, message, buttons)) = read else {
        return;
    };
    log::debug!("Apple dialog: {title}: {message}");
    if !title.is_empty() && title != "Sign In" {
        lock(&SIGN_IN).dialog = if message.is_empty() {
            title.clone()
        } else {
            format!("{title}: {message}")
        };
    }
    let choice = if title == "Sign In" {
        buttons.iter().find(|(_, t)| t == "Use Existing Apple ID")
    } else {
        buttons.first()
    };
    if let Some((_, label)) = choice.filter(|_| title != "Sign In") {
        log::debug!("dismissing Apple's dialog with {label:?}");
    }
    // SAFETY: the ProtocolDialogResponse emplace vtable; libc++ puts it 24 bytes in. Apple
    // keeps it and answers on another thread, so it is never freed here.
    let response = unsafe { emplace(a.dialog_response_block, 72, 24) };
    let ui = PRESENTATION.load(Ordering::Acquire);
    let _ = call("dialog response", || {
        // SAFETY: live objects for the calls. Without a selected button Apple dereferences
        // NULL, so one is always chosen when the dialog has any.
        unsafe {
            (a.dialog_response_new)(response.obj);
            if let Some((button, _)) = choice {
                (a.dialog_response_select)(response.obj, button);
            }
            (a.presentation_dialog_response)(ui, &id, &response);
        }
    });
}

/// `std::function<void(const int&)>`: the lease ended. Must return at once.
unsafe extern "C" fn on_lease_ended(_: *mut Callable, code: *const c_int) {
    // SAFETY: Apple passes the code by reference.
    let code = if code.is_null() { -1 } else { unsafe { *code } };
    recovery::lease_ended(code);
}

/// `std::function<void(const shared_ptr<StoreErrorCondition>&)>`: playback failed. Must
/// return at once.
unsafe extern "C" fn on_playback_failed(_: *mut Callable, _error: *const SharedPtr) {
    recovery::playback_failed();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_fields_fall_back_to_the_default() {
        let f =
            device_fields("Music/4.9/Android/10/Samsung S9/7663313/en-US/en-US/0123456789abcdef")
                .unwrap();
        assert_eq!(f.len(), 9);
        assert_eq!(f[8].to_bytes(), b"0123456789abcdef");
        assert_eq!(f[4].to_bytes(), b"Samsung S9");
        let f = device_fields("short/string").unwrap();
        assert_eq!(f[8].to_bytes(), b"dc28071e981c439e");
    }

    #[test]
    fn subscription_status_needs_two_records() {
        let mut records = [0u8; 32];
        let status = |r: &mut [u8]| StdVector {
            begin: r.as_mut_ptr().cast(),
            // SAFETY: one past the end of `r`.
            end: unsafe { r.as_mut_ptr().add(r.len()) }.cast(),
            cap: ptr::null_mut(),
        };
        assert!(!downloads_allowed(&status(&mut records)));
        for ok in [3, 2] {
            records[24] = ok;
            assert!(downloads_allowed(&status(&mut records)));
        }
        assert!(!downloads_allowed(&status(&mut records[..16])));
        assert!(!downloads_allowed(&StdVector::EMPTY));
    }
}
