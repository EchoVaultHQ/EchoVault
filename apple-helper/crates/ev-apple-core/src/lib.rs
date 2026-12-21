//! Shared domain types and service contracts for EchoVault Apple Music helper.
//!
//! The three implementation crates meet here:
//! - `ev-apple-api` implements [`Catalog`] against the Apple Music API (amp-api).
//! - `ev-apple-player` (`ev_apple_player::NativePlayback`) implements [`Playback`] in-process,
//!   performing FairPlay decryption and playing ALAC (lossless, up to 24-bit/192 kHz) or AAC
//!   directly over PipeWire/PulseAudio.
//! - `echovault-app` (the Rune UI) only talks to these traits, so it can run on [`mock`] data
//!   headlessly.
//!
//! Every call is blocking. The UI runs them on `rune::task::spawn` worker threads and pushes
//! results back with `AppHandle::update`.
#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
use std::time::Duration;

pub mod downloads;
pub mod mock;
mod mock_art;
pub mod play;

/// Desktop entry basename, window class and themed icon name.
pub const DESKTOP_ID: &str = "echovault";

// ── Credentials ──────────────────────────────────────────────────────────────

/// The web-player credential pair Apple Music API calls and [`Playback`] need.
#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Credentials {
    /// Developer JWT (`Authorization: Bearer …`), scraped from music.apple.com's JS bundle.
    pub developer_token: String,
    /// `media-user-token` cookie from a signed-in music.apple.com session. Empty = signed out
    /// (catalog and search still work; library, recommendations and playback do not).
    pub media_user_token: String,
    /// Two-letter storefront, e.g. "us", "in". Taken from the account when signed in.
    pub storefront: String,
}

impl std::fmt::Debug for Credentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Credentials")
            .field("developer_token", &redact(&self.developer_token))
            .field("media_user_token", &redact(&self.media_user_token))
            .field("storefront", &self.storefront)
            .finish()
    }
}

fn redact(s: &str) -> &'static str {
    if s.is_empty() {
        "<empty>"
    } else {
        "<redacted>"
    }
}

impl Credentials {
    pub fn signed_in(&self) -> bool {
        !self.developer_token.is_empty() && !self.media_user_token.is_empty()
    }
}

// ── Catalog model ────────────────────────────────────────────────────────────

/// Apple artwork URL template, e.g. `https://…/{w}x{h}bb.jpg`.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Artwork {
    pub url_template: String,
    pub width: u32,
    pub height: u32,
    /// Hex colours Apple ships with artwork ("bgColor", "textColor1".."textColor4"), no '#'.
    pub bg_color: Option<String>,
    pub text_color1: Option<String>,
    pub text_color2: Option<String>,
}

impl Artwork {
    /// Concrete URL for a square `px`-sized image.
    pub fn url(&self, px: u32) -> String {
        use std::fmt::Write;

        let template = self.url_template.as_str();
        let bytes = template.as_bytes();
        let mut out = String::with_capacity(template.len() + 8);
        let mut i = 0;
        let mut seg_start = 0;
        while i + 2 < bytes.len() {
            if bytes[i] == b'{' && bytes[i + 2] == b'}' {
                match bytes[i + 1] {
                    b'w' | b'h' => {
                        out.push_str(&template[seg_start..i]);
                        let _ = write!(out, "{px}");
                        i += 3;
                        seg_start = i;
                        continue;
                    }
                    b'f' => {
                        out.push_str(&template[seg_start..i]);
                        out.push_str("jpg");
                        i += 3;
                        seg_start = i;
                        continue;
                    }
                    b'c' => {
                        out.push_str(&template[seg_start..i]);
                        out.push_str("bb");
                        i += 3;
                        seg_start = i;
                        continue;
                    }
                    _ => {}
                }
            }
            i += 1;
        }
        out.push_str(&template[seg_start..]);
        out
    }
}

/// Lossless/hi-res/Atmos flags Apple attaches to songs and albums (`audioTraits`).
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct AudioTraits {
    pub lossless: bool,
    pub hi_res_lossless: bool,
    pub atmos: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum PlaySource {
    Playlist(String),
    Station(String),
    Artist,
}

/// Availability in the storefront that returned this song. Old downloads predate this field.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub enum Availability {
    #[default]
    Available,
    /// The expected date is in `Track::release_date`.
    Unreleased,
    Unavailable,
}

