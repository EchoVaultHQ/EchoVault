//! FairPlay sample decryption through Apple's Android libraries, loaded with libhybris and
//! driven from Rust ([`android`]).
//!
//! [`FairPlay::start`] reuses the saved session (the CLI). [`Account`] adds the Apple ID
//! sign-in, verification codes and sign-out for the app. Both take the session lock
//! (`session.lock`), so two processes never drive one session at once.
//!
//! The libraries are loaded at runtime and never unloaded. FairPlay starts once per process.
//! Calls into it go through [`FfiLock`]. Run them on threads with at least
//! [`FFI_STACK_SIZE`] of stack: Rust's default of 2 MiB is too small for Apple's libraries.
#![warn(clippy::undocumented_unsafe_blocks)]

mod account;
mod android;
mod ffi;
mod paths;
mod session;
mod signin;
mod signout;

#[cfg(test)]
mod lock_tests;

pub use account::Account;
pub use paths::Paths;

use std::collections::VecDeque;
use std::ffi::{CStr, CString, c_char, c_int, c_uint, c_ulong, c_void};
use std::fs::File;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::ptr::{self, NonNull};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError, Weak, mpsc};
use std::{
    thread,
    time::{Duration, Instant},
};

pub(crate) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(crate) fn wait_while<'a, T>(
    cv: &Condvar,
    guard: MutexGuard<'a, T>,
    pred: impl FnMut(&mut T) -> bool,
) -> MutexGuard<'a, T> {
    cv.wait_while(guard, pred)
        .unwrap_or_else(PoisonError::into_inner)
}

pub(crate) fn wait_timeout<'a, T>(
    cv: &Condvar,
    guard: MutexGuard<'a, T>,
    dur: Duration,
) -> MutexGuard<'a, T> {
    cv.wait_timeout(guard, dur)
        .unwrap_or_else(PoisonError::into_inner)
        .0
}

pub(crate) fn wait_timeout_while<'a, T>(
    cv: &Condvar,
    guard: MutexGuard<'a, T>,
    dur: Duration,
    pred: impl FnMut(&mut T) -> bool,
) -> MutexGuard<'a, T> {
    cv.wait_timeout_while(guard, dur, pred)
        .unwrap_or_else(PoisonError::into_inner)
        .0
}

unsafe extern "C" {
    fn _exit(status: c_int) -> !;
}

/// End the process without atexit handlers or C++ static destructors: once FairPlay
/// has started, those in Apple's Android libraries block a normal exit. Flushes stdout
/// and stderr first.
pub fn exit(code: i32) -> ! {
    use std::io::Write;
    let _ = std::io::stdout().flush();
    let _ = std::io::stderr().flush();
    // SAFETY: _exit only terminates the process; Rust's buffered streams were flushed above.
    unsafe { _exit(code) }
}

/// Stack size for threads that call into FairPlay (start, key opening, decryption).
pub const FFI_STACK_SIZE: usize = 8 << 20;

/// Every ALAC init segment names this key; its context is shared by all tracks (adam "0").
pub(crate) const PREFETCH_KEY: &CStr = c"skd://itunes.apple.com/P000000000/s1/e1";
const PREFETCH_KEY_STR: &str = "skd://itunes.apple.com/P000000000/s1/e1";

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// Another EchoVault process holds `session.lock`.
    #[error("another EchoVault process is using the FairPlay session{}; quit it to stream here", held_by(.pid))]
    Busy { pid: Option<u32> },
    #[error("not signed in to Apple Music: {0}")]
    NotSignedIn(String),
    /// This installation is incomplete (library, linker shim or Android libraries).
    #[error("FairPlay setup: {0}")]
    Setup(String),
    /// Apple's libraries reported a failure.
    #[error("FairPlay: {0}")]
    Native(String),
    #[error("{0} contains a NUL byte")]
    Nul(&'static str),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}

fn held_by(pid: &Option<u32>) -> String {
    pid.map(|p| format!(" (pid {p})")).unwrap_or_default()
}

const MAX_CACHED_KEYS: usize = 64;
const OPEN_KEY_RETRY_DELAYS: [Duration; 3] = [
    Duration::from_millis(350),
    Duration::from_millis(1000),
    Duration::from_millis(2500),
];
/// No new attempt starts after this long. A slow or lossy network makes one FPS
/// call fail after ~10 s with `Invalid CKC`; the next one usually succeeds, and
/// giving up stops the song.
const OPEN_KEY_BUDGET: Duration = Duration::from_secs(25);

/// What a call refused by [`FfiLock::enter`] reports: a sign-in owns the library.
const SIGNING_IN: &str =
    "FairPlay is busy signing in to Apple Music; try again when the sign-in ends";

/// Gates every call into Apple's libraries once FairPlay has started.
///
/// - `hybris_open_kd_ctx_from_uri`, `hybris_backend_decrypt` and `hybris_get_m3u8` (plus
///   `hybris_free_string`) are *ordinary calls*, serialized by [`FfiLock::enter`] (and inside
///   `android::client`). Lease refreshes run on the recovery worker and bump the client epoch.
/// - `hybris_fairplay_init` re-authentication is *exclusive* ([`FfiLock::enter_sign_in`]): it
///   waits for any in-flight ordinary call, then refuses new ordinary calls immediately with
///   [`SIGNING_IN`] while running (including during 2FA waits, so playback never freezes on
///   user input and never enters storeservicescore mid-`AuthenticateFlow`).
/// - Initial startup (`drm_init` → `hybris_backend_init` → `hybris_fairplay_init`) runs under
///   `STARTED` before any [`FairPlay`] exists.
///
/// Lock order: `STARTED` → `FfiLock` → `ASK` / `Account` state.
#[derive(Default)]
struct FfiLock {
    state: Mutex<FfiState>,
    changed: Condvar,
}

#[derive(Default)]
struct FfiState {
    #[cfg(test)]
    waiters: usize,
    /// A call is inside the library.
    busy: bool,
    /// A sign-in owns the library or is waiting for it.
    signing_in: bool,
}

/// One call's hold on [`FfiLock`]; releases it when dropped.
struct FfiGuard<'a> {
    lock: &'a FfiLock,
    sign_in: bool,
}

