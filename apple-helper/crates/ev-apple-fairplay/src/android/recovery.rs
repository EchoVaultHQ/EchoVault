//! What happens when Apple ends the playback lease or reports a playback error.
//!
//! - A lease end (another device took over the account's stream, or the lease expired) only
//!   marks the lease lost. The next key or playlist request renews it, so EchoVault never takes
//!   the stream back from another device on its own.
//! - A playback error schedules a refresh on the recovery thread: a new lease, every key
//!   context reset, the prefetch key reopened. Until it succeeds, key and playlist requests
//!   are refused; failures retry with backoff (1, 2, 5, 10, then every 30 s).
//!
//! Apple's callbacks must return at once, so they only queue work here.

use crate::{lock, wait_while};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Condvar, Mutex};
use std::thread;
use std::time::Duration;

const RUNNING: u8 = 0;
const SCHEDULED: u8 = 1;
const REFRESHING: u8 = 2;
const FAILED: u8 = 3;

const BACKOFF: [Duration; 5] = [
    Duration::from_secs(1),
    Duration::from_secs(2),
    Duration::from_secs(5),
    Duration::from_secs(10),
    Duration::from_secs(30),
];

static STATE: AtomicU8 = AtomicU8::new(RUNNING);
static LEASE_LOST: AtomicBool = AtomicBool::new(false);
static STARTED: AtomicBool = AtomicBool::new(false);
/// Refreshes asked for and not yet started.
static PENDING: Mutex<u32> = Mutex::new(0);
static WAKE: Condvar = Condvar::new();

/// Starts the recovery thread, once. Without it a playback error would block every key
/// request for good, so a failure to start is a failure to start FairPlay.
pub fn start() -> Result<(), String> {
    if STARTED.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    crate::spawn_ffi("echovault-fp-recovery", worker)
        .map(drop)
        .map_err(|e| {
            STARTED.store(false, Ordering::SeqCst);
            log::error!("could not start FairPlay lease recovery: {e}");
            format!("FairPlay could not start its lease recovery ({e})")
        })
}

/// A sign-in renewed the whole session: forget queued refreshes and a lost lease.
pub fn reset() {
    *lock(&PENDING) = 0;
    LEASE_LOST.store(false, Ordering::SeqCst);
    STATE.store(RUNNING, Ordering::SeqCst);
}

/// Key and playlist requests are refused while this is true.
pub fn active() -> bool {
    STATE.load(Ordering::SeqCst) != RUNNING
}

/// True once after the lease ended: the caller renews it.
pub fn take_lease_lost() -> bool {
    LEASE_LOST.swap(false, Ordering::SeqCst)
}

/// The renewal after a lease end failed: the next request tries again.
pub fn lease_ended_again() {
    LEASE_LOST.store(true, Ordering::SeqCst);
}

pub fn lease_ended(code: i32) {
    log::warn!(
        "FairPlay lease ended (code {code}{}); renewing it at the next request",
        if code == 3084 {
            ", another device is playing or the lease expired"
        } else {
            ""
        }
    );
    LEASE_LOST.store(true, Ordering::SeqCst);
}

pub fn playback_failed() {
    log::warn!("FairPlay playback error; refreshing the lease");
    schedule();
}

fn schedule() {
    *lock(&PENDING) += 1;
    // Requests are refused from now on, not only once the worker wakes.
    STATE.store(SCHEDULED, Ordering::SeqCst);
    WAKE.notify_one();
}

fn worker() {
    let mut failures = 0usize;
    loop {
        {
            let mut pending = wait_while(&WAKE, lock(&PENDING), |n| *n == 0);
            // A burst of events makes one refresh.
            *pending = 0;
        }
        STATE.store(SCHEDULED, Ordering::SeqCst);
        let delay = BACKOFF[failures.min(BACKOFF.len() - 1)];
        log::info!("FairPlay recovery attempt {} in {delay:?}", failures + 1);
        thread::sleep(delay);

        STATE.store(REFRESHING, Ordering::SeqCst);
        let ok = super::client().is_some_and(|c| c.refresh());
        if ok {
            failures = 0;
            STATE.store(RUNNING, Ordering::SeqCst);
            log::info!("FairPlay recovered");
        } else {
            failures += 1;
            STATE.store(FAILED, Ordering::SeqCst);
            log::warn!("FairPlay recovery failed ({failures} in a row); retrying");
            // No further event may come (a transient network failure): retry on our own.
            *lock(&PENDING) += 1;
        }
    }
}