impl Track {
    pub fn playable(&self) -> bool {
        self.availability == Availability::Available
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Track {
    #[serde(default)]
    pub availability: Availability,
    /// Catalog adamId (passed to [`Playback::play`]). Library songs carry their catalog id
    /// here when Apple provides one.
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_id: Option<String>,
    /// Library identity retained alongside the playable catalog id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloud_id: Option<String>,
    /// Source of this queue entry. Manual additions do not inherit the previous source.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<PlaySource>,
    pub artist_id: Option<String>,
    pub duration_ms: u64,
    /// When this library song was added (`dateAdded`, ISO-8601). Apple sends it on
    /// library songs; catalog songs leave it empty. There is no server-side sort.
    #[serde(default)]
    pub date_added: Option<String>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub explicit: bool,
    pub artwork: Option<Artwork>,
    pub traits: AudioTraits,
    pub is_music_video: bool,
    /// `composerName`, or the names on the `composers` relationship when that
    /// attribute is absent. Apple publishes no separate songwriter field.
    /// <https://developer.apple.com/documentation/applemusicapi/get-a-catalog-song>
    #[serde(default)]
    pub composer: Option<String>,
    #[serde(default)]
    pub genre: Option<String>,
    #[serde(default)]
    pub release_date: Option<String>,
    #[serde(default)]
    pub isrc: Option<String>,
    /// The catalog resource's `library` relationship was non-empty, so this copy is
    /// already in the signed-in library. Library resources (`library-songs`) are too.
    /// <https://developer.apple.com/documentation/applemusicapi/song/relationships-data.dictionary>
    #[serde(default)]
    pub in_library: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Album {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub artist_id: Option<String>,
    pub release_year: Option<u32>,
    /// Apple's `releaseDate`, usually `YYYY-MM-DD`.
    #[serde(default)]
    pub release_date: Option<String>,
    /// When this library album was added. Documented on library albums as `dateAdded`.
    #[serde(default)]
    pub date_added: Option<String>,
    pub genre: Option<String>,
    pub editorial_notes: Option<String>,
    pub copyright: Option<String>,
    pub artwork: Option<Artwork>,
    pub traits: AudioTraits,
    /// Empty when only a summary was fetched (search results, shelves).
    pub tracks: Vec<Track>,
    /// Album `contentRating` is `explicit`.
    #[serde(default)]
    pub explicit: bool,
    /// `relationships.library.data` was non-empty on the catalog album.
    /// <https://developer.apple.com/documentation/applemusicapi/album/relationships-data.dictionary>
    #[serde(default)]
    pub in_library: bool,
    /// Other albums by the same artist, excluding this one. Filled from the
    /// artist's album relationship, which is not an album view.
    #[serde(default)]
    pub more_by: Vec<Album>,
    /// `views=related-albums` — "You Might Also Like".
    /// <https://developer.apple.com/documentation/applemusicapi/albums/views-data.dictionary>
    #[serde(default)]
    pub related: Vec<Album>,
    /// `views=other-versions` — deluxe, remaster, and other editions.
    #[serde(default)]
    pub other_versions: Vec<Album>,
}

impl Album {
    /// Full release date when Apple sent one, otherwise the year.
    pub fn release_label(&self) -> Option<String> {
        if let Some(date) = self.release_date.as_deref()
            && let Some(label) = format_release_date(date)
        {
            return Some(label);
        }
        self.release_year.map(|year| year.to_string())
    }
}

/// `2001-03-12` → `March 12, 2001`. Year-only and year-month dates stay shorter.
pub fn format_release_date(iso: &str) -> Option<String> {
    release_date_label(iso, false)
}

/// Compact label for the duration column, e.g. `Mar 12`.
pub fn format_release_date_short(iso: &str) -> Option<String> {
    release_date_label(iso, true)
}

fn release_date_label(iso: &str, short: bool) -> Option<String> {
    const MONTHS: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let date = iso.trim().split('T').next().unwrap_or("").trim();
    let mut parts = date.split('-');
    let year: u32 = parts.next()?.parse().ok()?;
    if !(1000..=2999).contains(&year) {
        return None;
    }
    let Some(month) = parts.next() else {
        return Some(year.to_string());
    };
    let month: usize = month.parse().ok()?;
    let name = MONTHS.get(month.checked_sub(1)?)?;
    let Some(day) = parts.next() else {
        return Some(if short {
            name[..3].to_string()
        } else {
            format!("{name} {year}")
        });
    };
    if parts.next().is_some() {
        return None;
    }
    let day: u32 = day.parse().ok()?;
    if !(1..=31).contains(&day) {
        return None;
    }
    Some(if short {
        format!("{} {day}", &name[..3])
    } else {
        format!("{name} {day}, {year}")
    })
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Playlist {
    pub id: String,
    pub title: String,
    pub curator: String,
    pub description: Option<String>,
    pub artwork: Option<Artwork>,
    pub is_library: bool,
    /// Catalog playlists report this through `relationships.library`. A library
    /// playlist (`p.` / `library-playlists`) is already in the library.
    #[serde(default)]
    pub in_library: bool,
    /// Apple's `canEdit`. False for editorial and smart playlists in the library.
    /// Missing on catalog playlists and on data saved before this field existed.
    #[serde(default)]
    pub can_edit: bool,
    /// Apple's `dateAdded` (`YYYY-MM-DDTHH:MM:SSZ` when the library sent one).
    /// Add to Playlist lists the newest first. Absent when the resource has none.
    #[serde(default)]
    pub date_added: Option<String>,
    pub tracks: Vec<Track>,
}

/// How Apple delivers a station (`playParams.format`).
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub enum StationFormat {
    /// A sequence of songs (`"tracks"`).
    #[default]
    Tracks,
    /// A continuous broadcast (`"stream"`), including Apple Music live radio.
    Stream,
}

/// A catalog station. Live broadcasts are not a fixed song list.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Station {
    pub id: String,
    pub name: String,
    /// `editorialNotes.tagline`, or `.short` when there is no tagline.
    pub tagline: Option<String>,
    pub editorial_notes: Option<String>,
    pub artwork: Option<Artwork>,
    pub is_live: bool,
    pub format: StationFormat,
    pub url: Option<String>,
}

impl Station {
    /// Live radio and `format: "stream"` stations cannot be queued as songs.
    pub fn is_stream(&self) -> bool {
        self.is_live || self.format == StationFormat::Stream
    }
}

/// One station-genre grouping (`GET /v1/catalog/{storefront}/station-genres`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct StationGenre {
    pub id: String,
    pub name: String,
    pub stations: Vec<Station>,
}

/// The Radio page: live radio, the personal station, recently played stations,
/// and station-genre groupings.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct RadioHome {
    pub live: Vec<Station>,
    pub personal: Option<Station>,
    pub recent: Vec<Station>,
    pub genres: Vec<StationGenre>,
}

/// One page of songs for a track-format station.
///
/// Apple's next-tracks response has no offset and no `next` link. Each fetch is
/// the following page, and `has_more` is true when `tracks` is non-empty. The
/// `offset` argument on [`Catalog::station_tracks`] is only how the mock slices
/// its finite list.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct StationTracks {
    pub tracks: Vec<Track>,
    /// Another page exists after this one.
    pub has_more: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Artist {
    pub id: String,
    pub name: String,
    pub genre: Option<String>,
    pub bio: Option<String>,
    pub artwork: Option<Artwork>,
    pub top_songs: Vec<Track>,
    pub albums: Vec<Album>,
    /// Every `genreNames` entry. `genre` stays the first one, for shelves.
    #[serde(default)]
    pub genres: Vec<String>,
    /// Hometown. Requested as an attribute extension (`origin`); the public
    /// artist attributes object does not list it.
    #[serde(default)]
    pub origin: Option<String>,
    /// `bornOrFormed`, as Apple sent it (a year or a date).
    #[serde(default)]
    pub born_or_formed: Option<String>,
    /// `isGroup`. A group is "Formed"; a person is "Born".
    #[serde(default)]
    pub is_group: bool,
    /// Wide editorial crop (`bannerUber` and the other banner keys). The hero
    /// uses this and falls back to [`Artist::artwork`].
    #[serde(default)]
    pub banner: Option<Artwork>,
    /// `views=latest-release`. Boxed so an [`Item::Artist`](Item) stays near the
    /// size of the other shelf variants.
    #[serde(default)]
    pub latest_release: Option<Box<Album>>,
    /// `views=singles`.
    #[serde(default)]
    pub singles: Vec<Album>,
    /// `views=compilation-albums`.
    #[serde(default)]
    pub compilations: Vec<Album>,
    /// `views=appears-on-albums`.
    #[serde(default)]
    pub appears_on: Vec<Album>,
    /// `views=featured-playlists`.
    #[serde(default)]
    pub playlists: Vec<Playlist>,
    /// `views=top-music-videos`, or `featured-music-videos` when that list is empty.
    /// Tiles are marked Video; nothing here is played back as video.
    #[serde(default)]
    pub music_videos: Vec<Track>,
    /// `views=similar-artists`. Summaries only: nested shelves stay empty.
    #[serde(default)]
    pub similar_artists: Vec<Artist>,
}

/// Anything a shelf, grid or search section can show.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub enum Item {
    Track(Track),
    Album(Album),
    Playlist(Playlist),
    Artist(Artist),
    Station(Station),
}

