//! HLS playlists: the enhanced-HLS master (pick the ALAC or AAC variant) and the
//! FairPlay CBCS media playlist (one byte-ranged fMP4 plus `skd://` keys).
//!
//! A small hand-rolled parser: only the tags this pipeline needs are read,
//! unknown tags and comments are skipped, malformed input is an error.

use serde::{Deserialize, Serialize};
use url::Url;

use crate::{Error, Result};

/// Playlists are small text files; anything bigger is not one.
const MAX_PLAYLIST_BYTES: u64 = 4 << 20;

/// The shared FairPlay key every Apple Music enhanced-HLS stream uses for its
/// first segment. It is opened under adam id "0" instead of the track's id.
pub const PREFETCH_KEY: &str = "skd://itunes.apple.com/P000000000/s1/e1";

/// One `EXT-X-STREAM-INF` entry of a master playlist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Variant {
    pub url: String,
    pub codecs: String,
    pub audio_group: String,
    pub bandwidth: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Master {
    pub variants: Vec<Variant>,
}

/// The chosen ALAC variant. `rate`/`bits` are 0 when the master does not label them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlacVariant {
    pub url: String,
    pub rate: u32,
    pub bits: u8,
}

/// The chosen stereo AAC-LC variant. `bitrate_kbps` is 0 when the master does not label it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AacVariant {
    pub url: String,
    pub bitrate_kbps: u32,
}

/// The chosen Dolby Atmos (E-AC-3) variant. `bitrate_kbps` is 0 when the master does not label it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AtmosVariant {
    pub url: String,
    pub bitrate_kbps: u32,
}

impl Master {
    /// Parses a master playlist. A media playlist is accepted too and becomes a
    /// single variant pointing at `base` with no attributes.
    pub fn parse(base: &Url, text: &str) -> Result<Master> {
        let mut variants = Vec::new();
        let mut pending: Option<Variant> = None;
        let (mut is_master, mut is_media) = (false, false);
        for line in playlist_lines(text)? {
            if let Some(attrs) = line.strip_prefix("#EXT-X-STREAM-INF:") {
                is_master = true;
                pending = Some(stream_inf(attrs)?);
            } else if MASTER_TAGS.iter().any(|t| line.starts_with(t)) {
                is_master = true;
            } else if MEDIA_TAGS.iter().any(|t| line.starts_with(t)) {
                is_media = true;
            } else if line.starts_with('#') {
                // Comment or a tag this pipeline does not need.
            } else if let Some(mut v) = pending.take() {
                v.url = resolve(base, line)?;
                variants.push(v);
            }
        }
        match (is_master, is_media) {
            (true, true) => Err(playlist("both master and media tags")),
            (true, false) if pending.is_some() => Err(playlist("EXT-X-STREAM-INF without URI")),
            (true, false) => Ok(Master { variants }),
            (false, true) => Ok(Master {
                variants: vec![Variant {
                    url: base.to_string(),
                    codecs: String::new(),
                    audio_group: String::new(),
                    bandwidth: 0,
                }],
            }),
            (false, false) => Err(playlist("no master or media tags")),
        }
    }

    /// Best ALAC variant: highest sample rate up to 48 kHz (`hi_res` = 192 kHz),
    /// then highest bit depth, then highest bandwidth. The format comes from the
    /// AUDIO group (e.g. `audio-alac-stereo-96000-24`); bandwidth alone cannot
    /// tell rate or depth. Unlabelled ALAC ranks below every labelled one.
    pub fn select_alac(&self, hi_res: bool) -> Option<AlacVariant> {
        // A direct media playlist has no master attributes.
        if let [only] = self.variants.as_slice()
            && only.codecs.is_empty()
        {
            return Some(AlacVariant {
                url: only.url.clone(),
                rate: 0,
                bits: 0,
            });
        }
        let max_rate = if hi_res { 192_000 } else { 48_000 };
        let mut best: Option<((u32, u8, u64), &Variant)> = None;
        for v in &self.variants {
            if !v.codecs.eq_ignore_ascii_case("alac") {
                continue;
            }
            let (rate, bits) = alac_format(&v.audio_group);
            let key = (rate, bits, v.bandwidth);
            if rate <= max_rate && best.is_none_or(|b| key > b.0) {
                best = Some((key, v));
            }
        }
        best.map(|((rate, bits, _), v)| AlacVariant {
            url: v.url.clone(),
            rate,
            bits,
        })
    }