impl FfiLock {
    #[cfg(test)]
    fn new() -> FfiLock {
        FfiLock::default()
    }

    fn lock(&self) -> MutexGuard<'_, FfiState> {
        lock(&self.state)
    }

    fn is_signing_in(&self) -> bool {
        self.lock().signing_in
    }

    /// An ordinary call: waits for another ordinary call to return. Returns None at once while
    /// a sign-in owns the library or waits for it, so it never waits on a 2FA code.
    fn enter(&self) -> Option<FfiGuard<'_>> {
        let mut st = self.lock();
        while st.busy && !st.signing_in {
            #[cfg(test)]
            {
                st.waiters += 1;
            }
            st = self
                .changed
                .wait(st)
                .unwrap_or_else(PoisonError::into_inner);
            #[cfg(test)]
            {
                st.waiters -= 1;
            }
        }
        if st.signing_in {
            return None;
        }
        st.busy = true;
        Some(FfiGuard {
            lock: self,
            sign_in: false,
        })
    }

    /// A re-authentication: refuses new ordinary calls at once. Then waits for an earlier
    /// sign-in and for the ordinary call in flight to return.
    fn enter_sign_in(&self) -> FfiGuard<'_> {
        let mut st = wait_while(&self.changed, self.lock(), |s| s.signing_in);
        st.signing_in = true;
        let mut st = wait_while(&self.changed, st, |s| s.busy);
        st.busy = true;
        FfiGuard {
            lock: self,
            sign_in: true,
        }
    }
}

impl Drop for FfiGuard<'_> {
    fn drop(&mut self) {
        let mut st = self.lock.lock();
        st.busy = false;
        if self.sign_in {
            st.signing_in = false;
        }
        drop(st);
        self.lock.changed.notify_all();
    }
}

/// Why [`FairPlay::open_key`] returned no context.
#[derive(Debug, PartialEq, Eq)]
enum KeyFailure {
    /// Refused while a sign-in owns the library ([`FfiLock`]).
    SigningIn,
    /// FairPlay did not give a context, after the retries.
    Failed,
    /// The decryptor's [`Canceller`] fired before a context opened.
    Cancelled,
}

#[derive(Default)]
struct CancelState {
    cancelled: AtomicBool,
    mu: Mutex<()>,
    cv: Condvar,
}

/// Ends a [`Decryptor`]'s key retries from any thread, so a stopped track's decode thread
/// and key warm-up do not keep retrying for up to [`OPEN_KEY_BUDGET`]. A native call already
/// running finishes first.
#[derive(Clone, Default)]
pub struct Canceller(Arc<CancelState>);

impl Canceller {
    pub fn cancel(&self) {
        self.0.cancelled.store(true, Ordering::Release);
        let _g = lock(&self.0.mu);
        self.0.cv.notify_all();
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.cancelled.load(Ordering::Acquire)
    }

    /// Sleeps for `delay`; false if cancelled meanwhile (wakes at once via condvar).
    fn sleep(&self, delay: Duration) -> bool {
        if self.is_cancelled() {
            return false;
        }
        let guard = lock(&self.0.mu);
        let _g = wait_timeout_while(&self.0.cv, guard, delay, |_| !self.is_cancelled());
        !self.is_cancelled()
    }
}

/// Contiguous zero-alloc-on-hit key cache (capped at [`MAX_CACHED_KEYS`]) with LRU
/// eviction that always keeps the shared prefetch key pinned.
#[derive(Default)]
pub(crate) struct KeyCache {
    entries: Vec<(String, String, KeyContext, u64)>,
    clock: u64,
}

impl KeyCache {
    fn find(&self, adam: &str, uri: &str) -> Option<usize> {
        self.entries
            .iter()
            .position(|(a, u, _, _)| a == adam && u == uri)
    }

    fn get(&mut self, adam: &str, uri: &str) -> Option<KeyContext> {
        let i = self.find(adam, uri)?;
        self.clock += 1;
        self.entries[i].3 = self.clock;
        Some(self.entries[i].2)
    }

    fn contains(&self, adam: &str, uri: &str) -> bool {
        self.find(adam, uri).is_some()
    }