impl Item {
    pub fn id(&self) -> &str {
        match self {
            Item::Track(t) => &t.id,
            Item::Album(a) => &a.id,
            Item::Playlist(p) => &p.id,
            Item::Artist(a) => &a.id,
            Item::Station(s) => &s.id,
        }
    }
    pub fn title(&self) -> &str {
        match self {
            Item::Track(t) => &t.title,
            Item::Album(a) => &a.title,
            Item::Playlist(p) => &p.title,
            Item::Artist(a) => &a.name,
            Item::Station(s) => &s.name,
        }
    }
    pub fn subtitle(&self) -> &str {
        match self {
            Item::Track(t) => &t.artist,
            Item::Album(a) => &a.artist,
            Item::Playlist(p) => &p.curator,
            Item::Artist(a) => a.genre.as_deref().unwrap_or("Artist"),
            Item::Station(s) => {
                s.tagline
                    .as_deref()
                    .unwrap_or(if s.is_live { "Live Radio" } else { "Station" })
            }
        }
    }
    pub fn artwork(&self) -> Option<&Artwork> {
        match self {
            Item::Track(t) => t.artwork.as_ref(),
            Item::Album(a) => a.artwork.as_ref(),
            Item::Playlist(p) => p.artwork.as_ref(),
            Item::Artist(a) => a.artwork.as_ref(),
            Item::Station(s) => s.artwork.as_ref(),
        }
    }
}

/// A titled row on Home / Browse ("Made for You", "Recently Played", …).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Shelf {
    pub id: String,
    pub title: String,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct SearchResults {
    pub top: Vec<Item>,
    pub songs: Vec<Track>,
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
    pub playlists: Vec<Playlist>,
}

/// A catalog genre (`GET /v1/catalog/{storefront}/genres`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Genre {
    pub id: String,
    pub name: String,
    /// `attributes.parentId`. Music's children are the Browse category tiles.
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub parent_name: Option<String>,
}

/// A genre page: the genre resource plus charts filtered by that genre.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct GenreDetail {
    pub genre: Genre,
    pub shelves: Vec<Shelf>,
}

/// New / Browse: top charts and the genre categories that open a genre page.
///
/// Apple documents charts and genres. It does not document a new-releases
/// collection, so "new" is the charts response (songs, albums, playlist charts)
/// together with those genres. Playlist charts are the editorial playlists.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct BrowseHome {
    pub charts: Vec<Shelf>,
    pub genres: Vec<Genre>,
}

/// Live search dropdown: typed terms, plus top-result resources to open or play.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct SearchSuggestions {
    pub terms: Vec<String>,
    pub top: Vec<Item>,
}

/// Time-synced lyrics (TTML from Apple).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Lyrics {
    pub lines: Vec<LyricLine>,
    pub synced: bool,
}

/// One displayed line. `words` is empty when the source has no word or syllable times.
/// When it is non-empty, concatenating each [`LyricWord::text`] reproduces `text`, spaces included.
/// `agent` is the TTML `ttm:agent` id, so a duet can sit on opposite sides.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct LyricLine {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    /// Per-word or per-syllable timings. Empty for lines with no word-level timing.
    #[serde(default)]
    pub words: Vec<LyricWord>,
    /// Singer id from `ttm:agent`. Empty when the line names nobody.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
}

/// A timed slice of a [`LyricLine`]. `text` keeps the spacing needed to rebuild the line.
/// `background` marks a harmony or ad-lib (`ttm:role="x-bg"` / `itunes:vocal="background"`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct LyricWord {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    #[serde(default, skip_serializing_if = "is_false")]
    pub background: bool,
}