    /// Best plain stereo AAC-LC variant (Apple's `audio-stereo-256`): CODECS
    /// exactly `mp4a.40.2` and an AUDIO group `audio-stereo-<kbps>`, highest
    /// kbps first, then highest bandwidth. HE-AAC (`mp4a.40.5`), binaural and
    /// downmix renditions (`audio-stereo-256-binaural`, `-downmix`), Atmos and
    /// AC-3 never match. A variant with no AUDIO group ranks below every labelled one.
    pub fn select_aac(&self) -> Option<AacVariant> {
        let mut best: Option<((u32, u64), &Variant)> = None;
        for v in &self.variants {
            if !v.codecs.trim().eq_ignore_ascii_case("mp4a.40.2") {
                continue;
            }
            let Some(kbps) = (if v.audio_group.is_empty() {
                Some(0)
            } else {
                aac_kbps(&v.audio_group)
            }) else {
                continue;
            };
            let key = (kbps, v.bandwidth);
            if best.is_none_or(|b| key > b.0) {
                best = Some((key, v));
            }
        }
        best.map(|((bitrate_kbps, _), v)| AacVariant {
            url: v.url.clone(),
            bitrate_kbps,
        })
    }

    /// Best Dolby Atmos (E-AC-3) variant: CODECS exactly `ec-3`, highest
    /// labelled bitrate first (Apple's `audio-atmos-2768` / `audio-atmos-2448`),
    /// then highest bandwidth. Labelled `audio-atmos-*` groups rank above
    /// unlabelled `ec-3` variants. Muxed video variants never match.
    pub fn select_atmos(&self) -> Option<AtmosVariant> {
        let mut best: Option<(&Variant, bool, u32)> = None;
        for v in &self.variants {
            if !v.codecs.trim().eq_ignore_ascii_case("ec-3") {
                continue;
            }
            let (labelled, kbps) = match atmos_kbps(&v.audio_group) {
                Some(k) => (true, k),
                None if v.audio_group.is_empty() => (false, 0),
                None if v
                    .audio_group
                    .to_ascii_lowercase()
                    .starts_with("audio-atmos")
                    || v.audio_group.to_ascii_lowercase().starts_with("audio-ec3") =>
                {
                    (true, 0)
                }
                None => continue,
            };
            let better = match best {
                None => true,
                Some((b, bl, bk)) => {
                    (labelled, kbps) > (bl, bk)
                        || ((labelled, kbps) == (bl, bk) && v.bandwidth > b.bandwidth)
                }
            };
            if better {
                best = Some((v, labelled, kbps));
            }
        }
        best.map(|(v, _, bitrate_kbps)| AtmosVariant {
            url: v.url.clone(),
            bitrate_kbps,
        })
    }
}

/// `audio-atmos-2768` / `audio-atmos-768` / `audio-ec3-768` → kbps.
/// Apple prefixes Atmos bitrates with `2` (`2768` = 768 kbps, `2448` = 448 kbps).
fn atmos_kbps(group: &str) -> Option<u32> {
    let group = group.to_ascii_lowercase();
    let suffix = group
        .strip_prefix("audio-atmos-")
        .or_else(|| group.strip_prefix("audio-ec3-"))?;
    if suffix.is_empty() || !suffix.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let raw: u32 = suffix.parse().ok()?;
    let kbps = if (2064..=2999).contains(&raw) {
        raw - 2000
    } else {
        raw
    };
    (64..=1536).contains(&kbps).then_some(kbps)
}

fn strip_prefix_ignore_ascii_case<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let head = s.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix)
        .then_some(&s[prefix.len()..])
}

/// `audio-stereo-<kbps>` → kbps; None for any other group (binaural, downmix, HE, Atmos, …).
fn aac_kbps(group: &str) -> Option<u32> {
    let kbps = strip_prefix_ignore_ascii_case(group, "audio-stereo-")?;
    if kbps.is_empty() || !kbps.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    kbps.parse().ok().filter(|k| (16..=1024).contains(k))
}

/// `audio-alac-stereo-<rate>-<bits>` → (rate, bits); (0, 0) when unlabelled or implausible.
fn alac_format(group: &str) -> (u32, u8) {
    let Some(suffix) = strip_prefix_ignore_ascii_case(group, "audio-alac-stereo-") else {
        return (0, 0);
    };
    let (rate, bits) = suffix.split_once('-').unwrap_or((suffix, ""));
    match (rate.parse::<u32>(), bits.parse::<u8>()) {
        (Ok(rate), Ok(bits @ (16 | 24))) if rate >= 8000 => (rate, bits),
        _ => (0, 0),
    }
}