    fn insert(&mut self, adam: String, uri: String, ctx: KeyContext) {
        self.clock += 1;
        if let Some(i) = self.find(&adam, &uri) {
            self.entries[i].2 = ctx;
            self.entries[i].3 = self.clock;
            return;
        }
        if self.entries.len() >= MAX_CACHED_KEYS
            && let Some((idx, _)) = self
                .entries
                .iter()
                .enumerate()
                .filter(|(_, (a, u, _, _))| !(a == "0" && u.eq_ignore_ascii_case(PREFETCH_KEY_STR)))
                .min_by_key(|(_, (_, _, _, used))| *used)
        {
            self.entries.swap_remove(idx);
        }
        self.entries.push((adam, uri, ctx, self.clock));
    }

    fn evict_stale(&mut self, stale_epoch: c_uint) {
        self.entries
            .retain(|(_, _, ctx, _)| ctx.epoch > stale_epoch);
    }
}

pub(crate) fn spawn_ffi(
    name: &str,
    f: impl FnOnce() + Send + 'static,
) -> std::io::Result<thread::JoinHandle<()>> {
    thread::Builder::new()
        .name(name.into())
        .stack_size(FFI_STACK_SIZE)
        .spawn(f)
}

type FfiJob = Box<dyn FnOnce() + Send>;

/// Reusable 8 MiB-stack worker for synchronous leaf FFI calls (`hls_url`), avoiding
/// per-call OS thread creation and 8 MiB stack allocation. Dropping closes the channel.
#[derive(Default)]
struct FfiWorker(Mutex<Option<mpsc::SyncSender<FfiJob>>>);

impl FfiWorker {
    fn run<R: Send + 'static>(
        &self,
        name: &str,
        f: impl FnOnce() -> R + Send + 'static,
    ) -> Option<R> {
        let (done_tx, done_rx) = mpsc::sync_channel(1);
        let mut job: Option<FfiJob> = Some(Box::new(move || {
            let _ = done_tx.send(f());
        }));
        for _ in 0..2 {
            let tx = {
                let mut slot = lock(&self.0);
                if slot.is_none() {
                    let (tx, rx) = mpsc::sync_channel::<FfiJob>(1);
                    spawn_ffi(name, move || {
                        while let Ok(job) = rx.recv() {
                            job();
                        }
                    })
                    .ok()?;
                    *slot = Some(tx);
                }
                slot.clone()?
            };
            match tx.send(job.take()?) {
                Ok(()) => return done_rx.recv().ok(),
                Err(mpsc::SendError(unsent)) => {
                    *lock(&self.0) = None;
                    job = Some(unsent);
                }
            }
        }
        None
    }
}

type WarmJob = (String, String, Canceller, bool);

#[derive(Default)]
struct WarmQueue {
    jobs: VecDeque<WarmJob>,
    started: bool,
    closed: bool,
}

/// Single lazily-started 8 MiB-stack worker for background key warm-ups, replacing
/// per-track/per-seek OS thread spawns and deduplicating queued requests.
#[derive(Default)]
struct WarmWorker(Arc<(Mutex<WarmQueue>, Condvar)>);

impl Drop for WarmWorker {
    fn drop(&mut self) {
        let mut q = lock(&self.0.0);
        q.closed = true;
        q.jobs.clear();
        drop(q);
        self.0.1.notify_all();
    }
}

impl WarmWorker {
    fn run_loop(state: Arc<(Mutex<WarmQueue>, Condvar)>, weak: Weak<FairPlay>) {
        loop {
            let job = {
                let mut q =
                    wait_while(&state.1, lock(&state.0), |q| !q.closed && q.jobs.is_empty());
                if q.closed {
                    return;
                }
                q.jobs.pop_front()
            };
            let Some((adam, uri, cancel, prefetch)) = job else {
                continue;
            };
            let Some(fp) = weak.upgrade() else { return };
            if cancel.is_cancelled() || fp.has_cached_key(&adam, &uri) {
                continue;
            }
            let begun = Instant::now();
            let ok = fp.open_key_str(&adam, &uri, &cancel).is_ok();
            let kind = if prefetch { "prefetch" } else { "track" };
            log::debug!(
                "FairPlay {kind} key warm-up finished in {:?} (ok={ok})",
                begun.elapsed()
            );
        }
    }

    fn enqueue(
        &self,
        fp: &Arc<FairPlay>,
        adam: &str,
        uri: &str,
        cancel: Canceller,
        prefetch: bool,
    ) {
        if cancel.is_cancelled() || fp.has_cached_key(adam, uri) || fp.ffi.is_signing_in() {
            return;
        }
        let mut q = lock(&self.0.0);
        if q.closed {
            return;
        }
        q.jobs.retain(|(_, _, c, _)| !c.is_cancelled());
        if let Some((_, _, existing_cancel, existing_prefetch)) =
            q.jobs.iter_mut().find(|(a, u, _, _)| a == adam && u == uri)
        {
            *existing_cancel = cancel;
            *existing_prefetch = *existing_prefetch && prefetch;
            return;
        }
        q.jobs
            .push_back((adam.to_owned(), uri.to_owned(), cancel, prefetch));
        let start = !q.started;
        if start {
            q.started = true;
        }
        drop(q);
        self.0.1.notify_one();
        if start {
            let (state, weak) = (self.0.clone(), Arc::downgrade(fp));
            if let Err(e) = spawn_ffi("echovault-fp-warm", move || Self::run_loop(state, weak)) {
                lock(&self.0.0).started = false;
                log::warn!("could not start FairPlay key warm-up worker: {e}");
            }
        }
    }
}