fn is_false(v: &bool) -> bool {
    !*v
}

// ── Playback model ───────────────────────────────────────────────────────────

/// What the user asks for. [`Playback`] falls back (ALAC → AAC) when lossless is unavailable.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum QualityPref {
    /// AAC 256 kbps.
    High,
    /// ALAC capped at 24-bit/48 kHz.
    #[default]
    Lossless,
    /// ALAC up to 24-bit/192 kHz.
    HiResLossless,
}

/// How Dolby Atmos renders to a 2-channel stereo output (headphones or speakers).
///
/// Multichannel PipeWire sinks (5.1 / 7.1) always receive discrete surround channels.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum SpatialMode {
    /// Virtual 7.1.4 binaural HRTF on headphones, Bluetooth, and USB DACs; standard stereo downmix on speakers.
    #[default]
    Auto,
    /// Always render virtual 7.1.4 binaural HRTF on 2-channel outputs.
    On,
    /// Standard stereo downmix on 2-channel outputs.
    Off,
}

/// Requested streaming quality, Dolby Atmos, and binaural Spatial Audio preference.
///
/// When `dolby_atmos` is true, [`Playback`] prefers the Dolby Atmos (`ec-3`) rendition and
/// falls back to `quality` (and then AAC) for tracks without Atmos.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct PlaybackPref {
    pub quality: QualityPref,
    #[serde(default)]
    pub dolby_atmos: bool,
    #[serde(default)]
    pub spatial: SpatialMode,
}

impl PlaybackPref {
    pub const fn new(quality: QualityPref, dolby_atmos: bool) -> Self {
        Self {
            quality,
            dolby_atmos,
            spatial: SpatialMode::Auto,
        }
    }

    pub const fn with_spatial(
        quality: QualityPref,
        dolby_atmos: bool,
        spatial: SpatialMode,
    ) -> Self {
        Self {
            quality,
            dolby_atmos,
            spatial,
        }
    }

    /// Whether this preference asks for a rendition above plain stereo AAC (lossless or Atmos).
    pub const fn wants_enhanced(self) -> bool {
        self.dolby_atmos || !matches!(self.quality, QualityPref::High)
    }
}

impl From<QualityPref> for PlaybackPref {
    fn from(quality: QualityPref) -> Self {
        Self {
            quality,
            dolby_atmos: false,
            spatial: SpatialMode::Auto,
        }
    }
}

/// Whether an ID names a song in the user's library instead of the catalog.
pub fn is_library_song_id(id: &str) -> bool {
    id.starts_with("i.")
}

/// What actually plays, for the quality badge.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct StreamQuality {
    /// "alac", "aac", "atmos", …
    pub codec: String,
    pub sample_rate: Option<u32>,
    pub bit_depth: Option<u32>,
    pub bitrate_kbps: Option<u32>,
    /// Output channel count when known (e.g. 2 for stereo, 6 for 5.1, 8 for 7.1).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channels: Option<u8>,
    /// True when Dolby Atmos is rendered through a 3D binaural HRTF for headphones.
    #[serde(default, skip_serializing_if = "is_false")]
    pub spatial: bool,
}

impl StreamQuality {
    pub fn is_lossless(&self) -> bool {
        self.codec.eq_ignore_ascii_case("alac")
    }
    pub fn is_atmos(&self) -> bool {
        self.codec.eq_ignore_ascii_case("atmos") || self.codec.to_ascii_lowercase().contains("ec-3")
    }
    /// Short human label for [`Self::channels`], e.g. `"5.1"`, `"7.1"`, `"Stereo"`,
    /// `"Atmos → Stereo"`, or `"7.1.4 → Binaural"`.
    pub fn channels_label(&self) -> Option<&'static str> {
        if self.is_atmos() {
            if self.spatial {
                return Some("7.1.4 → Binaural");
            }
            return match self.channels {
                Some(2) => Some("Atmos → Stereo"),
                Some(6) => Some("5.1"),
                Some(8) => Some("7.1"),
                _ => None,
            };
        }
        match self.channels {
            Some(1) => Some("Mono"),
            Some(2) => Some("Stereo"),
            Some(6) => Some("5.1"),
            Some(8) => Some("7.1"),
            _ => None,
        }
    }
    /// e.g. "24-bit/192 kHz ALAC", "256 kbps AAC", "Dolby Atmos Spatial", or "Dolby Atmos 5.1".
    pub fn label(&self) -> String {
        if self.is_atmos() {
            if self.spatial {
                return "Dolby Atmos Spatial".into();
            }
            return match self.channels {
                Some(6) => "Dolby Atmos 5.1".into(),
                Some(8) => "Dolby Atmos 7.1".into(),
                _ => "Dolby Atmos".into(),
            };
        }
        use std::fmt::Write;

        let mut out = String::with_capacity(24 + self.codec.len());
        match (self.bit_depth, self.sample_rate, self.bitrate_kbps) {
            (Some(b), Some(r), _) => {
                let khz = r as f64 / 1000.0;
                if khz.fract() == 0.0 {
                    let _ = write!(out, "{b}-bit/{khz:.0} kHz ");
                } else {
                    let _ = write!(out, "{b}-bit/{khz:.1} kHz ");
                }
            }
            (_, _, Some(k)) => {
                let _ = write!(out, "{k} kbps ");
            }
            _ => {}
        }
        for ch in self.codec.chars() {
            if ch.is_ascii() {
                out.push(ch.to_ascii_uppercase());
            } else {
                out.extend(ch.to_uppercase());
            }
        }
        out
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum PlayerState {
    #[default]
    Idle,
    Loading,
    Playing,
    Paused,
    Ended,
    Error,
}

/// Polled transport state.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlayerStatus {
    pub state: PlayerState,
    /// Description of the lost output while paused by a disconnect.
    pub disconnected_output: Option<String>,
    pub position: Duration,
    pub duration: Duration,
    pub quality: Option<StreamQuality>,
}