/// A FairPlay CBCS media playlist: every segment is a byte range of one fMP4.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CbcsMedia {
    /// The single fMP4 all byte ranges point into.
    pub file_url: String,
    /// One per segment; "" = no `EXT-X-KEY` change at that segment.
    pub key_uris: Vec<String>,
    /// Seconds per segment.
    pub durations: Vec<f64>,
    /// (offset, length) per segment.
    pub ranges: Vec<(u64, u64)>,
    /// (offset, length) of the init section (ftyp+moov) when `EXT-X-MAP` gives a
    /// byte range into `file_url`; Apple's is `(0, ranges[0].0)`.
    pub init_range: Option<(u64, u64)>,
}

impl CbcsMedia {
    /// Parses a CBCS media playlist, keeping only `streamingkeydelivery` keys
    /// (Apple may also list identity/PlayReady/Widevine keys).
    pub fn parse(base: &Url, text: &str) -> Result<CbcsMedia> {
        let mut file_url: Option<String> = None;
        let mut first_raw_uri: Option<&str> = None;
        let mut key_uris = Vec::new();
        let mut durations = Vec::new();
        let mut ranges = Vec::new();
        let mut map: Option<(String, Option<(u64, u64)>)> = None;

        let mut duration: Option<f64> = None;
        let mut range: Option<(u64, Option<u64>)> = None;
        let mut key: Option<String> = None;
        let mut prev_end: Option<u64> = None;

        for line in playlist_lines(text)? {
            if let Some(value) = line.strip_prefix("#EXTINF:") {
                duration = Some(extinf(value)?);
            } else if let Some(value) = line.strip_prefix("#EXT-X-BYTERANGE:") {
                range = Some(byte_range(value)?);
            } else if let Some(attrs) = line.strip_prefix("#EXT-X-KEY:") {
                // Other key systems are skipped unparsed, like Go's filterStreamingKeyDelivery.
                if !attrs.contains("streamingkeydelivery") {
                    continue;
                }
                let (mut format, mut uri) = ("", "");
                for_each_attr(attrs, |name, value| match name {
                    "KEYFORMAT" if format.is_empty() => format = value,
                    "URI" if uri.is_empty() => uri = value,
                    _ => {}
                })?;
                if format.contains("streamingkeydelivery") {
                    key = Some(uri.to_string());
                }
            } else if let Some(attrs) = line.strip_prefix("#EXT-X-MAP:") {
                if map.is_none() {
                    let (mut uri, mut byterange) = (None, None);
                    for_each_attr(attrs, |name, value| match name {
                        "URI" if uri.is_none() => uri = Some(value),
                        "BYTERANGE" if byterange.is_none() => byterange = Some(value),
                        _ => {}
                    })?;
                    let uri = uri.ok_or_else(|| playlist("EXT-X-MAP without URI"))?;
                    let r = byterange
                        .map(|v| -> Result<(u64, u64)> {
                            let (len, off) = byte_range(v)?;
                            let off = off.unwrap_or(0);
                            off.checked_add(len)
                                .ok_or_else(|| playlist("EXT-X-MAP range overflows"))?;
                            Ok((off, len))
                        })
                        .transpose()?;
                    map = Some((resolve(base, uri)?, r));
                }
            } else if MASTER_TAGS.iter().any(|t| line.starts_with(t))
                || line.starts_with("#EXT-X-STREAM-INF:")
            {
                return Err(playlist("expected a media playlist, got a master"));
            } else if line.starts_with('#') {
                // Comment or a tag this pipeline does not need.
            } else {
                let d = duration
                    .take()
                    .ok_or_else(|| playlist("segment without EXTINF"))?;
                let (len, off) = range.take().ok_or_else(|| {
                    playlist(
                        "segment without EXT-X-BYTERANGE (only byte-range playlists are supported)",
                    )
                })?;
                if first_raw_uri != Some(line) {
                    let url = resolve(base, line)?;
                    match &file_url {
                        None => {
                            file_url = Some(url);
                            first_raw_uri = Some(line);
                        }
                        Some(f) if *f == url => {}
                        Some(_) => return Err(playlist("segments span more than one file")),
                    }
                }
                // Per RFC 8216 a missing offset continues the previous sub-range of the same resource.
                let off = off
                    .or(prev_end)
                    .ok_or_else(|| playlist("first byte range has no offset"))?;
                if len == 0 {
                    return Err(playlist("empty byte range"));
                }
                prev_end = Some(
                    off.checked_add(len)
                        .ok_or_else(|| playlist("byte range overflows"))?,
                );
                ranges.push((off, len));
                durations.push(d);
                key_uris.push(key.take().unwrap_or_default());
            }
        }

        let file_url = file_url.ok_or_else(|| playlist("no segments"))?;
        let init_range = match map {
            Some((uri, r)) if uri == file_url => r,
            _ => None,
        };
        Ok(CbcsMedia {
            file_url,
            key_uris,
            durations,
            ranges,
            init_range,
        })
    }