/// The process-wide FairPlay session. Dropping the last handle does not stop it: it lives,
/// with the session lock, until the process exits.
pub struct FairPlay {
    api: &'static ffi::Api,
    /// Gates every call into the library once it has started (see [`FfiLock`]).
    ffi: FfiLock,
    /// Opened `(adam_id, key_uri)` contexts, reused across `warm_track_key`,
    /// segment 0 → segment 1 transitions, and seeks until `StaleKey` evicts them.
    keys: Mutex<KeyCache>,
    ffi_worker: FfiWorker,
    warm_worker: WarmWorker,
    base_dir: PathBuf,
    _lock: File,
}

impl std::fmt::Debug for FairPlay {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FairPlay")
            .field("base_dir", &self.base_dir)
            .finish_non_exhaustive()
    }
}

struct Started {
    api: Option<&'static ffi::Api>,
    fairplay: Option<Arc<FairPlay>>,
}

static STARTED: Mutex<Started> = Mutex::new(Started {
    api: None,
    fairplay: None,
});

impl FairPlay {
    /// Starts FairPlay from the saved session: takes the session lock, requires the
    /// session-ready marker and device-id, clears the stale key store, then drm_init →
    /// hybris_backend_init → hybris_fairplay_init, and warms the prefetch key in the
    /// background. Blocks for the Android library load (~10 s); call it off the UI thread.
    ///
    /// The first successful start wins: later calls return the same session. A failed start
    /// can be retried. Apple asking for a sign-in fails the start (no one can answer here);
    /// the app signs in through [`Account`].
    pub fn start(paths: &Paths) -> Result<Arc<FairPlay>, Error> {
        start_session(paths, None, true).map_err(|e| match e {
            Error::Native(why) if why == SIGN_IN_CANCELLED => Error::NotSignedIn(
                "Apple asked to sign in again; sign in to Apple Music in EchoVault's Settings".into(),
            ),
            e => e,
        })
    }

    /// A decryptor with no key selected.
    pub fn decryptor(self: &Arc<Self>) -> Decryptor {
        Decryptor {
            fairplay: self.clone(),
            key: None,
            cancel: Canceller::default(),
        }
    }

    /// The saved account's Media-User-Token (`MUSIC_TOKEN`), read fresh on every call: the
    /// FairPlay session may refresh it. Never log it.
    pub fn media_user_token(&self) -> Option<String> {
        session::read_trimmed(&self.base_dir.join("MUSIC_TOKEN"))
    }

    /// The saved account's numeric storefront ID ("143441" for the US) from `STOREFRONT_ID`,
    /// without the "-2,31" suffix Apple's library stores. amp-api catalog paths take the
    /// two-letter code: resolve it with `GET /v1/me/storefront` (this crate has no table).
    pub fn storefront_id(&self) -> Option<String> {
        session::read_trimmed(&self.base_dir.join("STOREFRONT_ID"))
            .map(|raw| session::normalize_storefront(&raw).to_owned())
            .filter(|id| !id.is_empty())
    }

    pub(crate) fn new_session(api: &'static ffi::Api, base_dir: PathBuf, lock: File) -> Arc<Self> {
        Arc::new(FairPlay {
            api,
            ffi: FfiLock::default(),
            keys: Mutex::default(),
            ffi_worker: FfiWorker::default(),
            warm_worker: WarmWorker::default(),
            base_dir,
            _lock: lock,
        })
    }

    /// Ask Apple's FairPlay lease manager for the device-authenticated HLS master
    /// playlist URL for `adam_id` (carries 96/192 kHz ALAC variants that the public
    /// catalog's `enhancedHls` omits on many Hi-Res tracks). Safe from any thread. None while
    /// a sign-in runs ([`FfiLock`]).
    pub fn hls_url(self: &Arc<Self>, adam_id: &str) -> Option<String> {
        let id: c_ulong = adam_id.parse().ok()?;
        let get_m3u8 = self.api.hybris_get_m3u8?;
        let free_string = self.api.hybris_free_string?;
        // Acquire FfiLock before touching the reusable 8 MiB-stack worker: fails fast
        // during sign-in without spawning anything, and guarantees exclusive worker access.
        let _in = self.ffi.enter()?;
        self.ffi_worker.run("echovault-fp-m3u8", move || {
            // SAFETY: `get_m3u8` returns NULL or a heap-allocated NUL-terminated string
            // freed via `free_string` (both from the android module).
            let ptr = unsafe { get_m3u8(id) };
            if ptr.is_null() {
                return None;
            }
            // SAFETY: non-NULL, NUL-terminated string valid until `free_string`.
            let url = unsafe { CStr::from_ptr(ptr) }
                .to_str()
                .ok()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            // SAFETY: `ptr` was returned by `get_m3u8` in the same library.
            unsafe { free_string(ptr) };
            url
        })?
    }