/// FairPlay/lossless readiness, from the native playback stack's DRM status.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LosslessStatus {
    /// FairPlay libraries present and the DRM backend compiled in.
    pub available: bool,
    /// Signed in to the DRM layer (Settings → "Enable Lossless").
    pub active: bool,
    /// A saved account is signed in and its audio session is still starting.
    pub restoring: bool,
    pub detail: String,
}

/// Result of a DRM sign-in attempt.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DrmAuthStep {
    Done,
    /// A six-digit code was sent to the user's Apple devices; call `drm_submit_code`.
    NeedsCode,
    /// The code was rejected, or the wait for it expired. Stay on the code step;
    /// `drm_resend_code` asks for another without the password.
    CodeRetry {
        expired: bool,
    },
    Failed(String),
}

/// The amp-api credential of the account signed in through the DRM layer
/// (`Playback::drm_sign_in`). One Apple ID sign-in then serves library and lossless alike.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct DrmAccount {
    /// Media-User-Token the DRM sign-in obtained. Goes in `Credentials::media_user_token`.
    pub media_user_token: String,
    /// Numeric storefront ID ("143441"), not the two-letter code amp-api paths take.
    pub storefront_id: String,
}

impl std::fmt::Debug for DrmAccount {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DrmAccount")
            .field("media_user_token", &redact(&self.media_user_token))
            .field("storefront_id", &self.storefront_id)
            .finish()
    }
}

// ── Contracts ────────────────────────────────────────────────────────────────

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("not signed in")]
    Unauthorized,
    /// The signed-in developer token and media-user token were rejected or are past `exp`.
    /// Callers drop that pair once and ask the user to sign in again. The DRM session is
    /// separate and is not cleared by this error.
    #[error("Your Apple Music session expired — sign in again")]
    SessionExpired,
    #[error("The requested item could not be found.")]
    NotFound,
    #[error("This song is unavailable.")]
    SongUnavailable,
    #[error("{}", downloads::KEY_MESSAGE)]
    DownloadKey,
    #[error("network: {0}")]
    Network(String),
    #[error("engine: {0}")]
    Engine(String),
    #[error("{0}")]
    Other(String),
}

pub type Result<T> = std::result::Result<T, Error>;

/// One catalog resource `POST /v1/me/library` can add.
///
/// Apple documents songs, albums, playlists, and music videos. Artists are not
/// in that list.
/// <https://developer.apple.com/documentation/applemusicapi/add-a-resource-to-a-library>
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum LibraryAdd {
    Song,
    Album,
    Playlist,
    MusicVideo,
}

/// Apple Music catalog + library. Implemented by `ev_apple_api::AppleMusic`.
pub trait Catalog: Send + Sync {
    fn home(&self) -> Result<Vec<Shelf>>;
    fn search(&self, query: &str) -> Result<SearchResults>;
    /// Live suggestions while typing. Terms only; [`Catalog::suggest`] adds top results.
    fn suggestions(&self, query: &str) -> Result<Vec<String>>;
    /// `GET /v1/catalog/{storefront}/search/suggestions` with `kinds=terms,topResults`.
    /// Terms fill the query. Top results open the album, artist, or playlist, or play the song.
    fn suggest(&self, query: &str) -> Result<SearchSuggestions> {
        Ok(SearchSuggestions {
            terms: self.suggestions(query)?,
            top: Vec::new(),
        })
    }
    /// `GET /v1/catalog/{storefront}/genres`. Top-level music categories.
    fn genres(&self) -> Result<Vec<Genre>> {
        Ok(Vec::new())
    }
    /// `GET /v1/catalog/{storefront}/genres/{id}` and
    /// `GET /v1/catalog/{storefront}/charts?types=songs,albums,playlists&genre={id}`.
    fn genre(&self, id: &str) -> Result<GenreDetail> {
        let _ = id;
        Err(Error::NotFound)
    }
    /// `GET /v1/catalog/{storefront}/charts?types=songs,albums,playlists` plus [`Catalog::genres`].
    /// No documented new-releases route; chart shelves and genres are the page.
    fn browse(&self) -> Result<BrowseHome> {
        Ok(BrowseHome::default())
    }
    fn album(&self, id: &str) -> Result<Album>;
    fn playlist(&self, id: &str) -> Result<Playlist>;
    fn artist(&self, id: &str) -> Result<Artist>;
    fn lyrics(&self, track_id: &str) -> Result<Lyrics>;
    fn library_playlists(&self) -> Result<Vec<Playlist>>;
    fn library_albums(&self) -> Result<Vec<Album>>;
    fn library_songs(&self, offset: usize) -> Result<Vec<Track>>;
    /// `GET /v1/me/recent/played`.
    fn recently_played(&self) -> Result<Vec<Item>>;
    /// `GET /v1/me/library/recently-added`. This is the Library "Recently Added" list,
    /// not play history.
    fn recently_added(&self) -> Result<Vec<Item>>;
    /// `POST /v1/me/library?ids[songs|albums|playlists|music-videos]=…`.
    ///
    /// A 202 Accepted is success. The public API has no remove-from-library call.
    /// `DELETE /v1/me/library/playlists/{id}` deletes a library playlist; it does
    /// not take a song, album, or music video back out.
    /// <https://developer.apple.com/documentation/applemusicapi/add-a-resource-to-a-library>
    fn add_to_library(&self, kind: LibraryAdd, id: &str) -> Result<()>;
    /// `GET /v1/me/library/artists`, following `next`. `include=catalog` fills artwork
    /// when the library artist has none.
    /// <https://developer.apple.com/documentation/applemusicapi/get-all-library-artists>
    fn library_artists(&self) -> Result<Vec<Artist>>;
    /// One library artist plus `GET /v1/me/library/artists/{id}/albums`.
    /// Songs are that response's album tracks when Apple includes them.
    /// <https://developer.apple.com/documentation/applemusicapi/get-a-library-artist-s-relationship-directly-by-name>
    fn library_artist(&self, id: &str) -> Result<Artist>;
    /// Personal mixes from the "Made for You" recommendations group, plus Replay
    /// library playlists. Apple documents no separate Replay endpoint.
    /// <https://developer.apple.com/documentation/applemusicapi/get-a-recommendation>
    fn made_for_you(&self) -> Result<Vec<Playlist>>;
    /// The albums, playlists and stations the user plays most:
    /// `GET /v1/me/history/heavy-rotation`. Shown with Made for You, not on Home.
    /// <https://developer.apple.com/documentation/applemusicapi/get-heavy-rotation-content>
    fn heavy_rotation(&self) -> Result<Vec<Item>> {
        Ok(Vec::new())
    }
    /// Raw image bytes for artwork (JPEG/PNG), any size.
    fn image(&self, url: &str) -> Result<Vec<u8>>;
    /// `GET /v1/catalog/{sf}/songs/{id}` for richer song metadata (`composerName`, `isrc`, …).
    fn song(&self, _id: &str) -> Result<Track> {
        Err(Error::NotFound)
    }

