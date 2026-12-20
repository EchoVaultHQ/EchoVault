//! Network throughput, measured on media downloads and shared by every track, so the
//! player can pick a rendition the connection can carry.

use std::{
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};

/// Reads are pooled into windows of at least this much time spent waiting on the
/// socket before they count, so a burst out of the kernel's buffer does not read as a
/// fast network.
const WINDOW: Duration = Duration::from_millis(750);
/// Weight of the newest window in the running average. The average is of time per
/// bit (a harmonic mean), so a slowdown shows within a window or two while a burst of
/// speed counts only once it lasts.
const ALPHA: f64 = 0.35;

/// The running throughput estimate.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Estimate {
    pub bits_per_sec: f64,
    /// Time since the newest window.
    pub age: Duration,
}

#[derive(Debug)]
pub struct Meter {
    state: Mutex<State>,
}

#[derive(Debug)]
struct State {
    bits_per_sec: f64,
    samples: u32,
    at: Option<Instant>,
}

impl Default for Meter {
    fn default() -> Self {
        Self::new()
    }
}

impl Meter {
    pub const fn new() -> Meter {
        Meter {
            state: Mutex::new(State {
                bits_per_sec: 0.0,
                samples: 0,
                at: None,
            }),
        }
    }

    /// The meter every media download in this process feeds.
    pub fn global() -> &'static Meter {
        static GLOBAL: Meter = Meter::new();
        &GLOBAL
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Counts `bytes` that took `busy` to arrive.
    pub fn record(&self, bytes: u64, busy: Duration) {
        if busy.is_zero() {
            return;
        }
        // A window with nothing received counts as one byte, so the mean stays finite.
        let sample = (bytes.max(1) as f64 * 8.0) / busy.as_secs_f64();
        let mut s = self.lock();
        s.bits_per_sec = if s.samples == 0 {
            sample
        } else {
            1.0 / (ALPHA / sample + (1.0 - ALPHA) / s.bits_per_sec)
        };
        s.samples = s.samples.saturating_add(1);
        s.at = Some(Instant::now());
    }

    /// None until a download has run for one window.
    pub fn estimate(&self) -> Option<Estimate> {
        let s = self.lock();
        let at = s.at?;
        Some(Estimate {
            bits_per_sec: s.bits_per_sec,
            age: at.elapsed(),
        })
    }
}

/// One download's reads, pooled until they fill a [`WINDOW`].
#[derive(Debug, Default)]
pub(crate) struct Window {
    bytes: u64,
    busy: Duration,
}

impl Window {
    /// Counts one read of `bytes` (0 for one that failed or timed out) that took `busy`.
    pub(crate) fn add(&mut self, meter: &Meter, bytes: u64, busy: Duration) {
        self.bytes += bytes;
        self.busy += busy;
        if self.busy >= WINDOW {
            meter.record(self.bytes, self.busy);
            *self = Window::default();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_reads_pool_into_one_window() {
        let meter = Meter::new();
        let mut window = Window::default();
        for _ in 0..7 {
            window.add(&meter, 10_000, Duration::from_millis(100));
        }
        assert_eq!(meter.estimate(), None, "700 ms is under one window");
        window.add(&meter, 10_000, Duration::from_millis(100));
        let estimate = meter.estimate().unwrap();
        // 80 kB in 0.8 s.
        assert!((estimate.bits_per_sec - 800_000.0).abs() < 1.0);
    }

    #[test]
    fn a_slowdown_shows_within_two_windows() {
        let meter = Meter::new();
        for _ in 0..5 {
            meter.record(6_250_000, Duration::from_secs(1)); // 50 Mbps
        }
        meter.record(50_000, Duration::from_secs(1)); // 400 kbps
        meter.record(50_000, Duration::from_secs(1));
        let now = meter.estimate().unwrap().bits_per_sec;
        assert!(now < 1_000_000.0, "still {now} bps after two slow windows");
    }

    #[test]
    fn a_stall_drags_the_estimate_down() {
        let meter = Meter::new();
        meter.record(1_000_000, Duration::from_secs(1));
        let fast = meter.estimate().unwrap().bits_per_sec;
        let mut window = Window::default();
        // A read that timed out after 12 s with nothing.
        window.add(&meter, 0, Duration::from_secs(12));
        let slow = meter.estimate().unwrap().bits_per_sec;
        assert!(slow < fast * 0.7, "{slow} vs {fast}");
    }
}