    fn has_cached_key(&self, adam: &str, uri: &str) -> bool {
        lock(&self.keys).contains(adam, uri)
    }

    /// Opens (or reuses a cached) key context without heap allocations on cache hits;
    /// the handle is owned by libandroidappmusic.so and never freed. Retries briefly on
    /// transient FPS failures (`Invalid CKC`, lease recovery in progress). Gives up at
    /// once while a sign-in owns the library.
    fn open_key_str(
        &self,
        adam: &str,
        uri: &str,
        cancel: &Canceller,
    ) -> Result<KeyContext, KeyFailure> {
        if let Some(ctx) = lock(&self.keys).get(adam, uri) {
            return Ok(ctx);
        }
        let (Ok(adam_c), Ok(uri_c)) = (CString::new(adam), CString::new(uri)) else {
            return Err(KeyFailure::Failed);
        };
        let begun = Instant::now();
        for attempt in 0..=OPEN_KEY_RETRY_DELAYS.len() {
            if let Some(delay) = attempt.checked_sub(1).map(|i| OPEN_KEY_RETRY_DELAYS[i]) {
                if begun.elapsed() + delay >= OPEN_KEY_BUDGET {
                    break;
                }
                log::warn!(
                    "FairPlay key request failed, retrying (attempt {})",
                    attempt + 1
                );
                if !cancel.sleep(delay) {
                    return Err(KeyFailure::Cancelled);
                }
            }
            if cancel.is_cancelled() {
                return Err(KeyFailure::Cancelled);
            }
            let Some(_in) = self.ffi.enter() else {
                log::warn!("FairPlay key request refused: a sign-in is running");
                return Err(KeyFailure::SigningIn);
            };
            // A previous request can hold the gate for seconds. Recheck after
            // waiting, and publish the result before admitting the next waiter.
            if cancel.is_cancelled() {
                return Err(KeyFailure::Cancelled);
            }
            if let Some(ctx) = lock(&self.keys).get(adam, uri) {
                return Ok(ctx);
            }
            if begun.elapsed() >= OPEN_KEY_BUDGET {
                break;
            }
            let mut epoch: c_uint = 0;
            // SAFETY: both strings outlive the call and epoch is a valid out pointer.
            let handle = unsafe {
                (self.api.hybris_open_kd_ctx_from_uri)(adam_c.as_ptr(), uri_c.as_ptr(), &mut epoch)
            };
            if let Some(handle) = NonNull::new(handle) {
                let ctx = KeyContext { handle, epoch };
                lock(&self.keys).insert(adam.to_owned(), uri.to_owned(), ctx);
                return Ok(ctx);
            }
        }
        Err(KeyFailure::Failed)
    }

    fn evict_stale(&self, stale_epoch: c_uint) {
        lock(&self.keys).evict_stale(stale_epoch);
    }

    /// Opens the shared prefetch key so segment 0 of every track decrypts without the
    /// ~5 s first-use class loading.
    fn warm_prefetch_key(self: &Arc<Self>) {
        self.warm_worker
            .enqueue(self, "0", PREFETCH_KEY_STR, Canceller::default(), true);
    }

    /// Signs the running session in again (another account, or one that expired) with
    /// `login`, answering Apple's code requests through `ask`. Owns the library for the whole
    /// call, the code wait included; other calls are refused meanwhile ([`FfiLock`]).
    fn sign_in(
        &self,
        paths: &Paths,
        device_info: &str,
        login: &signin::Login,
        ask: Ask,
    ) -> Result<(), Error> {
        let _owner = self.ffi.enter_sign_in();
        // Dropped before `_owner`: no code request finds this sign-in's answerer afterwards.
        let _ask = AskGuard::install(ask);
        fairplay_init(self.api, paths, device_info, Some(login))
    }
}

/// What `hybris_last_error` says when the auth callback gave no code (cancel, timeout).
pub(crate) const SIGN_IN_CANCELLED: &str = "Sign-in cancelled";

/// Answers Apple's requests during a sign-in: called with the request kind ("2fa"), returns
/// the reply ("" cancels). Runs on the FFI thread and may block until the user answers.
pub(crate) type Ask = Arc<dyn Fn(&str) -> String + Send + Sync>;

/// The sign-in in progress's [`Ask`]. The auth callback finds its answerer here; without one (a
/// session-reuse start) every request is cancelled.
static ASK: Mutex<Option<Ask>> = Mutex::new(None);

/// Installs an [`Ask`] for the duration of one native call.
struct AskGuard;

impl AskGuard {
    fn install(ask: Ask) -> AskGuard {
        *lock(&ASK) = Some(ask);
        AskGuard
    }
}

impl Drop for AskGuard {
    fn drop(&mut self) {
        *lock(&ASK) = None;
    }
}