    /// Live radio (`filter[featured]=apple-music-live-radio`), the personal station
    /// (`filter[identity]=personal`), recently played stations, and station genres.
    fn radio(&self) -> Result<RadioHome> {
        Err(Error::Other("radio is not available".into()))
    }
    /// `GET /v1/catalog/{storefront}/stations/{id}`.
    fn station(&self, _id: &str) -> Result<Station> {
        Err(Error::NotFound)
    }
    /// `GET /v1/catalog/{storefront}/songs/{id}/station`.
    fn station_for_song(&self, _id: &str) -> Result<Station> {
        Err(Error::NotFound)
    }
    /// `GET /v1/catalog/{storefront}/artists/{id}/station`.
    fn station_for_artist(&self, _id: &str) -> Result<Station> {
        Err(Error::NotFound)
    }
    /// Create the continuous AutoPlay feed for the tail of the playback queue.
    fn autoplay_station(&self, _ids: &[String]) -> Result<String> {
        Err(Error::NotFound)
    }
    /// Top up the continuous queue without replacing the remaining picks.
    fn autoplay_tracks(&self, id: &str, offset: usize, limit: usize) -> Result<StationTracks> {
        let mut page = self.station_tracks(id, offset)?;
        if page.tracks.len() > limit {
            page.tracks.truncate(limit);
            page.has_more = true;
        }
        Ok(page)
    }
    /// The next songs for a track-format station.
    ///
    /// Apple's web player uses `POST /v1/me/stations/next-tracks/{id}` (no offset;
    /// each call is the next page). `offset` is only the mock's page index, so a
    /// refill can still walk a finite list. `has_more` means this page contained
    /// songs. A client that cannot fetch the page returns an error.
    fn station_tracks(&self, _id: &str, _offset: usize) -> Result<StationTracks> {
        Err(Error::Other("station tracks are not available".into()))
    }
    /// `POST /v1/me/library/playlists`. `description` is omitted when empty.
    /// Tracks are optional (`relationships.tracks`). The returned playlist's id
    /// is the one Apple assigned.
    ///
    /// <https://developer.apple.com/documentation/applemusicapi/create-a-new-library-playlist>
    fn create_library_playlist(
        &self,
        name: &str,
        description: Option<&str>,
        tracks: &[Track],
    ) -> Result<Playlist> {
        let _ = (name, description, tracks);
        Err(Error::Other(
            "this catalog cannot create library playlists".into(),
        ))
    }
    /// `POST /v1/me/library/playlists/{id}/tracks`. Append-only: Apple adds the
    /// tracks at the end and does not reorder.
    ///
    /// <https://developer.apple.com/documentation/applemusicapi/add-tracks-to-a-library-playlist>
    fn add_playlist_tracks(&self, id: &str, tracks: &[Track]) -> Result<()> {
        let _ = (id, tracks);
        Err(Error::Other(
            "this catalog cannot add tracks to a library playlist".into(),
        ))
    }
}

// ── Audio output & equalizer ─────────────────────────────────────────────────

/// Short labels for the 10 ISO octave equalizer bands (31.25 Hz – 16 kHz).
pub const EQ_BAND_LABELS: [&str; 10] = [
    "32", "64", "125", "250", "500", "1K", "2K", "4K", "8K", "16K",
];

/// What an [`AudioOutputDevice`] plays through, for its icon.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub enum OutputKind {
    #[default]
    Speaker,
    Headphones,
    /// HDMI or DisplayPort: a monitor or TV.
    Display,
    Usb,
    Bluetooth,
}

/// An audio output device reported by [`Playback`] (PipeWire/PulseAudio sink, etc.).
/// Backends list only devices that can play: an HDMI port without a display is left out.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct AudioOutputDevice {
    /// Pass to [`Playback::set_output_device`]; `""` there follows the system default.
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub detail: String,
    /// Where audio goes now: the chosen device, or the system default when none is chosen
    /// or the chosen one is unplugged.
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub kind: OutputKind,
    /// The system's current default output. Choosing it follows the system default.
    #[serde(default)]
    pub system_default: bool,
}

/// Apple Music's 10-band equalizer presets, plus `Custom` when bands are adjusted manually.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub enum EqualizerPreset {
    #[default]
    Flat,
    Acoustic,
    BassBooster,
    Classical,
    Dance,
    Electronic,
    HipHop,
    Jazz,
    Pop,
    RAndB,
    Rock,
    SpokenWord,
    VocalBooster,
    Custom,
}