    /// The distinct keys in the order the playlist first lists them.
    pub fn keys(&self) -> Vec<&str> {
        let mut out: Vec<&str> = Vec::new();
        for k in self.key_uris.iter().map(String::as_str) {
            if !k.is_empty() && !out.contains(&k) {
                out.push(k);
            }
        }
        out
    }

    /// The key for a fragment's 1-based 'stsd' sample description index: Apple
    /// Music has one sample entry per key, in the order of [`keys`](Self::keys)
    /// (1 = prefetch, 2 = track key). The track key may start on any segment,
    /// so this is what the media itself says.
    pub fn key_for_description(&self, index: u32) -> Option<&str> {
        let target = usize::try_from(index.checked_sub(1)?).ok()?;
        let mut distinct = 0usize;
        for (i, k) in self.key_uris.iter().enumerate() {
            let k = k.as_str();
            if k.is_empty() || self.key_uris[..i].iter().any(|prior| prior == k) {
                continue;
            }
            if distinct == target {
                return Some(k);
            }
            distinct += 1;
        }
        None
    }

    /// Effective key for segment i by HLS rules: the last `EXT-X-KEY` at or before i.
    pub fn key_for(&self, segment: usize) -> Option<&str> {
        let last = segment.min(self.key_uris.len().checked_sub(1)?);
        self.key_uris[..=last]
            .iter()
            .rev()
            .map(String::as_str)
            .find(|k| !k.is_empty())
    }

    /// (segment index, its start time in seconds) holding `secs`. Negative or
    /// NaN is 0; past the end is the last segment.
    pub fn segment_for(&self, secs: f64) -> (usize, f64) {
        let secs = if secs > 0.0 { secs } else { 0.0 };
        let mut start = 0.0;
        for (i, &d) in self.durations.iter().enumerate() {
            if start + d > secs || i + 1 == self.durations.len() {
                return (i, start);
            }
            start += d;
        }
        (0, 0.0)
    }

    /// Sum of the declared segment durations, rounded to milliseconds.
    pub fn duration_ms(&self) -> u64 {
        let total: f64 = self.durations.iter().filter(|d| **d > 0.0).sum();
        (total * 1000.0 + 0.5) as u64
    }
}

/// "0" for [`PREFETCH_KEY`] (case-insensitive), else `adam_id`.
pub fn key_adam_id<'a>(adam_id: &'a str, key_uri: &str) -> &'a str {
    if key_uri.eq_ignore_ascii_case(PREFETCH_KEY) {
        "0"
    } else {
        adam_id
    }
}

pub fn fetch_master(agent: &ureq::Agent, url: &str) -> Result<Master> {
    let (base, text) = fetch(agent, url)?;
    Master::parse(&base, &text)
}

pub fn fetch_media(agent: &ureq::Agent, url: &str) -> Result<CbcsMedia> {
    let (base, text) = fetch(agent, url)?;
    CbcsMedia::parse(&base, &text)
}

fn fetch(agent: &ureq::Agent, url: &str) -> Result<(Url, String)> {
    let base = Url::parse(url).map_err(|_| playlist("invalid playlist URL"))?;
    crate::retry("playlist request", || fetch_once(agent, &base))
}

fn fetch_once(agent: &ureq::Agent, base: &Url) -> Result<(Url, String)> {
    let mut response = agent.get(base.as_str()).call()?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(Error::Status(status));
    }
    let text = response
        .body_mut()
        .with_config()
        .limit(MAX_PLAYLIST_BYTES)
        .read_to_string()
        .map_err(|e| match e {
            ureq::Error::BodyExceedsLimit(_) => playlist("playlist larger than 4 MiB"),
            e => e.into(),
        })?;
    Ok((base.clone(), text))
}