/// Starts FairPlay (session reuse when `login` is None) or signs in (also when FairPlay
/// is already up, via [`FairPlay::sign_in`] under [`FfiLock`]). When `spawn_ffi` is true,
/// runs the native call on an [`FFI_STACK_SIZE`] thread; otherwise the caller already has one.
pub(crate) fn start_session(
    paths: &Paths,
    login: Option<(&signin::Login, Ask)>,
    spawn_ffi: bool,
) -> Result<Arc<FairPlay>, Error> {
    let mut started = lock(&STARTED);
    if let Some(fairplay) = started.fairplay.clone() {
        let Some((login, ask)) = login else {
            return Ok(fairplay);
        };
        // A sign-out removed mpl_db/; storeservicescore needs it to save the account.
        session::mkdir_private(&paths.base_dir.join("mpl_db"))?;
        let device_info = session::ensure_device_info(&paths.base_dir)?;
        let run = || fairplay.sign_in(paths, &device_info, login, ask);
        run_ffi(spawn_ffi, "echovault-fp-signin", run)?;
        return Ok(fairplay);
    }

    let session_lock = session::lock(&paths.base_dir)?;
    let device_info = match login {
        None => {
            if !paths.base_dir.join(session::SESSION_READY).is_file() {
                return Err(Error::NotSignedIn(
                    "no saved session; sign in to Apple Music in EchoVault's Settings to enable lossless"
                        .into(),
                ));
            }
            session::device_info(&paths.base_dir)?
        }
        Some(_) => {
            session::mkdir_private(&paths.base_dir.join("mpl_db"))?;
            session::ensure_device_info(&paths.base_dir)?
        }
    };
    // libhybris-core.so calls exit(1) when q.so is missing.
    let q_so = paths.linker_dir.join("q.so");
    if !q_so.is_file() {
        return Err(Error::Setup(format!(
            "the Android linker shim is missing ({}); reinstall EchoVault",
            q_so.display()
        )));
    }
    if !paths.lib64_dir.is_dir() {
        return Err(Error::Setup(format!(
            "the FairPlay libraries are not installed (looked in {}); download them in EchoVault's Settings",
            paths.lib64_dir.display()
        )));
    }
    session::clear_key_store(&paths.base_dir)?;

    let api = *started
        .api
        .get_or_insert_with(|| Box::leak(Box::new(android::api())));

    let begun = Instant::now();
    let _ask = login
        .as_ref()
        .map(|(_, ask)| AskGuard::install(ask.clone()));
    let login = login.map(|(login, _)| login);
    run_ffi(spawn_ffi, "echovault-fp-init", || {
        init(api, paths, &device_info, login)
    })?;
    log::info!(
        "FairPlay ready via Android libraries ({}) in {:?}",
        paths.lib64_dir.display(),
        begun.elapsed()
    );

    let fairplay = FairPlay::new_session(api, paths.base_dir.clone(), session_lock);
    started.fairplay = Some(fairplay.clone());
    drop(started);
    fairplay.warm_prefetch_key();
    Ok(fairplay)
}

/// Runs `f` directly or on a scoped [`FFI_STACK_SIZE`] thread when `spawn` is true.
fn run_ffi<T: Send>(
    spawn: bool,
    name: &str,
    f: impl FnOnce() -> Result<T, Error> + Send,
) -> Result<T, Error> {
    if !spawn {
        return f();
    }
    thread::scope(|s| {
        thread::Builder::new()
            .name(name.into())
            .stack_size(FFI_STACK_SIZE)
            .spawn_scoped(s, f)?
            .join()
            .unwrap_or_else(|_| Err(Error::Native("FairPlay start panicked".into())))
    })
}

/// A C copy of a secret, zeroed when dropped.
struct SecretCString(CString);

impl SecretCString {
    fn new(s: &str, what: &'static str) -> Result<SecretCString, Error> {
        CString::new(s)
            .map(SecretCString)
            .map_err(|_| Error::Nul(what))
    }
}

impl Drop for SecretCString {
    fn drop(&mut self) {
        let mut bytes = std::mem::take(&mut self.0).into_bytes_with_nul();
        signin::zero(&mut bytes);
    }
}

/// hybris_fairplay_init: session reuse without `login`, a sign-in with it.
fn fairplay_init(
    api: &ffi::Api,
    paths: &Paths,
    device_info: &str,
    login: Option<&signin::Login>,
) -> Result<(), Error> {
    let base = path_cstring(&paths.base_dir, "session directory")?;
    let lib64 = path_cstring(&paths.lib64_dir, "lib64 directory")?;
    let device = CString::new(device_info).map_err(|_| Error::Nul("device info"))?;
    let creds = login
        .map(|l| {
            Ok::<_, Error>((
                SecretCString::new(l.email.expose(), "Apple ID")?,
                SecretCString::new(l.password.expose(), "password")?,
            ))
        })
        .transpose()?;
    let (user, pass) = match &creds {
        Some((user, pass)) => (user.0.as_ptr(), pass.0.as_ptr()),
        None => (ptr::null(), ptr::null()),
    };
    // SAFETY: NUL-terminated strings that outlive the call; NULL credentials reuse the saved
    // session; the callback ignores its NULL user data and finds its answerer in ASK.
    let ret = unsafe {
        (api.hybris_fairplay_init)(
            base.as_ptr(),
            device.as_ptr(),
            lib64.as_ptr(),
            user,
            pass,
            Some(auth_callback),
            ptr::null_mut(),
        )
    };
    drop(creds);
    if ret == 0 {
        return Ok(());
    }
    // SAFETY: returns NULL or a NUL-terminated string valid until the next sign-in, and no
    // sign-in can run concurrently (STARTED is held by the caller; a re-authentication also
    // owns the FfiLock).
    let why = unsafe { lossy((api.hybris_last_error)()) };
    Err(Error::Native(if !why.is_empty() {
        why
    } else if login.is_some() {
        format!("Apple's sign-in did not complete (code {ret})")
    } else {
        format!("FairPlay did not start (code {ret})")
    }))
}

