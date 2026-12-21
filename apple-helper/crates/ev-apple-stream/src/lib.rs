//! Native Apple Music lossless streaming.
//!
//! ```text
//! catalog (enhancedHls URL) → master playlist (ALAC variant) → media playlist
//!   (one byte-ranged fMP4 + skd:// key per segment) → HTTP download
//!   → fMP4 fragments → CBCS sample decryption (FairPlay) → ALAC packets
//! ```
//!
//! Decryption is behind [`SampleDecryptor`], so this crate stays safe Rust and
//! tests can use a software AES-CBC key. `ev-apple-fairplay` provides the real one.
#![forbid(unsafe_code)]

pub mod cache;
pub mod catalog;
pub mod cbcs;
pub mod downloads;
pub mod fmp4;
pub mod hls;
pub mod library;
mod media;
pub mod meter;
pub mod stream;

pub use cbcs::SampleDecryptor;
/// The HTTP agent type [`agent`] returns, so callers need no direct ureq dependency.
pub use ureq::Agent;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("network: {0}")]
    Http(String),
    #[error("HTTP {0}")]
    Status(u16),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("playlist: {0}")]
    Playlist(String),
    #[error("mp4: {0}")]
    Mp4(String),
    #[error("decrypt: {0}")]
    Decrypt(String),
    /// The FairPlay key context was freed by a lease refresh; reopen the key and retry.
    #[error("FairPlay key context is stale")]
    StaleKey,
    #[error("{}", ev_apple_core::downloads::KEY_MESSAGE)]
    DownloadKey,
    #[error("catalog: {0}")]
    Catalog(String),
    /// No playable catalog song in this storefront, regardless of audio format.
    #[error("song unavailable: {0}")]
    SongUnavailable(String),
    #[error("not available: {0}")]
    Unavailable(String),
}

impl From<ureq::Error> for Error {
    fn from(e: ureq::Error) -> Self {
        match e {
            ureq::Error::StatusCode(status) => Error::Status(status),
            _ => Error::Http("request could not be completed".into()),
        }
    }
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    /// The CDN rejected a signed URL. The download worker reports its status
    /// through the MP4 reader's io::Read boundary, while seeks fetch init directly.
    pub fn is_url_rejected(&self) -> bool {
        let error = match self {
            Self::Io(e) => e.get_ref().and_then(|e| e.downcast_ref::<Self>()),
            e => Some(e),
        };
        matches!(error, Some(Self::Status(401 | 403 | 410)))
    }

    /// A dropped or stalled connection, or a server hiccup: worth asking again.
    fn is_transient(&self) -> bool {
        matches!(self, Error::Http(_) | Error::Io(_))
            || matches!(self, Error::Status(s) if *s == 429 || *s >= 500)
    }
}

/// Pauses before the second and third try of a small GET.
const RETRY_DELAYS: [std::time::Duration; 2] = [
    std::time::Duration::from_millis(300),
    std::time::Duration::from_millis(1200),
];

/// Runs a small idempotent request (catalog, playlist, init section) up to three
/// times when the connection drops. Media bodies resume on their own in [`stream`].
pub(crate) fn retry<T>(what: &str, mut f: impl FnMut() -> Result<T>) -> Result<T> {
    let mut delays = RETRY_DELAYS.iter();
    loop {
        match f() {
            Err(e) if e.is_transient() => match delays.next() {
                Some(delay) => {
                    log::warn!("{what} failed ({e}), retrying");
                    std::thread::sleep(*delay);
                }
                None => return Err(e),
            },
            other => return other,
        }
    }
}

/// Blocking HTTPS agent shared by catalog, playlist and media downloads.
/// No global timeout: media bodies stream for minutes. Each socket read has
/// its own deadline so a stalled body can be retried from the last byte read.
pub fn agent() -> ureq::Agent {
    use std::time::Duration;
    ureq::Agent::config_builder()
        .ip_family(ureq::config::IpFamily::Ipv4Only)
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_recv_response(Some(Duration::from_secs(15)))
        .timeout_per_read(Some(Duration::from_secs(12)))
        .max_idle_connections_per_host(6)
        .max_idle_age(Duration::from_secs(90))
        .https_only(true)
        .http_status_as_error(false)
        .build()
        .into()
}