impl EqualizerPreset {
    /// All built-in named presets, in Apple Music's order.
    pub const ALL: [EqualizerPreset; 13] = [
        EqualizerPreset::Flat,
        EqualizerPreset::Acoustic,
        EqualizerPreset::BassBooster,
        EqualizerPreset::Classical,
        EqualizerPreset::Dance,
        EqualizerPreset::Electronic,
        EqualizerPreset::HipHop,
        EqualizerPreset::Jazz,
        EqualizerPreset::Pop,
        EqualizerPreset::RAndB,
        EqualizerPreset::Rock,
        EqualizerPreset::SpokenWord,
        EqualizerPreset::VocalBooster,
    ];

    pub fn label(self) -> &'static str {
        match self {
            EqualizerPreset::Flat => "Flat",
            EqualizerPreset::Acoustic => "Acoustic",
            EqualizerPreset::BassBooster => "Bass Booster",
            EqualizerPreset::Classical => "Classical",
            EqualizerPreset::Dance => "Dance",
            EqualizerPreset::Electronic => "Electronic",
            EqualizerPreset::HipHop => "Hip-Hop",
            EqualizerPreset::Jazz => "Jazz",
            EqualizerPreset::Pop => "Pop",
            EqualizerPreset::RAndB => "R&B",
            EqualizerPreset::Rock => "Rock",
            EqualizerPreset::SpokenWord => "Spoken Word",
            EqualizerPreset::VocalBooster => "Vocal Booster",
            EqualizerPreset::Custom => "Custom",
        }
    }

    /// 10-band gains in dB (`[-12.0, +12.0]`) aligned to ISO octaves 32 Hz – 16 kHz.
    pub fn bands(self) -> [f32; 10] {
        match self {
            EqualizerPreset::Flat | EqualizerPreset::Custom => [0.0; 10],
            EqualizerPreset::Acoustic => [5.0, 5.0, 4.0, 1.0, 2.0, 2.0, 3.0, 4.0, 3.0, 2.0],
            EqualizerPreset::BassBooster => [5.0, 4.0, 3.0, 2.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            EqualizerPreset::Classical => [5.0, 4.0, 3.0, 2.5, -1.5, -1.5, 0.0, 2.0, 3.0, 4.0],
            EqualizerPreset::Dance => [4.0, 7.0, 5.0, 0.0, 2.0, 3.5, 5.0, 4.5, 3.5, 0.0],
            EqualizerPreset::Electronic => [4.5, 4.0, 1.5, 0.0, -2.0, 2.0, 1.0, 1.5, 4.0, 5.0],
            EqualizerPreset::HipHop => [5.0, 4.5, 1.5, 3.0, -1.0, -1.0, 1.5, -0.5, 2.0, 3.0],
            EqualizerPreset::Jazz => [4.0, 3.0, 1.5, 2.0, -1.5, -1.5, 0.0, 1.5, 3.0, 4.0],
            EqualizerPreset::Pop => [-1.5, -1.0, 0.0, 2.0, 4.0, 4.0, 2.0, 0.0, -1.5, -2.0],
            EqualizerPreset::RAndB => [3.0, 7.0, 6.0, 1.5, -2.0, -1.5, 2.0, 3.0, 3.5, 4.0],
            EqualizerPreset::Rock => [5.0, 4.0, 3.0, 1.5, -0.5, -1.0, 0.5, 2.5, 3.5, 4.5],
            EqualizerPreset::SpokenWord => [-3.0, -0.5, 0.0, 1.0, 3.5, 4.5, 5.0, 4.5, 2.5, 0.0],
            EqualizerPreset::VocalBooster => [-1.5, -3.0, -3.0, 1.5, 3.5, 3.5, 3.0, 1.5, 0.0, -1.5],
        }
    }
}

/// Persisted and live 10-band equalizer state.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct EqualizerSettings {
    pub enabled: bool,
    pub preset: EqualizerPreset,
    /// Preamp in dB (`[-12.0, +12.0]`).
    pub preamp: f32,
    /// 10 band gains in dB (`[-12.0, +12.0]`).
    pub bands: [f32; 10],
}

impl Default for EqualizerSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            preset: EqualizerPreset::Flat,
            preamp: 0.0,
            bands: [0.0; 10],
        }
    }
}

impl EqualizerSettings {
    pub fn apply_preset(&mut self, preset: EqualizerPreset) {
        self.preset = preset;
        if preset != EqualizerPreset::Custom {
            self.bands = preset.bands();
        }
    }
}