/// drm_init → hybris_backend_init → hybris_fairplay_init, the first start of the process.
fn init(
    api: &ffi::Api,
    paths: &Paths,
    device_info: &str,
    login: Option<&signin::Login>,
) -> Result<(), Error> {
    let base = path_cstring(&paths.base_dir, "session directory")?;
    let lib64 = path_cstring(&paths.lib64_dir, "lib64 directory")?;
    let linker = path_cstring(&paths.linker_dir, "linker directory")?;
    let device = CString::new(device_info).map_err(|_| Error::Nul("device info"))?;
    let config = ffi::DrmConfig {
        base_directory: base.as_ptr(),
        lib64_directory: ptr::null(),
        username: ptr::null(),
        password: ptr::null(),
        device_info: device.as_ptr(),
        offline_only: 0,
        auth_callback: Some(auth_callback),
        auth_user_data: ptr::null_mut(),
        state_callback: Some(state_callback),
        state_user_data: ptr::null_mut(),
    };
    // SAFETY: config and its strings outlive the call; drm_init copies what it keeps.
    let ret = unsafe { (api.drm_init)(&config) };
    if ret != 0 {
        return Err(Error::Native(format!("drm_init failed (code {ret})")));
    }
    let shutdown = || {
        // SAFETY: drm_init succeeded; drm_shutdown does nothing to a loaded session.
        unsafe { (api.drm_shutdown)() }
    };
    let core = path_cstring(&paths.library, "libhybris-core.so path")?;
    // SAFETY: NUL-terminated paths that outlive the call.
    let ret = unsafe { (api.hybris_backend_init)(linker.as_ptr(), lib64.as_ptr(), core.as_ptr()) };
    if ret != 0 {
        shutdown();
        return Err(Error::Setup(format!(
            "the Android runtime could not start (code {ret})"
        )));
    }
    fairplay_init(api, paths, device_info, login).inspect_err(|_| shutdown())
}

fn path_cstring(path: &Path, what: &'static str) -> Result<CString, Error> {
    CString::new(path.as_os_str().as_bytes()).map_err(|_| Error::Nul(what))
}

/// C string for logging; "" for NULL.
///
/// # Safety
/// `s` is NULL or a NUL-terminated string valid for the call.
unsafe fn lossy(s: *const c_char) -> String {
    if s.is_null() {
        return String::new();
    }
    // SAFETY: non-NULL and NUL-terminated per the caller.
    unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned()
}

/// Apple wants a 2FA code (or credentials). Asks the sign-in in progress ([`ASK`]), which
/// blocks until the user answers; without one, answers with an empty string, which cancels
/// that sign-in attempt. The reply is never logged.
unsafe extern "C" fn auth_callback(
    kind: *const c_char,
    out: *mut c_char,
    size: c_int,
    _user_data: *mut c_void,
) {
    let Ok(size) = usize::try_from(size) else {
        return;
    };
    if out.is_null() || size == 0 {
        return;
    }
    // SAFETY: the library passes a writable buffer of `size` bytes.
    let buf = unsafe { std::slice::from_raw_parts_mut(out.cast::<u8>(), size) };
    buf.fill(0);
    // SAFETY: the library passes NULL or a NUL-terminated challenge type.
    let kind = unsafe { lossy(kind) };
    let Some(ask) = lock(&ASK).clone() else {
        log::warn!("Apple asked for {kind:?} with no sign-in in progress; cancelling it");
        return;
    };
    let mut reply = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| ask(&kind)))
        .unwrap_or_default()
        .into_bytes();
    let n = reply.len().min(size - 1);
    buf[..n].copy_from_slice(&reply[..n]);
    signin::zero(&mut reply);
}

unsafe extern "C" fn state_callback(state: *const c_char, _user_data: *mut c_void) {
    // SAFETY: the library passes NULL or a NUL-terminated DRM_STATE_* name.
    let state = unsafe { lossy(state) };
    log::info!("FairPlay state: {state}");
}

#[derive(Clone, Copy)]
struct KeyContext {
    handle: NonNull<c_void>,
    epoch: c_uint,
}

// SAFETY: the handle is an opaque token owned by libandroidappmusic.so; it is only passed back to
// the library under FairPlay's FfiLock, from whichever thread holds the decryptor.
unsafe impl Send for KeyContext {}

/// [`ev_apple_stream::SampleDecryptor`] over the FairPlay session. Call from a thread with at
/// least [`FFI_STACK_SIZE`] of stack.
pub struct Decryptor {
    fairplay: Arc<FairPlay>,
    key: Option<KeyContext>,
    cancel: Canceller,
}

