//! Playback observations shared by listening history and scrobbling.
//! A play can span several uninterrupted segments. Count only distinct audio heard.
use crate::{PlayerState, PlayerStatus, Track};
use std::time::Instant;

/// Position/wall mismatch above this is a seek, not playback. Poll intervals vary with the transport state.
const SEEK_SLOP_MS: u64 = 2_000;
/// A restart is a jump back to within this of the start.
const RESTART_AT_MS: u64 = 1_500;
/// Previous position within this of the duration counts as "reached the end".
const RESTART_END_SLACK_MS: u64 = 3_000;
pub(crate) fn duration_to_ms(duration: std::time::Duration) -> u64 {
    u64::try_from(duration.as_millis()).unwrap_or(u64::MAX)
}

pub fn track_key(track: &Track) -> String {
    if !track.id.is_empty() {
        track.id.clone()
    } else {
        format!("{}\u{1}{}\u{1}{}", track.artist, track.title, track.album)
    }
}

/// Zero-allocation equivalent of `track_key(track) == key`.
pub fn track_matches_key(track: &Track, key: &str) -> bool {
    if !track.id.is_empty() {
        return key == track.id;
    }
    let Some(rest) = key.strip_prefix(track.artist.as_str()) else {
        return false;
    };
    let Some(rest) = rest.strip_prefix('\u{1}') else {
        return false;
    };
    let Some(rest) = rest.strip_prefix(track.title.as_str()) else {
        return false;
    };
    let Some(rest) = rest.strip_prefix('\u{1}') else {
        return false;
    };
    rest == track.album
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndReason {
    SkipForward,
    SkipBackward,
    Exit,
    Pause,
    Seek,
    Natural,
    Stop,
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlayEvent {
    Start { position_ms: u64, new_play: bool },
    End { position_ms: u64, reason: EndReason },
    HistoryDue,
    ScrobbleDue { started_ms: u64, duration_ms: u64 },
}

/// A service consuming a single shared timeline. Only the tracker samples the clock.
pub trait PlaySink {
    fn on_play_events(
        &mut self,
        track: &Track,
        status: &PlayerStatus,
        at_ms: u64,
        events: &[PlayEvent],
    );
}

#[derive(Default)]
pub struct PlayTracker {
    key: String,
    duration_ms: u64,
    started_ms: Option<u64>,
    coverage: Vec<(u64, u64)>,
    history_due: bool,
    scrobble_due: bool,
    last: Option<(u64, Instant, PlayerState)>,
}

impl PlayTracker {
    /// Feed accepted transport polls to all configured services in one pass.
    pub fn tick(&mut self, track: &Track, status: &PlayerStatus, sinks: &mut [&mut dyn PlaySink]) {
        let at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default();
        let at_ms = duration_to_ms(at);
        let events = self.observe(track, status, Instant::now(), at_ms);
        if !events.is_empty() {
            for sink in sinks {
                sink.on_play_events(track, status, at_ms, &events);
            }
        }
    }

    /// Close even when the next song takes over without a final status poll.
    pub fn finish(&mut self, reason: EndReason) -> Option<PlayEvent> {
        let previous = std::mem::take(self);
        let (position_ms, _, PlayerState::Playing) = previous.last? else {
            return None;
        };
        Some(PlayEvent::End {
            position_ms,
            reason,
        })
    }

    /// Both sinks can consume this same event stream. Each threshold fires once per play.
    pub fn observe(
        &mut self,
        track: &Track,
        status: &PlayerStatus,
        now: Instant,
        unix_ms: u64,
    ) -> Vec<PlayEvent> {
        let mut out = Vec::new();
        let pos = duration_to_ms(status.position);
        let restart = self.last.is_some_and(|(prev, _, state)| {
            pos <= RESTART_AT_MS
                && prev > pos.saturating_add(RESTART_AT_MS)
                && (state == PlayerState::Ended
                    || (self.duration_ms > 0
                        && prev.saturating_add(RESTART_END_SLACK_MS) >= self.duration_ms))
        });
        let same = track_matches_key(track, &self.key);
        if !same || restart {
            out.extend(self.finish(if same && restart {
                EndReason::Natural
            } else {
                EndReason::SkipForward
            }));
            self.key = track_key(track);
            self.duration_ms = track.duration_ms;
        }
        if self.duration_ms == 0 {
            self.duration_ms = duration_to_ms(status.duration);
        }
        let playing = status.state == PlayerState::Playing;
        let mut continuous = false;
        if let Some((prev, at, PlayerState::Playing)) = self.last {
            let elapsed = duration_to_ms(now.saturating_duration_since(at));
            let seek = pos.saturating_add(SEEK_SLOP_MS) < prev
                || pos.saturating_sub(prev) > elapsed.saturating_add(SEEK_SLOP_MS.max(elapsed / 5));
            if !seek && (!self.history_due || !self.scrobble_due) {
                add_coverage(&mut self.coverage, prev, pos);
            }
            continuous = playing && !seek;
            if !continuous {
                let reason = match status.state {
                    PlayerState::Ended => EndReason::Natural,
                    PlayerState::Paused => EndReason::Pause,
                    PlayerState::Playing => EndReason::Seek,
                    PlayerState::Idle => EndReason::Stop,
                    PlayerState::Loading | PlayerState::Error => EndReason::Other,
                };
                out.push(PlayEvent::End {
                    position_ms: if seek { prev } else { pos },
                    reason,
                });
            }
        }
        if playing && !continuous {
            out.push(PlayEvent::Start {
                position_ms: pos,
                new_play: self.started_ms.is_none(),
            });
        }
        if playing && unix_ms > 0 {
            self.started_ms.get_or_insert(unix_ms);
        }
        self.last = Some((pos, now, status.state));
        if (!self.history_due || !self.scrobble_due)
            && let Some(started_ms) = self.started_ms
        {
            let heard = covered_ms(&self.coverage);
            // EchoVault holds Apple events for 30 seconds or half a short track.
            if !self.history_due
                && (heard >= 30_000
                    || (self.duration_ms > 0 && heard >= self.duration_ms.div_ceil(2)))
            {
                self.history_due = true;
                out.push(PlayEvent::HistoryDue);
            }
            if !self.scrobble_due && played_enough(self.duration_ms, heard) {
                self.scrobble_due = true;
                out.push(PlayEvent::ScrobbleDue {
                    started_ms,
                    duration_ms: self.duration_ms,
                });
            }
            if self.history_due && self.scrobble_due {
                self.coverage.clear();
            }
        }
        out
    }
}

const FOUR_MINUTES_MS: u64 = 4 * 60 * 1_000;
const MIN_DURATION_MS: u64 = 30_000;

/// `None` when the track is too short to ever scrobble.
pub fn scrobble_threshold_ms(duration_ms: u64) -> Option<u64> {
    if duration_ms <= MIN_DURATION_MS {
        return None;
    }
    Some(duration_ms.div_ceil(2).min(FOUR_MINUTES_MS))
}

pub fn played_enough(duration_ms: u64, played_ms: u64) -> bool {
    scrobble_threshold_ms(duration_ms).is_some_and(|need| played_ms >= need)
}

fn add_coverage(ranges: &mut Vec<(u64, u64)>, start: u64, end: u64) {
    if end <= start {
        return;
    }
    // Common case during linear playback: extend the trailing range in place without allocating.
    if let Some(last) = ranges.last_mut()
        && start >= last.0
        && start <= last.1
    {
        last.1 = last.1.max(end);
        return;
    }
    ranges.push((start, end));
    ranges.sort_unstable_by_key(|range| range.0);
    let mut write = 0usize;
    for read in 1..ranges.len() {
        let (s, e) = ranges[read];
        if s <= ranges[write].1 {
            ranges[write].1 = ranges[write].1.max(e);
        } else {
            write += 1;
            ranges[write] = (s, e);
        }
    }
    ranges.truncate(write + 1);
}

fn covered_ms(ranges: &[(u64, u64)]) -> u64 {
    ranges
        .iter()
        .map(|(start, end)| end.saturating_sub(*start))
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use PlayerState::{Ended, Paused, Playing};
    use std::time::Duration;

    #[test]
    fn backward_jitter_neither_scrubs_nor_counts_replayed_audio() {
        let mut tracker = PlayTracker::default();
        let start = Instant::now();
        let track = Track {
            id: "1".into(),
            duration_ms: 60_000,
            ..Default::default()
        };
        let mut tick = |wall, pos| {
            tracker.observe(
                &track,
                &PlayerStatus {
                    state: Playing,
                    position: Duration::from_millis(pos),
                    ..Default::default()
                },
                start + Duration::from_millis(wall),
                1000 + wall,
            )
        };
        tick(0, 0);
        assert!(tick(29_000, 29_000).is_empty());
        assert!(tick(29_100, 27_000).is_empty());
        assert!(tick(31_100, 29_000).is_empty());
        assert_eq!(
            tick(32_100, 30_000),
            [
                PlayEvent::HistoryDue,
                PlayEvent::ScrobbleDue {
                    started_ms: 1000,
                    duration_ms: 60_000
                }
            ]
        );
        assert_eq!(
            tick(32_200, 27_999),
            [
                PlayEvent::End {
                    position_ms: 30_000,
                    reason: EndReason::Seek
                },
                PlayEvent::Start {
                    position_ms: 27_999,
                    new_play: false
                }
            ]
        );
    }

    #[test]
    fn one_timeline_drives_both_services_across_skips_pauses_seeks_and_repeat() {
        let mut tracker = PlayTracker::default();
        let start = Instant::now();
        let mut tick = |id: &str, wall, pos, state| {
            tracker.observe(
                &Track {
                    id: id.into(),
                    duration_ms: 100_000,
                    ..Default::default()
                },
                &PlayerStatus {
                    state,
                    position: Duration::from_secs(pos),
                    ..Default::default()
                },
                start + Duration::from_secs(wall),
                1000 + wall * 1000,
            )
        };
        tick("1", 0, 0, Playing);
        assert!(tick("1", 10, 10, Playing).is_empty());
        assert_eq!(
            tick("2", 11, 0, Playing),
            [
                PlayEvent::End {
                    reason: EndReason::SkipForward,
                    position_ms: 10_000
                },
                PlayEvent::Start {
                    position_ms: 0,
                    new_play: true
                },
            ]
        );
        assert_eq!(
            tick("2", 31, 20, Paused),
            [PlayEvent::End {
                reason: EndReason::Pause,
                position_ms: 20_000
            }]
        );
        assert_eq!(
            tick("2", 91, 20, Playing),
            [PlayEvent::Start {
                position_ms: 20_000,
                new_play: false
            }]
        );
        assert_eq!(
            tick("2", 92, 60, Playing),
            [
                PlayEvent::End {
                    reason: EndReason::Seek,
                    position_ms: 20_000
                },
                PlayEvent::Start {
                    position_ms: 60_000,
                    new_play: false
                },
            ]
        );
        assert_eq!(tick("2", 102, 70, Playing), [PlayEvent::HistoryDue]);
        assert_eq!(
            tick("2", 122, 90, Playing),
            [PlayEvent::ScrobbleDue {
                started_ms: 12_000,
                duration_ms: 100_000
            }]
        );
        assert_eq!(
            tick("2", 132, 100, Ended),
            [PlayEvent::End {
                position_ms: 100_000,
                reason: EndReason::Natural
            }]
        );
        tick("2", 133, 0, Playing);
        assert_eq!(
            tick("2", 183, 50, Playing),
            [
                PlayEvent::HistoryDue,
                PlayEvent::ScrobbleDue {
                    started_ms: 134_000,
                    duration_ms: 100_000
                }
            ]
        );
    }
}