const MASTER_TAGS: &[&str] = &[
    "#EXT-X-MEDIA:",
    "#EXT-X-I-FRAME-STREAM-INF:",
    "#EXT-X-SESSION-KEY:",
    "#EXT-X-SESSION-DATA:",
];
const MEDIA_TAGS: &[&str] = &[
    "#EXTINF:",
    "#EXT-X-TARGETDURATION:",
    "#EXT-X-MEDIA-SEQUENCE:",
    "#EXT-X-BYTERANGE:",
    "#EXT-X-MAP:",
    "#EXT-X-KEY:",
    "#EXT-X-ENDLIST",
    "#EXT-X-PLAYLIST-TYPE:",
];

fn playlist(msg: &str) -> Error {
    Error::Playlist(msg.to_string())
}

/// Trimmed non-empty lines; the text must contain an `#EXTM3U` line.
fn playlist_lines(text: &str) -> Result<impl Iterator<Item = &str>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    if !text.lines().any(|l| l.trim() == "#EXTM3U") {
        return Err(playlist("missing #EXTM3U"));
    }
    Ok(text.lines().map(str::trim).filter(|l| !l.is_empty()))
}

fn resolve(base: &Url, uri: &str) -> Result<String> {
    let url = base.join(uri).map_err(|_| playlist("invalid URI"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(playlist("unsupported media URI scheme"));
    }
    Ok(url.into())
}

fn stream_inf(attrs: &str) -> Result<Variant> {
    let (mut bandwidth, mut codecs, mut audio_group) = (None, None, None);
    for_each_attr(attrs, |name, value| match name {
        "BANDWIDTH" if bandwidth.is_none() => bandwidth = Some(value),
        "CODECS" if codecs.is_none() => codecs = Some(value),
        "AUDIO" if audio_group.is_none() => audio_group = Some(value),
        _ => {}
    })?;
    let bandwidth = match bandwidth {
        Some(b) => b.parse().map_err(|_| playlist("invalid BANDWIDTH"))?,
        None => 0,
    };
    Ok(Variant {
        url: String::new(),
        codecs: codecs.unwrap_or("").to_string(),
        audio_group: audio_group.unwrap_or("").to_string(),
        bandwidth,
    })
}

/// `#EXTINF:<duration>,[title]` → seconds.
fn extinf(value: &str) -> Result<f64> {
    let raw = value.split_once(',').map_or(value, |(d, _)| d).trim();
    match raw.parse::<f64>() {
        Ok(d) if d.is_finite() && d >= 0.0 => Ok(d),
        _ => Err(playlist("invalid EXTINF duration")),
    }
}

/// `<length>[@<offset>]`.
fn byte_range(value: &str) -> Result<(u64, Option<u64>)> {
    let bad = || playlist("invalid byte range");
    let (len, off) = match value.trim().split_once('@') {
        Some((len, off)) => (len, Some(off.parse().map_err(|_| bad())?)),
        None => (value.trim(), None),
    };
    Ok((len.parse().map_err(|_| bad())?, off))
}

/// Zero-copy RFC 8216 attribute list scanner: `NAME=value` pairs separated by commas,
/// where a quoted-string value may itself contain commas.
fn for_each_attr<'a>(s: &'a str, mut f: impl FnMut(&'a str, &'a str)) -> Result<()> {
    let mut rest = s.trim();
    while !rest.is_empty() {
        let (name, after) = rest
            .split_once('=')
            .ok_or_else(|| playlist("attribute without value"))?;
        let name = name.trim();
        if name.is_empty() {
            return Err(playlist("attribute without name"));
        }
        let after = after.trim_start();
        let (value, tail) = if let Some(quoted) = after.strip_prefix('"') {
            let end = quoted
                .find('"')
                .ok_or_else(|| playlist("unterminated quoted attribute"))?;
            let tail = quoted[end + 1..].trim_start();
            if !(tail.is_empty() || tail.starts_with(',')) {
                return Err(playlist("text after quoted attribute"));
            }
            (&quoted[..end], tail)
        } else {
            let end = after.find(',').unwrap_or(after.len());
            (after[..end].trim(), &after[end..])
        };
        f(name, value);
        rest = tail.strip_prefix(',').unwrap_or(tail).trim_start();
    }
    Ok(())
}