impl Decryptor {
    /// Stops this decryptor's key opens, including its warm-ups, at their next retry.
    pub fn canceller(&self) -> Canceller {
        self.cancel.clone()
    }
}

impl ev_apple_stream::SampleDecryptor for Decryptor {
    fn open_key(&mut self, adam_id: &str, key_uri: &str) -> ev_apple_stream::Result<()> {
        for (val, what) in [(adam_id, "adam id"), (key_uri, "key URI")] {
            if val.as_bytes().contains(&0) {
                return Err(ev_apple_stream::Error::Decrypt(format!(
                    "{what} contains a NUL byte"
                )));
            }
        }
        self.key = None;
        self.key = Some(
            self.fairplay
                .open_key_str(adam_id, key_uri, &self.cancel)
                .map_err(|e| {
                    ev_apple_stream::Error::Decrypt(
                        match e {
                            KeyFailure::SigningIn => SIGNING_IN,
                            KeyFailure::Cancelled => "the track was stopped",
                            KeyFailure::Failed => "FairPlay could not open the playback key",
                        }
                        .into(),
                    )
                })?,
        );
        Ok(())
    }

    fn warm_key(&self, adam_id: &str, key_uri: &str) {
        if adam_id.as_bytes().contains(&0) || key_uri.as_bytes().contains(&0) {
            return;
        }
        self.fairplay.warm_worker.enqueue(
            &self.fairplay,
            adam_id,
            key_uri,
            self.cancel.clone(),
            false,
        );
    }

    fn decrypt(&mut self, data: &mut [u8]) -> ev_apple_stream::Result<()> {
        let key = self
            .key
            .ok_or_else(|| ev_apple_stream::Error::Decrypt("no FairPlay key is open".into()))?;
        if data.is_empty() {
            return Ok(());
        }
        let len = u32::try_from(data.len())
            .map_err(|_| ev_apple_stream::Error::Decrypt("sample too large".into()))?;
        let ret = {
            let Some(_in) = self.fairplay.ffi.enter() else {
                return Err(ev_apple_stream::Error::Decrypt(SIGNING_IN.into()));
            };
            // SAFETY: handle and epoch come from hybris_open_kd_ctx_from_uri (the library reports
            // a freed context as STALE); data is a live, exclusive buffer of `len` bytes.
            unsafe {
                (self.fairplay.api.hybris_backend_decrypt)(
                    key.handle.as_ptr(),
                    key.epoch,
                    data.as_mut_ptr(),
                    len,
                )
            }
        };
        match ret {
            0 => Ok(()),
            ffi::HYBRIS_ERR_STALE_CONTEXT => {
                self.fairplay.evict_stale(key.epoch);
                self.key = None;
                Err(ev_apple_stream::Error::StaleKey)
            }
            ret => Err(ev_apple_stream::Error::Decrypt(format!(
                "FairPlay decrypt failed (code {ret}, {len} bytes)"
            ))),
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::path::PathBuf;

    /// A fresh directory under the system temp dir, removed on drop.
    pub(crate) struct TempDir(pub PathBuf);

    impl TempDir {
        pub(crate) fn new(name: &str) -> TempDir {
            let dir =
                std::env::temp_dir().join(format!("echovault-fp-{}-{name}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// Serializes the tests that use process-wide state (`ASK`, the mock library's counters).
    pub(crate) fn serial() -> std::sync::MutexGuard<'static, ()> {
        static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());
        crate::lock(&SERIAL)
    }

    #[test]
    fn handles_are_send_and_sync() {
        fn send_sync<T: Send + Sync>() {}
        fn send<T: Send>() {}
        send_sync::<super::FairPlay>();
        send_sync::<super::Account>();
        send::<super::Decryptor>();
    }

    #[test]
    fn auth_callback_asks_the_sign_in_and_fills_the_buffer() {
        use std::ffi::{c_char, c_int};
        let _serial = serial();
        let call = |size: usize| {
            let mut buf = vec![b'x' as c_char; size];
            let sz = c_int::try_from(size).unwrap();
            // SAFETY: a NUL-terminated kind and a writable buffer of `size` bytes.
            unsafe {
                super::auth_callback(c"2fa".as_ptr(), buf.as_mut_ptr(), sz, std::ptr::null_mut())
            };
            buf.iter().map(|&c| c as u8).collect::<Vec<u8>>()
        };
        assert_eq!(call(8), vec![0; 8]);
        let asked = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let log = asked.clone();
        let guard = super::AskGuard::install(std::sync::Arc::new(move |kind: &str| {
            log.lock().unwrap().push(kind.to_owned());
            "123456".to_owned()
        }));
        assert_eq!(call(16), b"123456\0\0\0\0\0\0\0\0\0\0");
        assert_eq!(call(4), b"123\0", "truncated, always NUL-terminated");
        assert_eq!(*asked.lock().unwrap(), vec!["2fa", "2fa"]);
        drop(guard);
        assert_eq!(call(8), vec![0; 8]);
    }

    #[test]
    fn busy_names_the_pid() {
        let e = super::Error::Busy { pid: Some(42) }.to_string();
        assert_eq!(
            e,
            "another EchoVault process is using the FairPlay session (pid 42); quit it to stream here"
        );
    }
}
