//! A decrypted ALAC or AAC packet stream for one Apple Music track.
//!
//! The fMP4 downloads ahead on its own thread to absorb brief CDN stalls.
//! A dropped connection resumes with a range request from the next byte.

use crate::{
    Error, Result, SampleDecryptor,
    catalog::{self, Song},
    cbcs,
    fmp4::{self, Init},
    hls::{self, AacVariant, AlacVariant, AtmosVariant, CbcsMedia},
    library,
    media::Source,
    meter::{Meter, Window},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    io::{self, Read},
    sync::{
        Arc, Condvar, Mutex, MutexGuard, Weak,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

/// Which rendition of a song to stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Want {
    /// Dolby Atmos (E-AC-3 JOC, typically 768 kbps / 48 kHz).
    Atmos,
    /// Lossless. `hi_res` false caps the variant at 48 kHz.
    Alac { hi_res: bool },
    /// Stereo AAC-LC, 256 kbps on Apple Music.
    Aac,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Codec {
    Atmos,
    Alac,
    Aac,
}

impl Codec {
    /// "atmos" / "alac" / "aac".
    pub fn as_str(self) -> &'static str {
        match self {
            Codec::Atmos => "atmos",
            Codec::Alac => "alac",
            Codec::Aac => "aac",
        }
    }

    /// The fMP4 sample entry format ('frma' original format when encrypted).
    pub fn fourcc(self) -> [u8; 4] {
        match self {
            Codec::Atmos => *b"ec-3",
            Codec::Alac => *b"alac",
            Codec::Aac => *b"mp4a",
        }
    }
}

/// What Apple serves for a song. A plain file’s codec is known once it is probed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Selected {
    Atmos(AtmosVariant),
    Alac(AlacVariant),
    Aac(AacVariant),
    File { url: String },
}

impl Selected {
    pub fn url(&self) -> &str {
        match self {
            Selected::Atmos(v) => &v.url,
            Selected::Alac(v) => &v.url,
            Selected::Aac(v) => &v.url,
            Selected::File { url } => url,
        }
    }

    pub fn codec(&self) -> Option<Codec> {
        match self {
            Selected::Atmos(_) => Some(Codec::Atmos),
            Selected::Alac(_) => Some(Codec::Alac),
            Selected::Aac(_) => Some(Codec::Aac),
            Selected::File { .. } => None,
        }
    }
}

/// What a track will play as, from the master playlist labels alone (no media
/// bytes needed). Mirrors the quality badge fields: ALAC has rate and bits,
/// AAC a bitrate. `None` = the master does not say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TrackFormat {
    pub codec: Codec,
    pub sample_rate: Option<u32>,
    pub bits: Option<u8>,
    pub bitrate_kbps: Option<u32>,
}

/// What to play, before any media bytes are fetched.
#[derive(Debug, Clone)]
pub struct Track {
    pub song: Song,
    pub variant: Selected,
    pub media: Option<CbcsMedia>,
    /// The master's stereo AAC variant when `variant` is lossless: what
    /// [`Track::aac_alternate`] plays when the network cannot carry lossless.
    pub aac: Option<AacVariant>,
}

/// Apple uses both plain epoch seconds and Akamai tokens such as
/// hdnea=st=...~exp=...~hmac=... . Decode the query before splitting the token.
fn url_expiry(raw: &str) -> Option<SystemTime> {
    fn expiry(name: &str, value: &str) -> Option<SystemTime> {
        if name.eq_ignore_ascii_case("exp")
            || name.eq_ignore_ascii_case("expires")
            || name.eq_ignore_ascii_case("expiration")
        {
            UNIX_EPOCH.checked_add(Duration::from_secs(value.parse().ok()?))
        } else {
            None
        }
    }

    const TOKEN_KEYS: &[&str] = &["hdnea", "hdnts", "hdntl", "token", "auth", "x-apple-token"];
    let url = url::Url::parse(raw).ok()?;
    url.query_pairs()
        .filter_map(|(key, value)| {
            if TOKEN_KEYS.iter().any(|k| key.eq_ignore_ascii_case(k)) {
                value
                    .split('~')
                    .filter_map(|field| field.split_once('='))
                    .filter_map(|(k, v)| expiry(k, v))
                    .min()
            } else {
                expiry(&key, &value)
            }
        })
        .min()
}

impl Track {
    /// Earliest known expiry of the master, renditions, media or key URLs.
    pub fn url_expiry(&self) -> Option<SystemTime> {
        [
            self.song.enhanced_hls.as_deref(),
            Some(self.variant.url()),
            self.aac.as_ref().map(|v| v.url.as_str()),
            self.media.as_ref().map(|media| media.file_url.as_str()),
        ]
        .into_iter()
        .flatten()
        .chain(
            self.media
                .iter()
                .flat_map(|media| media.key_uris.iter().map(String::as_str)),
        )
        .filter(|url| url.contains('?'))
        .filter_map(url_expiry)
        .min()
    }

    /// Catalog → master playlist → ALAC or AAC variant → media playlist.
    /// [`Want::Alac`] on a song without lossless is [`Error::Unavailable`]; ask
    /// again with [`Want::Aac`] to fall back.
    pub fn resolve(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        want: Want,
    ) -> Result<Track> {
        Self::resolve_with_device_hls(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            want,
            |_| None,
        )
    }