#[cfg(test)]
fn attributes(s: &str) -> Result<Vec<(&str, &str)>> {
    let mut out = Vec::new();
    for_each_attr(s, |k, v| out.push((k, v)))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> Url {
        Url::parse("https://example.org/a/master.m3u8").unwrap()
    }

    #[test]
    fn alac_format_labels() {
        assert_eq!(alac_format("audio-alac-stereo-44100-24"), (44100, 24));
        assert_eq!(alac_format("AUDIO-ALAC-STEREO-192000-24"), (192000, 24));
        assert_eq!(alac_format("audio-alac-stereo-48000-16"), (48000, 16));
        for bad in [
            "audio-alac-stereo-44100-20",
            "audio-alac-stereo-4000-16",
            "audio-alac-stereo-x-16",
            "audio-alac-stereo-44100",
            "audio-alac-stereo-44100-24-extra",
            "audio-stereo-256",
            "",
        ] {
            assert_eq!(alac_format(bad), (0, 0), "{bad}");
        }
    }

    #[test]
    fn aac_kbps_labels() {
        assert_eq!(aac_kbps("audio-stereo-256"), Some(256));
        assert_eq!(aac_kbps("AUDIO-STEREO-128"), Some(128));
        for bad in [
            "audio-stereo-256-binaural",
            "audio-stereo-256-downmix",
            "audio-HE-stereo-64",
            "audio-atmos-2768",
            "audio-ac3-384",
            "audio-stereo-",
            "audio-stereo-+256",
            "audio-stereo-8",
            "audio-stereo-99999999999",
            "audio-alac-stereo-44100-16",
            "",
        ] {
            assert_eq!(aac_kbps(bad), None, "{bad}");
        }
    }

    #[test]
    fn atmos_kbps_labels() {
        assert_eq!(atmos_kbps("audio-atmos-2768"), Some(768));
        assert_eq!(atmos_kbps("AUDIO-ATMOS-2448"), Some(448));
        assert_eq!(atmos_kbps("audio-atmos-768"), Some(768));
        assert_eq!(atmos_kbps("audio-ec3-448"), Some(448));
        for bad in [
            "audio-atmos",
            "audio-atmos-",
            "audio-atmos-2768-extra",
            "audio-stereo-256",
            "audio-alac-stereo-48000-24",
            "",
        ] {
            assert_eq!(atmos_kbps(bad), None, "{bad}");
        }
    }

    #[test]
    fn attributes_handle_quoted_commas() {
        let a = attributes(
            r#"BANDWIDTH=5000000,CODECS="avc1.640028,mp4a.40.2", RESOLUTION=1920x1080,AUDIO="g""#,
        )
        .unwrap();
        assert_eq!(
            a,
            vec![
                ("BANDWIDTH", "5000000"),
                ("CODECS", "avc1.640028,mp4a.40.2"),
                ("RESOLUTION", "1920x1080"),
                ("AUDIO", "g")
            ]
        );
        assert_eq!(attributes("").unwrap(), vec![]);
        assert_eq!(attributes(r#"URI="""#).unwrap(), vec![("URI", "")]);
        for bad in [r#"URI="abc"#, "NOVALUE", "=x", r#"URI="a"b"#] {
            assert!(attributes(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn byte_range_and_extinf() {
        assert_eq!(byte_range("2432024@3872").unwrap(), (2432024, Some(3872)));
        assert_eq!(byte_range("100").unwrap(), (100, None));
        for bad in ["", "@1", "1@", "-1@0", "1@x"] {
            assert!(byte_range(bad).is_err(), "{bad}");
        }
        assert_eq!(extinf("14.951836735,").unwrap(), 14.951836735);
        assert_eq!(extinf("6").unwrap(), 6.0);
        for bad in ["", "x,", "-1,", "NaN,", "inf,"] {
            assert!(extinf(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn relative_and_absolute_uris_resolve() {
        let m = Master::parse(
            &base(),
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n../b/v.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2\n/root.m3u8\n\
             #EXT-X-STREAM-INF:BANDWIDTH=3\nhttps://cdn.example.com/x.m3u8?q=1\n",
        )
        .unwrap();
        let urls: Vec<_> = m.variants.iter().map(|v| v.url.as_str()).collect();
        assert_eq!(
            urls,
            [
                "https://example.org/b/v.m3u8",
                "https://example.org/root.m3u8",
                "https://cdn.example.com/x.m3u8?q=1"
            ]
        );
    }
}