/// Lossless-capable playback. Implemented by `ev_apple_player::NativePlayback`.
pub trait Playback: Send + Sync {
    /// Opens a session for `track` and starts playing at `start_ms`.
    fn play(&self, track: &Track, pref: PlaybackPref, start_ms: u64) -> Result<StreamQuality>;
    fn pause(&self) -> Result<()>;
    fn resume(&self) -> Result<()>;
    fn stop(&self) -> Result<()>;
    fn seek(&self, position_ms: u64) -> Result<()>;
    /// 0–100.
    fn set_volume(&self, volume: u8) -> Result<()>;
    fn status(&self) -> Result<PlayerStatus>;
    /// Tell the playback backend what comes next so it can pre-warm (decrypt ahead) for gapless starts.
    fn prefetch(&self, upcoming: &[Track], pref: PlaybackPref) -> Result<()>;
    fn lossless_status(&self) -> Result<LosslessStatus>;
    fn drm_sign_in(&self, apple_id: &str, password: &str) -> Result<DrmAuthStep>;
    fn drm_submit_code(&self, code: &str) -> Result<DrmAuthStep>;
    /// Ask Apple for another verification code using the password the playback backend still holds.
    /// Never sends the password again, and the backend must not log or return it.
    fn drm_resend_code(&self) -> Result<DrmAuthStep> {
        Err(Error::Other(
            "this playback backend cannot request a new verification code".into(),
        ))
    }
    /// Abort a sign-in waiting for a verification code. Does not sign an existing session out.
    fn drm_cancel_sign_in(&self) -> Result<()> {
        Ok(())
    }
    fn drm_sign_out(&self) -> Result<()>;
    /// The signed-in DRM account's Media-User-Token and storefront, so the library can use the
    /// same sign-in. `Error::Unauthorized` when no DRM account is signed in.
    fn drm_account(&self) -> Result<DrmAccount> {
        Err(Error::Other(
            "this playback backend has no DRM account".into(),
        ))
    }
    /// Hand the web credentials to the playback backend (it needs both tokens to open sessions).
    fn set_credentials(&self, creds: &Credentials) -> Result<()>;
    /// Available audio output devices (PipeWire/PulseAudio sinks, etc.).
    fn output_devices(&self) -> Result<Vec<AudioOutputDevice>> {
        Ok(Vec::new())
    }
    /// Switches live audio output to `device_id` (empty string = system default).
    fn set_output_device(&self, _device_id: &str) -> Result<()> {
        Err(Error::Other("audio output selection unavailable".into()))
    }
    /// Applies or disables the live 10-band equalizer.
    fn set_equalizer(&self, _eq: &EqualizerSettings) -> Result<()> {
        Err(Error::Other("equalizer unavailable".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_labels_follow_apple_dates() {
        assert_eq!(
            format_release_date("2001-03-12").as_deref(),
            Some("March 12, 2001")
        );
        assert_eq!(
            format_release_date(" 2014-06-02T00:00:00Z ").as_deref(),
            Some("June 2, 2014")
        );
        assert_eq!(
            format_release_date("2001-03").as_deref(),
            Some("March 2001")
        );
        assert_eq!(format_release_date("2001").as_deref(), Some("2001"));
        assert_eq!(format_release_date("2001-13-01"), None);
        assert_eq!(format_release_date("nope"), None);
        assert_eq!(
            format_release_date_short("2027-01-22T00:00:00Z").as_deref(),
            Some("Jan 22")
        );
        assert_eq!(format_release_date_short("2027-09").as_deref(), Some("Sep"));
        assert_eq!(format_release_date_short("2027").as_deref(), Some("2027"));
        assert_eq!(format_release_date_short("2027-13-01"), None);

        let dated = Album {
            release_date: Some("2001-03-12".into()),
            release_year: Some(2001),
            ..Album::default()
        };
        assert_eq!(dated.release_label().as_deref(), Some("March 12, 2001"));
        let year_only = Album {
            release_year: Some(1999),
            ..Album::default()
        };
        assert_eq!(year_only.release_label().as_deref(), Some("1999"));
        assert!(!dated.explicit);
    }

    #[test]
    fn artwork_url_expands_all_placeholders_in_one_pass() {
        let art = Artwork {
            url_template: "https://example.test/art/{w}x{h}{c}.{f}".into(),
            ..Default::default()
        };
        assert_eq!(art.url(512), "https://example.test/art/512x512bb.jpg");

        let bare = Artwork {
            url_template: "{w}".into(),
            ..Default::default()
        };
        assert_eq!(bare.url(64), "64");

        let unknown = Artwork {
            url_template: "https://example.test/café/{x}/{w}x{h}".into(),
            ..Default::default()
        };
        assert_eq!(unknown.url(100), "https://example.test/café/{x}/100x100");

        let empty = Artwork::default();
        assert_eq!(empty.url(300), "");
    }

    #[test]
    fn stream_quality_label_formats_lossless_and_lossy() {
        let hi_res = StreamQuality {
            codec: "alac".into(),
            sample_rate: Some(192_000),
            bit_depth: Some(24),
            bitrate_kbps: None,
            channels: Some(2),
            spatial: false,
        };
        assert_eq!(hi_res.label(), "24-bit/192 kHz ALAC");

        let cd = StreamQuality {
            codec: "alac".into(),
            sample_rate: Some(44_100),
            bit_depth: Some(16),
            bitrate_kbps: None,
            channels: Some(2),
            spatial: false,
        };
        assert_eq!(cd.label(), "16-bit/44.1 kHz ALAC");

        let aac = StreamQuality {
            codec: "aac".into(),
            sample_rate: None,
            bit_depth: None,
            bitrate_kbps: Some(256),
            channels: None,
            spatial: false,
        };
        assert_eq!(aac.label(), "256 kbps AAC");

        let atmos = StreamQuality {
            codec: "atmos".into(),
            channels: Some(2),
            ..Default::default()
        };
        assert!(atmos.is_atmos());
        assert_eq!(atmos.label(), "Dolby Atmos");
        assert_eq!(atmos.channels_label(), Some("Atmos → Stereo"));
        let atmos_spatial = StreamQuality {
            codec: "atmos".into(),
            channels: Some(2),
            spatial: true,
            ..Default::default()
        };
        assert_eq!(atmos_spatial.label(), "Dolby Atmos Spatial");
        assert_eq!(atmos_spatial.channels_label(), Some("7.1.4 → Binaural"));
        let atmos_51 = StreamQuality {
            codec: "atmos".into(),
            channels: Some(6),
            ..Default::default()
        };
        assert_eq!(atmos_51.channels_label(), Some("5.1"));
        assert_eq!(atmos_51.label(), "Dolby Atmos 5.1");
        let atmos_71 = StreamQuality {
            codec: "ec-3".into(),
            channels: Some(8),
            ..Default::default()
        };
        assert!(atmos_71.is_atmos());
        assert_eq!(atmos_71.label(), "Dolby Atmos 7.1");
    }
}