    /// Like [`Self::resolve`], asking `device_hls` for a device-authenticated master
    /// playlist when catalog `enhancedHls` lacks a hi-res (or any) match.
    pub fn resolve_with_device_hls(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        want: Want,
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<Track> {
        if library::is_library_id(id) {
            return library::resolve(agent, developer_token, media_user_token, id);
        }
        Self::resolve_catalog(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            &[want],
            device_hls,
        )
        .map(|(track, _, _)| track)
    }

    /// Like [`Self::resolve_with_device_hls`], falling back to [`Want::Aac`] in one pass
    /// without re-fetching the catalog or master playlist. Returns `(track, actual_want)`.
    pub fn resolve_with_fallback(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        want: Want,
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<(Track, Want)> {
        let wants = [want, Want::Aac];
        let wants = if want == Want::Aac {
            &wants[..1]
        } else {
            &wants[..]
        };
        Self::resolve_with_fallbacks(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            wants,
            device_hls,
        )
    }

    /// Like [`Self::resolve_with_device_hls`], trying `wants` in preference order in one pass
    /// without re-fetching the catalog or master playlist. Returns `(track, actual_want)`.
    pub fn resolve_with_fallbacks(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        wants: &[Want],
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<(Track, Want)> {
        if library::is_library_id(id) {
            return Ok((
                library::resolve(agent, developer_token, media_user_token, id)?,
                wants.first().copied().unwrap_or(Want::Aac),
            ));
        }
        Self::resolve_catalog(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            wants,
            device_hls,
        )
        .map(|(track, _, actual)| (track, actual))
    }

    pub fn resolve_with_playlists(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        want: Want,
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<(Track, hls::Master)> {
        Self::resolve_catalog(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            &[want],
            device_hls,
        )
        .map(|(track, master, _)| (track, master))
    }

    /// Like [`Self::resolve_with_playlists`], falling back to [`Want::Aac`] in one pass.
    pub fn resolve_with_playlists_fallback(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        want: Want,
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<(Track, hls::Master, Want)> {
        let wants = [want, Want::Aac];
        let wants = if want == Want::Aac {
            &wants[..1]
        } else {
            &wants[..]
        };
        Self::resolve_with_playlists_fallbacks(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            wants,
            device_hls,
        )
    }

    /// Like [`Self::resolve_with_playlists`], trying `wants` in preference order in one pass.
    pub fn resolve_with_playlists_fallbacks(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        wants: &[Want],
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<(Track, hls::Master, Want)> {
        Self::resolve_catalog(
            agent,
            developer_token,
            media_user_token,
            storefront,
            id,
            wants,
            device_hls,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn resolve_catalog(
        agent: &ureq::Agent,
        developer_token: &str,
        media_user_token: &str,
        storefront: &str,
        id: &str,
        wants: &[Want],
        device_hls: impl FnOnce(&str) -> Option<String>,
    ) -> Result<(Track, hls::Master, Want)> {
        let Some(&first_want) = wants.first() else {
            return Err(Error::Unavailable("no rendition requested".into()));
        };
        let song = catalog::song(agent, developer_token, media_user_token, storefront, id)?;
        let eligible: Vec<Want> = wants
            .iter()
            .copied()
            .filter(|w| match w {
                Want::Atmos => song.atmos(),
                Want::Alac { .. } => song.lossless(),
                Want::Aac => true,
            })
            .collect();
        if eligible.is_empty() {
            return Err(Error::Unavailable(match first_want {
                Want::Atmos => "this song has no Dolby Atmos version".into(),
                Want::Alac { .. } => "this song has no lossless version".into(),
                Want::Aac => "this song has no stereo AAC version".into(),
            }));
        }
        let pick_best = |master: &hls::Master| {
            eligible
                .iter()
                .enumerate()
                .find_map(|(rank, &w)| select_variant(master, w).map(|var| (rank, w, var)))
        };
        let (mut aac, mut chosen, mut master) = (None, None, None);
        if let Some(master_url) = song.enhanced_hls.as_deref() {
            let m = hls::fetch_master(agent, master_url)?;
            aac = m.select_aac();
            chosen = pick_best(&m);
            master = Some(m);
        }
        let needs_device = match chosen.as_ref() {
            None => true,
            Some((rank, _, _)) if *rank > 0 => true,
            Some((_, Want::Alac { hi_res: true }, Selected::Alac(v))) => {
                song.hi_res() && v.rate <= 48_000
            }
            _ => false,
        };
        if needs_device && let Some(dev_url) = device_hls(&song.id) {
            match hls::fetch_master(agent, &dev_url) {
                Ok(dev_master) => {
                    aac = aac.or_else(|| dev_master.select_aac());
                    if let Some((dev_rank, dev_want, dev_var)) = pick_best(&dev_master) {
                        let upgrade = match chosen.as_ref() {
                            None => true,
                            Some((cur_rank, _, _)) if dev_rank < *cur_rank => true,
                            Some((cur_rank, _, cur_var)) if dev_rank == *cur_rank => {
                                is_better_variant(&dev_var, Some(cur_var))
                            }
                            _ => false,
                        };
                        if upgrade {
                            log::info!(
                                "upgraded {} via device HLS master ({:?} → {:?})",
                                song.id,
                                chosen.as_ref().and_then(|(_, _, v)| v.codec()),
                                dev_var.codec()
                            );
                            chosen = Some((dev_rank, dev_want, dev_var));
                            master = Some(dev_master);
                        } else if master.is_none() {
                            master = Some(dev_master);
                        }
                    } else if master.is_none() {
                        master = Some(dev_master);
                    }
                }
                Err(e) => log::warn!(
                    "device HLS master for {} failed ({e}); keeping catalog",
                    song.id
                ),
            }
        }
        let ((_, effective_want, variant), master) = chosen.zip(master).ok_or_else(|| {
            Error::Unavailable(match eligible[0] {
                Want::Atmos => "no Dolby Atmos variant in the master playlist".into(),
                Want::Alac { .. } => "no ALAC variant in the master playlist".into(),
                Want::Aac => "no stereo AAC variant in the master playlist".into(),
            })
        })?;
        let media = hls::fetch_media(agent, variant.url())?;
        let aac = aac.filter(|_| matches!(variant.codec(), Some(Codec::Alac | Codec::Atmos)));
        Ok((
            Track {
                song,
                variant,
                media: Some(media),
                aac,
            },
            master,
            effective_want,
        ))
    }

    /// The same song as stereo AAC, from the master this lossless track came from:
    /// one media playlist request. [`Error::Unavailable`] without an AAC variant.
    pub fn aac_alternate(&self, agent: &ureq::Agent) -> Result<Track> {
        let variant = self.aac.clone().ok_or_else(|| {
            Error::Unavailable("no stereo AAC variant in the master playlist".into())
        })?;
        let media = hls::fetch_media(agent, &variant.url)?;
        Ok(Track {
            song: self.song.clone(),
            variant: Selected::Aac(variant),
            media: Some(media),
            aac: None,
        })
    }

    /// Whether this is a library song Apple serves as a plain file (see [`library`]).
    pub fn is_library_file(&self) -> bool {
        matches!(self.variant, Selected::File { .. })
    }

    /// Whether this track plays from a pinned download on disk.
    pub fn is_downloaded(&self) -> bool {
        self.media
            .as_ref()
            .is_some_and(|media| media.file_url.starts_with("file:"))
    }

    /// Whether the opening of the file (from byte 0) plays without the network: a pinned
    /// download, or bytes in the media cache.
    pub fn is_opening_cached(&self) -> bool {
        match (&self.variant, &self.media) {
            (Selected::File { url }, _) => Source::new(url.clone(), 1, true),
            (_, Some(media)) => Source::media(media),
            _ => return false,
        }
        .is_ok_and(|source| source.is_stored_at(0))
    }

    /// Average media bitrate in bits per second, from the file's byte ranges and
    /// declared duration. None when the playlist does not say.
    pub fn bits_per_sec(&self) -> Option<f64> {
        let media = self.media.as_ref()?;
        let secs = media.durations.iter().filter(|d| **d > 0.0).sum::<f64>();
        let first = media.ranges.first()?.0;
        let &(last, len) = media.ranges.last()?;
        let bytes = (last + len).checked_sub(first)?;
        (secs > 0.0 && bytes > 0).then(|| bytes as f64 * 8.0 / secs)
    }

    /// Opens the track's FairPlay key in the background (see [`SampleDecryptor::warm_key`]),
    /// so its first encrypted segment decrypts without waiting on the key server.
    pub fn warm_key<D: SampleDecryptor>(&self, decryptor: &D) {
        if let Some(media) = &self.media {
            warm_track_key(decryptor, media, &self.song.id);
        }
    }

    pub fn codec(&self) -> Option<Codec> {
        self.variant.codec()
    }

    /// Codec and labelled format of the chosen variant.
    pub fn format(&self) -> Option<TrackFormat> {
        let nonzero = |v: u32| (v != 0).then_some(v);
        Some(match &self.variant {
            Selected::Atmos(v) => TrackFormat {
                codec: Codec::Atmos,
                sample_rate: Some(48_000),
                bits: None,
                bitrate_kbps: nonzero(v.bitrate_kbps),
            },
            Selected::Alac(v) => TrackFormat {
                codec: Codec::Alac,
                sample_rate: nonzero(v.rate),
                bits: (v.bits != 0).then_some(v.bits),
                bitrate_kbps: None,
            },
            Selected::Aac(v) => TrackFormat {
                codec: Codec::Aac,
                sample_rate: None,
                bits: None,
                bitrate_kbps: nonzero(v.bitrate_kbps),
            },
            Selected::File { .. } => return None,
        })
    }

    /// The file's own length wins over the catalog's: it is where the stream ends.
    pub fn duration_ms(&self) -> u64 {
        match self.media.as_ref().map_or(0, CbcsMedia::duration_ms) {
            0 => self.song.duration_ms,
            ms => ms,
        }
    }

    /// Whether the requested position is at or past the advertised end.
    pub fn is_at_end(&self, secs: f64) -> bool {
        let duration = self.duration_ms();
        duration != 0 && secs >= duration as f64 / 1000.0
    }
}

const STALL: Duration = Duration::from_secs(30);
const ATTEMPTS: u32 = 3;
const CHUNK: usize = 64 << 10;
const MAX_SPARE_CHUNKS: usize = 4;
/// Compressed bytes kept ahead of the decoder. Bounds memory while paused, yet
/// covers ~50 s of 192 kHz ALAC (~600 KB/s) so connection stalls of several
/// seconds never reach the 4 s PCM ring buffer.
const MAX_READ_AHEAD: usize = 32 << 20;

/// Keep about a minute of compressed audio ahead. A fixed 32 MiB budget
/// otherwise buffers over 17 minutes at 256 kbps. Round up to the next
/// allocation size and preserve the old ceiling for Hi-Res or unknown rates.
fn playback_read_ahead(bits_per_sec: Option<f64>) -> usize {
    let Some(rate) = bits_per_sec else {
        return MAX_READ_AHEAD;
    };
    ((rate * 60.0 / 8.0) as usize)
        .clamp(2 << 20, MAX_READ_AHEAD)
        .next_power_of_two()
}

#[derive(Default)]
struct Shared {
    /// Queued `(buffer, valid_len)` chunks; pointer-moved without copying under the lock.
    chunks: VecDeque<(Vec<u8>, usize)>,
    buffered: usize,
    /// Recycled `CHUNK`-sized buffers to avoid steady-state allocations without hoarding RAM.
    spare: Vec<Vec<u8>>,
    received: u64,
    /// Keep HTTP failures typed across the reader boundary.
    end: Option<Result<()>>,
    progress: Option<Instant>,
    cancelled: bool,
    /// Maximum unread bytes for the selected rendition or prefetched opening.
    read_ahead: usize,
}

type SharedState = (Mutex<Shared>, Condvar, AtomicBool);

/// A body downloaded ahead on a worker thread. Dropping it stops the worker
/// at its next chunk.
pub struct Download {
    shared: Arc<SharedState>,
    local: Vec<u8>,
    local_pos: usize,
    local_len: usize,
}

/// A [`Canceller`] for a download that may already be gone.
#[derive(Clone)]
pub struct WeakCanceller(Weak<SharedState>);

impl WeakCanceller {
    pub fn cancel(&self) {
        if let Some(shared) = self.0.upgrade() {
            Canceller(shared).cancel();
        }
    }

    /// The download was dropped: nothing is left to cancel.
    pub fn is_gone(&self) -> bool {
        self.0.strong_count() == 0
    }
}

/// Cancels a [`Download`] from any thread: a read waiting on it, or any later one,
/// fails at once instead of waiting up to [`STALL`] for bytes. The worker stops at
/// its next chunk.
#[derive(Clone)]
pub struct Canceller(Arc<SharedState>);

impl Canceller {
    pub fn cancel(&self) {
        let (lock, ready, cancelled) = &*self.0;
        cancelled.store(true, Ordering::Release);
        guard(lock).cancelled = true;
        ready.notify_all();
    }

    /// A canceller that does not keep the download (and its buffer) alive.
    pub fn downgrade(&self) -> WeakCanceller {
        WeakCanceller(Arc::downgrade(&self.0))
    }

    /// Downloaded bytes the reader has not taken yet.
    pub fn buffered(&self) -> usize {
        guard(&self.0.0).buffered
    }

    /// Whether the whole body arrived.
    pub fn is_complete(&self) -> bool {
        matches!(guard(&self.0.0).end, Some(Ok(())))
    }
}

fn guard(m: &Mutex<Shared>) -> MutexGuard<'_, Shared> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Download {
    /// Fetch `url` from byte `start` to the end of the file.
    pub fn start(agent: ureq::Agent, url: String, start: u64) -> Result<Download> {
        Self::start_capped(agent, url, start, MAX_READ_AHEAD)
    }

    /// Like [`start`](Self::start), but keeps at most `read_ahead` bytes unread until
    /// [`uncap`](Self::uncap): the opening of a track that plays next.
    pub fn start_capped(
        agent: ureq::Agent,
        url: String,
        start: u64,
        read_ahead: usize,
    ) -> Result<Download> {
        Self::start_source(agent, Source::new(url, 0, false)?, start, read_ahead)
    }

    /// Like [`start_capped`](Self::start_capped) for a track's media file: served from
    /// a pinned download or the media cache when they hold it.
    pub fn start_media(
        agent: ureq::Agent,
        media: &CbcsMedia,
        start: u64,
        read_ahead: usize,
    ) -> Result<Download> {
        Self::start_source(agent, Source::media(media)?, start, read_ahead)
    }

    pub(crate) fn start_source(
        agent: ureq::Agent,
        source: Source,
        start: u64,
        read_ahead: usize,
    ) -> Result<Download> {
        let shared = Arc::new((
            Mutex::new(Shared {
                read_ahead: read_ahead.clamp(CHUNK, MAX_READ_AHEAD),
                ..Shared::default()
            }),
            Condvar::new(),
            AtomicBool::new(false),
        ));
        let worker_shared = shared.clone();
        thread::Builder::new()
            .name("echovault-dl".into())
            .spawn(move || {
                let result = fetch(&agent, &source, start, &worker_shared);
                let (lock, ready, _) = &*worker_shared;
                guard(lock).end = Some(result);
                ready.notify_all();
            })?;
        Ok(Download {
            shared,
            local: Vec::new(),
            local_pos: 0,
            local_len: 0,
        })
    }

    /// Bytes downloaded so far, including those already read.
    pub fn received(&self) -> u64 {
        guard(&self.shared.0).received
    }

    pub fn canceller(&self) -> Canceller {
        Canceller(self.shared.clone())
    }

    /// Lets the download run [`MAX_READ_AHEAD`] ahead again.
    pub fn uncap(&self) {
        self.set_read_ahead(MAX_READ_AHEAD);
    }

    fn set_read_ahead(&self, bytes: usize) {
        let (lock, ready, _) = &*self.shared;
        guard(lock).read_ahead = bytes;
        ready.notify_all();
    }
}

fn fetch(agent: &ureq::Agent, source: &Source, start: u64, shared: &SharedState) -> Result<()> {
    let (lock, ready, _) = shared;
    let mut offset = start;
    let mut failures = 0;
    let mut window = Window::default();
    loop {
        if guard(lock).cancelled {
            return Ok(());
        }
        match fetch_from(agent, source, &mut offset, shared, &mut window) {
            Ok(true) => return Ok(()),
            Ok(false) => failures = 0,
            // Retrying the same rejected URL only delays a fresh resolution.
            Err(e) if e.is_url_rejected() => return Err(e),
            Err(e) => {
                failures += 1;
                if failures >= ATTEMPTS {
                    return Err(e);
                }
                log::warn!("download interrupted at byte {offset} ({e}), resuming");
                let _ = ready.wait_timeout_while(
                    guard(lock),
                    Duration::from_secs(1 << (failures - 1)),
                    |s| !s.cancelled,
                );
            }
        }
    }
}

fn recycle(spare: &mut Vec<Vec<u8>>, buf: Vec<u8>) {
    if spare.len() < MAX_SPARE_CHUNKS && buf.len() == CHUNK {
        spare.push(buf);
    }
}

fn fetch_from(
    agent: &ureq::Agent,
    source: &Source,
    offset: &mut u64,
    (lock, ready, _): &SharedState,
    window: &mut Window,
) -> Result<bool> {
    let mut body = source.open(agent, *offset, None)?;
    loop {
        let (remaining, mut chunk) = {
            let mut s = ready
                .wait_while(guard(lock), |s| !s.cancelled && s.buffered >= s.read_ahead)
                .unwrap_or_else(|e| e.into_inner());
            if s.cancelled {
                return Ok(true);
            }
            let remaining = (s.read_ahead - s.buffered).min(CHUNK);
            let chunk = s.spare.pop().unwrap_or_else(|| vec![0u8; CHUNK]);
            (remaining, chunk)
        };
        let began = Instant::now();
        let read = body.read(&mut chunk[..remaining]);
        // Bytes from the cache or a download say nothing about the network.
        if body.is_network() {
            let got = read.as_ref().map_or(0, |&n| n as u64);
            if let Some(limit) = net_limit_bps()
                && let Some(wait) =
                    Duration::from_secs_f64(got as f64 * 8.0 / limit).checked_sub(began.elapsed())
            {
                thread::sleep(wait);
            }
            window.add(Meter::global(), got, began.elapsed());
        }
        let n = match read {
            Ok(0) => {
                recycle(&mut guard(lock).spare, chunk);
                return Ok(body.is_last());
            }
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {
                recycle(&mut guard(lock).spare, chunk);
                continue;
            }
            Err(e) => return Err(e.into()),
        };
        *offset += n as u64;
        let mut s = guard(lock);
        let was_empty = s.buffered == 0;
        s.chunks.push_back((chunk, n));
        s.buffered += n;
        s.received += n as u64;
        s.progress = Some(Instant::now());
        drop(s);
        if was_empty {
            ready.notify_all();
        }
    }
}

/// A development knob for trying adaptive quality on a fast connection:
/// `ECHOVAULT_APPLE_NET_LIMIT=<file>` caps every media download at the kbps written in the file,
/// read again each second (empty, 0 or missing: no cap).
fn net_limit_bps() -> Option<f64> {
    static PATH: std::sync::OnceLock<Option<std::path::PathBuf>> = std::sync::OnceLock::new();
    static LIMIT: Mutex<Option<(Instant, Option<f64>)>> = Mutex::new(None);
    let path = PATH
        .get_or_init(|| std::env::var_os("ECHOVAULT_APPLE_NET_LIMIT").map(Into::into))
        .as_ref()?;
    let mut cached = LIMIT.lock().unwrap_or_else(|e| e.into_inner());
    match *cached {
        Some((at, limit)) if at.elapsed() < Duration::from_secs(1) => limit,
        _ => {
            let limit = std::fs::read_to_string(path)
                .ok()
                .and_then(|s| s.trim().parse::<f64>().ok())
                .filter(|kbps| *kbps > 0.0)
                .map(|kbps| kbps * 1000.0);
            *cached = Some((Instant::now(), limit));
            limit
        }
    }
}

impl Read for Download {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if out.is_empty() {
            return Ok(0);
        }
        let (lock, ready, cancelled) = &*self.shared;
        let aborted = || {
            io::Error::new(
                io::ErrorKind::ConnectionAborted,
                "the download was cancelled",
            )
        };
        if cancelled.load(Ordering::Acquire) {
            return Err(aborted());
        }
        // Serve small reads (MP4 headers, 8 KiB reads) from the local chunk lock-free.
        if self.local_pos < self.local_len {
            let n = (self.local_len - self.local_pos).min(out.len());
            out[..n].copy_from_slice(&self.local[self.local_pos..self.local_pos + n]);
            self.local_pos += n;
            return Ok(n);
        }
        let mut s = guard(lock);
        if !self.local.is_empty() {
            recycle(&mut s.spare, std::mem::take(&mut self.local));
            self.local_pos = 0;
            self.local_len = 0;
        }
        let waiting = Instant::now();
        loop {
            if s.cancelled {
                return Err(aborted());
            }
            if let Some((buf, len)) = s.chunks.pop_front() {
                let was_full = s.buffered >= s.read_ahead;
                s.buffered -= len;
                drop(s);
                if was_full {
                    ready.notify_all();
                }
                let n = len.min(out.len());
                out[..n].copy_from_slice(&buf[..n]);
                self.local = buf;
                self.local_pos = n;
                self.local_len = len;
                return Ok(n);
            }
            match &s.end {
                Some(Ok(())) => return Ok(0),
                Some(Err(Error::Status(status))) => {
                    return Err(io::Error::other(Error::Status(*status)));
                }
                Some(Err(e)) => return Err(io::Error::other(e.to_string())),
                None => {}
            }
            let since = s.progress.unwrap_or(waiting).max(waiting);
            if since.elapsed() >= STALL {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "the download stalled",
                ));
            }
            s = ready
                .wait_timeout(s, Duration::from_millis(500))
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
    }
}

impl Drop for Download {
    fn drop(&mut self) {
        self.canceller().cancel();
    }
}

struct PendingBatch {
    index: usize,
    end: usize,
    data_base: usize,
}

/// Decrypted ALAC or AAC packets of one track, in order.
pub struct AudioStream<D: SampleDecryptor> {
    reader: fmp4::Reader<Download>,
    canceller: Canceller,
    codec: Codec,
    media: CbcsMedia,
    adam_id: String,
    decryptor: D,
    armed: Option<String>,
    defer_warmup: bool,
    segment: usize,
    pending: Option<PendingBatch>,
    batch_data: Vec<u8>,
    decrypt_buf: Vec<u8>,
    cut: Cut,
}

/// Which samples of the downloaded fragments become packets.
#[derive(Debug)]
struct Cut {
    /// Start position in timescale units from the first downloaded fragment.
    skip: u64,
    base: Option<u64>,
    started: bool,
    /// AAC seek: feed the last dropped sample before the first kept one and
    /// discard its output, so the decoder's overlap-add starts primed (an MDCT
    /// roll of 1 packet).
    preroll: bool,
    dropped: Option<(Vec<u8>, u32)>,
    /// PCM frames the decoder must drop from the start of its output.
    discard_frames: u64,
    sample_rate: u32,
    timescale: u32,
}

impl Cut {
    fn first_packet(&mut self, decode_time: u64, samples: &[fmp4::Sample]) -> Option<usize> {
        if self.started {
            return Some(0);
        }
        // tfdt may be absolute or, without one, count from the first fragment read.
        let base = *self.base.get_or_insert(decode_time);
        let mut time = decode_time;
        for (index, sample) in samples.iter().enumerate() {
            let at = time.saturating_sub(base);
            time = time.saturating_add(u64::from(sample.duration));
            if at < self.skip && time.saturating_sub(base) <= self.skip {
                continue;
            }

            self.started = true;
            let mut discard = self.skip.saturating_sub(at);
            let mut first = index;
            if self.preroll && index > 0 {
                first -= 1;
                discard = discard.saturating_add(u64::from(samples[first].duration));
                self.dropped = None;
            } else if let Some((_, duration)) = &self.dropped {
                discard = discard.saturating_add(u64::from(*duration));
            }
            self.discard_frames = self.frames(discard);
            return Some(first);
        }
        None
    }

    /// Timescale units → PCM frames.
    fn frames(&self, units: u64) -> u64 {
        units.saturating_mul(u64::from(self.sample_rate)) / u64::from(self.timescale.max(1))
    }
}

/// The phase-2 name, kept for callers that only stream ALAC.
pub type AlacStream<D> = AudioStream<D>;

impl<D: SampleDecryptor> AudioStream<D> {
    /// Start at `start_secs`. A seek downloads the init section and then the
    /// file from the segment that holds that time; packets before it are dropped.
    pub fn open(
        agent: &ureq::Agent,
        track: &Track,
        decryptor: D,
        start_secs: f64,
    ) -> Result<AudioStream<D>> {
        Self::open_with(agent, track, decryptor, start_secs, None)
    }

    /// Like [`open`](Self::open). `head`, a download of this track's file from byte 0
    /// started ahead of time, is used when the stream starts at the top.
    pub fn open_with(
        agent: &ureq::Agent,
        track: &Track,
        decryptor: D,
        start_secs: f64,
        head: Option<Download>,
    ) -> Result<AudioStream<D>> {
        let Some((media, codec)) = track.media.clone().zip(track.codec()) else {
            return Err(Error::Unavailable("expected an Apple Music stream".into()));
        };
        let adam_id = track.song.id.clone();
        let read_ahead = playback_read_ahead(track.bits_per_sec());
        let (mut segment, mut segment_start) = media.segment_for(start_secs);
        // Opening a license and decrypting a packet use the same native lock.
        // Give the decoder a head start on the shared key before the track
        // license can hold that lock. Short openings and seeks warm immediately.
        let defer_warmup = start_secs == 0.0
            && media.durations.first().is_some_and(|&d| d >= 6.0)
            && media
                .key_for(0)
                .is_some_and(|k| k.eq_ignore_ascii_case(hls::PREFETCH_KEY));
        let canceller;
        let reader = if segment == 0 {
            let download = match head {
                Some(head) => {
                    head.set_read_ahead(read_ahead);
                    head
                }
                None => {
                    Download::start_source(agent.clone(), Source::media(&media)?, 0, read_ahead)?
                }
            };
            canceller = download.canceller();
            if !defer_warmup {
                warm_track_key(&decryptor, &media, &adam_id);
            }
            fmp4::Reader::new_reader(download)?
        } else {
            let source = Source::media(&media)?;
            let (init_at, init_len) = media
                .init_range
                .ok_or_else(|| Error::Playlist("no init byte range to seek with".into()))?;
            warm_track_key(&decryptor, &media, &adam_id);
            // Unless an AAC seek lands within one access unit (<= 1024 / 8000 s) of the
            // segment start, or the stream is Atmos (1536-frame MDCT preroll), the target
            // segment cannot change after init arrives: overlap segment download with init
            // fetch to save one RTT.
            let can_overlap = match codec {
                Codec::Alac => true,
                Codec::Aac => start_secs - segment_start >= 1024.0 / 8000.0,
                Codec::Atmos => false,
            };
            let overlapped = can_overlap
                .then(|| {
                    let at = media.ranges[segment].0;
                    Download::start_source(agent.clone(), source.clone(), at, read_ahead)
                        .map(|dl| (at, dl))
                })
                .transpose()?;
            let init = fetch_init(agent, &source, init_at, init_len)?;
            let (at, download) = match overlapped {
                Some(pair) => pair,
                None => {
                    // The overlap for the first MDCT access unit of a segment lives
                    // in the preceding segment (1024 frames for AAC, 1536 for E-AC-3).
                    // Fetch it for seeks near the boundary.
                    let preroll_frames = match codec {
                        Codec::Aac => Some(1024.0),
                        Codec::Atmos => Some(1536.0),
                        Codec::Alac => None,
                    };
                    if let Some(frames) = preroll_frames
                        && start_secs - segment_start < frames / f64::from(init.sample_rate)
                    {
                        segment -= 1;
                        segment_start -= media.durations[segment];
                    }
                    let at = media.ranges[segment].0;
                    (
                        at,
                        Download::start_source(agent.clone(), source, at, read_ahead)?,
                    )
                }
            };
            canceller = download.canceller();
            fmp4::Reader::resume(download, init, at)
        };
        let init = reader.init();
        if init.codec != codec.fourcc() {
            return Err(Error::Unavailable(format!(
                "the media is not {}",
                codec.as_str().to_ascii_uppercase()
            )));
        }
        let skip = ((start_secs - segment_start).max(0.0) * f64::from(init.timescale)) as u64;
        let uses_mdct = matches!(codec, Codec::Aac | Codec::Atmos);
        let priming = if uses_mdct && segment == 0 {
            init.priming
        } else {
            0
        };
        let mut cut = Cut {
            skip: skip.saturating_add(priming),
            base: None,
            started: false,
            preroll: uses_mdct,
            dropped: None,
            discard_frames: 0,
            sample_rate: init.sample_rate,
            timescale: init.timescale,
        };
        if start_secs == 0.0 {
            cut.discard_frames = cut.frames(priming);
        }
        Ok(AudioStream {
            reader,
            canceller,
            codec,
            media,
            adam_id,
            decryptor,
            armed: None,
            defer_warmup,
            segment,
            pending: None,
            batch_data: Vec::new(),
            decrypt_buf: Vec::new(),
            cut,
        })
    }

    pub fn init(&self) -> &Init {
        self.reader.init()
    }

    /// Stops the download from another thread, e.g. while the decoder waits on a
    /// stalled connection; [`next_packet`](Self::next_packet) then fails at once.
    pub fn canceller(&self) -> Canceller {
        self.canceller.clone()
    }

    pub fn codec(&self) -> Codec {
        self.codec
    }

    /// PCM frames to drop from the start of the decoded output: the AAC
    /// encoder delay when starting at 0, or the pre-roll packet after an AAC
    /// seek. Final once [`next_packet`](Self::next_packet) returned a packet.
    pub fn discard_frames(&self) -> u64 {
        self.cut.discard_frames
    }

    /// The next ALAC frame or AAC access unit, or None at the end of the track.
    pub fn next_packet(&mut self) -> Result<Option<Vec<u8>>> {
        loop {
            if let Some(batch) = &mut self.pending {
                if let Some((packet, _)) = self.cut.dropped.take() {
                    return Ok(Some(packet));
                }
                if batch.index < batch.end {
                    let idx = batch.index;
                    let data_base = batch.data_base;
                    batch.index += 1;
                    let last = batch.index == batch.end;
                    if last {
                        self.pending = None;
                    }
                    return Ok(Some(self.decrypt_sample_at(idx, data_base, last)?));
                }
                self.pending = None;
            }
            let Some(info) = self.reader.next_batch(&mut self.batch_data)? else {
                return Ok(None);
            };
            if info.first_in_fragment {
                if self.reader.init().tenc.is_some() {
                    self.select_key(info.sample_description_index)?;
                }
                self.segment += 1;
            }
            // Three seconds fit inside the four-second PCM ring. On a fast
            // connection this is decoded long before the listener reaches it.
            if self.defer_warmup
                && self.cut.base.is_some_and(|base| {
                    info.decode_time.saturating_sub(base)
                        >= 3 * u64::from(self.reader.init().timescale)
                })
            {
                self.defer_warmup = false;
                warm_track_key(&self.decryptor, &self.media, &self.adam_id);
            }
            let samples = &self.reader.current_samples()[info.samples.clone()];
            if let Some(offset) = self.cut.first_packet(info.decode_time, samples) {
                self.pending = Some(PendingBatch {
                    index: info.samples.start + offset,
                    end: info.samples.end,
                    data_base: info.data_base,
                });
            } else if self.cut.preroll && !info.samples.is_empty() {
                // Preserve only one pre-roll packet if the seek passes this whole batch,
                // decrypting it now while this fragment's key is armed.
                let last_idx = info.samples.end - 1;
                let duration = self.reader.current_samples()[last_idx].duration;
                let packet = self.decrypt_sample_at(last_idx, info.data_base, true)?;
                self.cut.dropped = Some((packet, duration));
            }
        }
    }

    fn select_key(&mut self, description: u32) -> Result<()> {
        let key = self
            .media
            .key_for_description(description)
            .or_else(|| self.media.key_for(self.segment))
            .ok_or_else(|| Error::Playlist("no FairPlay key for this segment".into()))?
            .to_owned();
        if self.armed.as_deref() != Some(&key) {
            self.open_key(&key)?;
        }
        Ok(())
    }

    /// Copy one sample out of `batch_data` and decrypt it in place. Because
    /// `batch_data` stays untouched ciphertext, a `StaleKey` retry needs no
    /// full-fragment backup clone and skipped seek samples are never decrypted.
    fn decrypt_sample_at(
        &mut self,
        sample_idx: usize,
        data_base: usize,
        last_in_batch: bool,
    ) -> Result<Vec<u8>> {
        let range = {
            let s = &self.reader.current_samples()[sample_idx];
            s.range.start - data_base..s.range.end - data_base
        };
        if range.end > self.batch_data.len() || range.start > range.end {
            return Err(Error::Decrypt(format!(
                "sample {sample_idx} ({}..{}) outside batch data ({} bytes)",
                range.start,
                range.end,
                self.batch_data.len()
            )));
        }
        if self.reader.init().tenc.is_none() {
            // Move the buffer directly when a single clear sample owns the whole batch.
            if last_in_batch && range.start == 0 && range.end == self.batch_data.len() {
                return Ok(std::mem::take(&mut self.batch_data));
            }
            return Ok(self.batch_data[range].to_vec());
        }
        let mut packet = self.batch_data[range.clone()].to_vec();
        for attempt in 0..2 {
            let sample = &self.reader.current_samples()[sample_idx];
            let tenc = self.reader.init().tenc.as_ref().unwrap();
            match cbcs::decrypt_sample_buf(
                &mut self.decryptor,
                tenc,
                &mut packet,
                &sample.subsamples,
                &mut self.decrypt_buf,
            ) {
                Ok(()) => return Ok(packet),
                Err(Error::StaleKey) if attempt == 0 => {
                    log::info!("FairPlay key refreshed during playback");
                    let key = self.armed.take().ok_or(Error::StaleKey)?;
                    self.open_key(&key)?;
                    packet.copy_from_slice(&self.batch_data[range.clone()]);
                }
                Err(e) => return Err(e),
            }
        }
        unreachable!()
    }

    fn open_key(&mut self, key: &str) -> Result<()> {
        self.armed = None;
        self.decryptor
            .open_key(hls::key_adam_id(&self.adam_id, key), key)
            .map_err(|e| {
                if self.media.file_url.starts_with("file:") {
                    Error::DownloadKey
                } else {
                    e
                }
            })?;
        self.armed = Some(key.to_owned());
        Ok(())
    }
}

/// Hint the decryptor to warm the track key in the background while segment 0
/// downloads and plays (Go's `go fairplay.WarmCBCSKey`). Never blocks stream open.
fn warm_track_key<D: SampleDecryptor>(decryptor: &D, media: &CbcsMedia, adam_id: &str) {
    let Some(key) = media
        .keys()
        .into_iter()
        .find(|k| !k.eq_ignore_ascii_case(hls::PREFETCH_KEY))
    else {
        return;
    };
    decryptor.warm_key(hls::key_adam_id(adam_id, key), key);
}

fn select_variant(master: &hls::Master, want: Want) -> Option<Selected> {
    match want {
        Want::Atmos => master.select_atmos().map(Selected::Atmos),
        Want::Alac { hi_res } => master.select_alac(hi_res).map(Selected::Alac),
        Want::Aac => master.select_aac().map(Selected::Aac),
    }
}

fn is_better_variant(candidate: &Selected, current: Option<&Selected>) -> bool {
    match (candidate, current) {
        (_, None) => true,
        (Selected::Atmos(c), Some(Selected::Atmos(cur))) => c.bitrate_kbps > cur.bitrate_kbps,
        (Selected::Alac(c), Some(Selected::Alac(cur))) => (c.rate, c.bits) > (cur.rate, cur.bits),
        (Selected::Aac(c), Some(Selected::Aac(cur))) => c.bitrate_kbps > cur.bitrate_kbps,
        _ => false,
    }
}

fn fetch_init(agent: &ureq::Agent, source: &Source, at: u64, len: u64) -> Result<Init> {
    let end = at
        .checked_add(len)
        .filter(|_| (1..=4 << 20).contains(&len))
        .ok_or_else(|| Error::Playlist("init section size is out of range".into()))?;
    crate::retry("init section request", || {
        let mut bytes = Vec::with_capacity(len as usize);
        while bytes.len() < len as usize {
            let offset = at + bytes.len() as u64;
            let count = source
                .open(agent, offset, Some(end))?
                .read_to_end(&mut bytes)?;
            if count == 0 {
                return Err(io::Error::from(io::ErrorKind::UnexpectedEof).into());
            }
        }
        Ok(fmp4::Reader::new_reader(bytes.as_slice())?.into_init())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use fmp4::{Fragment, Sample};
    use std::{io::Write, net::TcpListener};

    fn local_server(
        serve: impl FnOnce(TcpListener) + Send + 'static,
    ) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/media", listener.local_addr().unwrap());
        (url, thread::spawn(move || serve(listener)))
    }

    fn read_request(socket: &mut std::net::TcpStream) -> String {
        let mut request = Vec::new();
        let mut byte = [0; 1];
        while !request.ends_with(b"\r\n\r\n") {
            socket.read_exact(&mut byte).unwrap();
            request.push(byte[0]);
        }
        String::from_utf8(request).unwrap().to_ascii_lowercase()
    }

    #[test]
    fn signed_urls_use_the_earliest_decodable_expiration() {
        for query in [
            "hdnea=st=10~exp=200~hmac=abc",
            "HDNTS=exp%3D200%7Ehmac%3Dabc",
            "hdntl=exp=400~exp=200",
            "Expires=200&exp=300",
            "exp=bad&expiration=200",
        ] {
            assert_eq!(
                url_expiry(&format!("https://cdn.test/music?{query}")),
                Some(UNIX_EPOCH + Duration::from_secs(200)),
                "{query}"
            );
        }
        assert_eq!(
            url_expiry("https://cdn.test/music?hdnea=st=123~exp=bad"),
            None
        );
    }

    fn serve_body(body: Vec<u8>) -> (String, thread::JoinHandle<()>) {
        local_server(move |listener| {
            let (mut socket, _) = listener.accept().unwrap();
            read_request(&mut socket);
            write!(
                socket,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n",
                body.len()
            )
            .unwrap();
            socket.write_all(&body).unwrap();
        })
    }

    #[test]
    fn cdn_rejection_survives_the_download_and_mp4_reader() {
        let (url, worker) = local_server(|listener| {
            let (mut socket, _) = listener.accept().unwrap();
            read_request(&mut socket);
            write!(
                socket,
                "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n"
            )
            .unwrap();
        });
        let download = Download::start(ureq::Agent::new_with_defaults(), url, 0).unwrap();
        let error = fmp4::Reader::new(download).err().unwrap();
        worker.join().unwrap();
        assert!(error.is_url_rejected(), "{error}");
    }

    #[test]
    fn playback_read_ahead_scales_with_the_rendition() {
        assert_eq!(playback_read_ahead(Some(256_000.0)), 2 << 20);
        assert_eq!(playback_read_ahead(Some(1_000_000.0)), 8 << 20);
        assert_eq!(playback_read_ahead(Some(6_000_000.0)), MAX_READ_AHEAD);
        assert_eq!(playback_read_ahead(None), MAX_READ_AHEAD);
    }

    #[test]
    fn download_limits_read_ahead() {
        const BODY: usize = MAX_READ_AHEAD + (4 << 20);
        let (url, worker) = serve_body(vec![42; BODY]);
        let mut download = Download::start(ureq::Agent::new_with_defaults(), url, 0).unwrap();
        let (state, ready, _) = &*download.shared;
        let (state, _) = ready
            .wait_timeout_while(guard(state), Duration::from_secs(1), |s| s.end.is_none())
            .unwrap();
        let read_ahead = state.buffered;
        drop(state);
        let mut body = Vec::new();
        download.read_to_end(&mut body).unwrap();
        worker.join().unwrap();
        assert_eq!(body, vec![42; BODY]);
        assert!(
            read_ahead <= MAX_READ_AHEAD,
            "buffered {read_ahead} bytes without a reader"
        );
        assert_eq!(download.received(), BODY as u64);
    }

    #[test]
    fn a_capped_download_waits_until_uncapped() {
        const BODY: usize = 4 << 20;
        const CAP: usize = 1 << 20;
        let (url, worker) = serve_body(vec![7; BODY]);
        let mut download =
            Download::start_capped(ureq::Agent::new_with_defaults(), url, 0, CAP).unwrap();
        let handle = download.canceller();
        let deadline = Instant::now() + Duration::from_secs(5);
        while handle.buffered() < CAP {
            assert!(
                Instant::now() < deadline,
                "the capped download never filled"
            );
            thread::sleep(Duration::from_millis(10));
        }
        thread::sleep(Duration::from_millis(100));
        assert_eq!(handle.buffered(), CAP, "read past its cap");
        assert!(!handle.is_complete());
        download.uncap();
        let mut body = Vec::new();
        download.read_to_end(&mut body).unwrap();
        worker.join().unwrap();
        assert_eq!(body.len(), BODY);
        assert!(handle.is_complete());
    }

    #[test]
    fn cancel_ends_a_read_waiting_on_a_stalled_download() {
        let (release, released) = std::sync::mpsc::channel::<()>();
        let (url, worker) = local_server(move |listener| {
            let (mut socket, _) = listener.accept().unwrap();
            read_request(&mut socket);
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nab")
                .unwrap();
            // Stall with the body unfinished until the test is done.
            let _ = released.recv();
        });
        let mut download = Download::start(ureq::Agent::new_with_defaults(), url, 0).unwrap();
        let mut first = [0; 2];
        download.read_exact(&mut first).unwrap();
        assert_eq!(&first, b"ab");
        let canceller = download.canceller();
        let reader = thread::spawn(move || {
            let started = Instant::now();
            let result = download.read(&mut [0; 8]);
            (result.map_err(|e| e.kind()), started.elapsed())
        });
        thread::sleep(Duration::from_millis(200));
        canceller.cancel();
        let (result, waited) = reader.join().unwrap();
        assert_eq!(result, Err(io::ErrorKind::ConnectionAborted));
        assert!(waited < Duration::from_secs(2), "read waited {waited:?}");
        drop(release);
        worker.join().unwrap();
    }

    #[test]
    fn download_resumes_at_the_next_byte_after_a_partial_body() {
        let (url, worker) = local_server(|listener| {
            listener.set_nonblocking(true).unwrap();
            let accept = || {
                let deadline = Instant::now() + Duration::from_secs(5);
                loop {
                    match listener.accept() {
                        Ok((socket, _)) => return Some(socket),
                        Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                            if Instant::now() >= deadline {
                                return None;
                            }
                            thread::sleep(Duration::from_millis(5));
                        }
                        Err(e) => panic!("accept: {e}"),
                    }
                }
            };
            let mut first = accept().unwrap();
            read_request(&mut first);
            first
                .write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 5-7/12\r\nConnection: close\r\n\r\nabc")
                .unwrap();
            drop(first);
            if let Some(mut resumed) = accept() {
                assert!(read_request(&mut resumed).contains("range: bytes=8-\r\n"));
                resumed
                    .write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 4\r\nContent-Range: bytes 8-11/12\r\n\r\ndefg")
                    .unwrap();
            }
        });
        let mut download = Download::start(ureq::Agent::new_with_defaults(), url, 5).unwrap();
        let mut body = Vec::new();
        download.read_to_end(&mut body).unwrap();
        assert_eq!(body, b"abcdefg");
        worker.join().unwrap();
    }

    fn fragment(decode_time: u64, first: u8, n: u8) -> Fragment {
        Fragment {
            sequence: 0,
            decode_time,
            sample_description_index: 1,
            data: (first..first + n).collect(),
            samples: (0..usize::from(n))
                .map(|i| Sample {
                    range: i..i + 1,
                    duration: 1024,
                    iv: Vec::new(),
                    subsamples: Vec::new(),
                })
                .collect(),
        }
    }

    fn cut(skip: u64, preroll: bool) -> Cut {
        Cut {
            skip,
            base: None,
            started: false,
            preroll,
            dropped: None,
            discard_frames: 0,
            sample_rate: 44100,
            timescale: 44100,
        }
    }

    fn run(c: &mut Cut, frags: &[Fragment]) -> Vec<u8> {
        let mut out = Vec::new();
        for f in frags {
            if let Some(index) = c.first_packet(f.decode_time, &f.samples) {
                if let Some((packet, _)) = c.dropped.take() {
                    out.extend(packet);
                }
                for sample in &f.samples[index..] {
                    out.extend_from_slice(&f.data[sample.range.clone()]);
                }
            } else if c.preroll
                && let Some(last) = f.samples.last()
            {
                c.dropped = Some((f.data[last.range.clone()].to_vec(), last.duration));
            }
        }
        out
    }

    #[test]
    fn no_skip_keeps_everything() {
        // Playing from the top: no pre-roll (the edit list priming is set by open).
        let mut c = cut(0, false);
        assert_eq!(
            run(&mut c, &[fragment(0, 0, 3), fragment(3072, 3, 2)]),
            [0, 1, 2, 3, 4]
        );
        assert_eq!(c.discard_frames, 0);
    }

    #[test]
    fn alac_seek_keeps_the_playable_part_of_the_target_packet() {
        let mut c = cut(2500, false);
        assert_eq!(
            run(&mut c, &[fragment(90_000, 10, 4), fragment(94_096, 14, 2)]),
            [12, 13, 14, 15]
        );
        assert_eq!(c.discard_frames, 452);
    }

    #[test]
    fn aac_seek_feeds_one_preroll_packet_and_discards_its_frames() {
        let mut c = cut(2500, true);
        assert_eq!(
            run(&mut c, &[fragment(0, 10, 2), fragment(2048, 12, 3)]),
            [11, 12, 13, 14]
        );
        assert_eq!(c.discard_frames, 1024 + 452);
        // A closer pre-roll in the kept fragment replaces the prior fragment's.
        let mut c = cut(3500, true);
        assert_eq!(
            run(&mut c, &[fragment(0, 10, 2), fragment(2048, 12, 3)]),
            [12, 13, 14]
        );
        assert_eq!(c.discard_frames, 1024 + 428);
        // Beginning of the track: keep the part after the cut.
        let mut c = cut(500, true);
        assert_eq!(run(&mut c, &[fragment(0, 0, 3)]), [0, 1, 2]);
        assert_eq!(c.discard_frames, 500);
        // At a segment boundary a packet from the preceding fragment primes the decoder.
        let mut c = cut(2048, true);
        assert_eq!(
            run(&mut c, &[fragment(0, 0, 2), fragment(2048, 2, 2)]),
            [1, 2, 3]
        );
        assert_eq!(c.discard_frames, 1024);
        // Past the end: nothing kept, nothing to discard.
        let mut c = cut(1024, true);
        assert_eq!(run(&mut c, &[fragment(7, 0, 1)]), [] as [u8; 0]);
        assert_eq!(c.discard_frames, 0);
    }

    #[test]
    fn discard_converts_timescale_to_frames() {
        let mut c = cut(0, true);
        c.timescale = 90_000;
        assert_eq!(c.frames(4320), 2116);
        c.timescale = 0;
        assert_eq!(c.frames(10), 441_000);
    }

    #[test]
    fn device_hires_variant_upgrades_catalog_48k() {
        let alac = |url: &str, rate| {
            Selected::Alac(AlacVariant {
                url: url.into(),
                rate,
                bits: 24,
            })
        };
        let (cat48, dev192, dev48) = (
            alac("https://cat/48.m3u8", 48_000),
            alac("https://dev/192.m3u8", 192_000),
            alac("https://dev/48.m3u8", 48_000),
        );
        assert!(is_better_variant(&dev192, Some(&cat48)));
        assert!(!is_better_variant(&dev48, Some(&cat48)));
        assert!(is_better_variant(&cat48, None));
    }

    #[test]
    fn stale_key_retries_mid_batch_from_untouched_ciphertext() {
        struct FlakyDecryptor {
            opens: usize,
            calls: usize,
            stale_on: usize,
        }
        impl SampleDecryptor for FlakyDecryptor {
            fn open_key(&mut self, _: &str, _: &str) -> Result<()> {
                self.opens += 1;
                Ok(())
            }
            fn decrypt(&mut self, data: &mut [u8]) -> Result<()> {
                self.calls += 1;
                if self.calls == self.stale_on {
                    // Corrupt buffer before returning StaleKey to verify retry restores ciphertext.
                    data.fill(0xff);
                    return Err(Error::StaleKey);
                }
                data.iter_mut().for_each(|b| *b ^= 0x5a);
                Ok(())
            }
        }
        let mp4_box = |kind: &[u8; 4], body: &[u8]| {
            [&((body.len() + 8) as u32).to_be_bytes()[..], kind, body].concat()
        };
        let plain = [[0x11u8; 16], [0x22u8; 16], [0x33u8; 16]];
        let cipher: Vec<u8> = plain.iter().flatten().map(|b| b ^ 0x5a).collect();
        let tfhd = mp4_box(b"tfhd", &[0, 2, 0, 0, 0, 0, 0, 1]);
        let make_moof = |offset: u32| {
            let trun: Vec<u8> = [0x201, 3, offset, 16, 16, 16]
                .into_iter()
                .flat_map(u32::to_be_bytes)
                .collect();
            mp4_box(
                b"moof",
                &mp4_box(b"traf", &[tfhd.clone(), mp4_box(b"trun", &trun)].concat()),
            )
        };
        let moof = make_moof(make_moof(0).len() as u32 + 8);
        let (url, worker) = serve_body([moof, mp4_box(b"mdat", &cipher)].concat());
        let download = Download::start(ureq::Agent::new_with_defaults(), url.clone(), 0).unwrap();
        let init = Init {
            track_id: 1,
            timescale: 44_100,
            codec: *b"alac",
            sample_rate: 44_100,
            channels: 2,
            bits: 16,
            tenc: Some(fmp4::Tenc {
                crypt_blocks: 1,
                skip_blocks: 0,
                per_sample_iv_size: 0,
                constant_iv: vec![0; 16],
                kid: [0; 16],
            }),
            default_sample_description_index: 1,
            default_sample_duration: 1024,
            ..Init::default()
        };
        let canceller = download.canceller();
        let mut stream = AudioStream {
            reader: fmp4::Reader::resume(download, init, 0),
            canceller,
            codec: Codec::Alac,
            media: CbcsMedia {
                file_url: url,
                key_uris: vec![hls::PREFETCH_KEY.into()],
                durations: vec![1.0],
                ranges: vec![(0, 128)],
                init_range: None,
            },
            adam_id: "1".into(),
            // Sample 0 is delivered in batch 1; samples 1 & 2 share batch 2, failing on sample 2.
            decryptor: FlakyDecryptor {
                opens: 0,
                calls: 0,
                stale_on: 3,
            },
            armed: None,
            defer_warmup: false,
            segment: 0,
            pending: None,
            batch_data: Vec::new(),
            decrypt_buf: Vec::new(),
            cut: cut(0, false),
        };
        for expected in plain {
            assert_eq!(stream.next_packet().unwrap().unwrap(), expected);
        }
        assert!(stream.next_packet().unwrap().is_none());
        assert_eq!(stream.decryptor.opens, 2);
        worker.join().unwrap();
    }
}
