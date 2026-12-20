//! One readable range of a media asset, from a pin, the cache or the CDN.

use std::{
    fs::File,
    io::{self, Cursor, Read, Seek, SeekFrom},
};

use crate::{
    Error, Result,
    cache::{Asset, Writer},
    hls::CbcsMedia,
};

#[derive(Clone)]
pub(crate) struct Source {
    url: String,
    asset: Option<Asset>,
    minimum: u64,
}

impl Source {
    pub fn new(url: String, minimum: u64, cache: bool) -> Result<Self> {
        let parsed =
            url::Url::parse(&url).map_err(|_| Error::Playlist("invalid media URL".into()))?;
        if !matches!(parsed.scheme(), "http" | "https" | "file") {
            return Err(Error::Playlist("invalid media URL scheme".into()));
        }
        let asset = (cache && parsed.scheme() != "file")
            .then(|| Asset::system(&url, minimum))
            .flatten();
        Ok(Self {
            url,
            asset,
            minimum,
        })
    }

    pub fn media(media: &CbcsMedia) -> Result<Self> {
        Self::new(
            media.file_url.clone(),
            expected_minimum(media)?,
            media.key_uris.iter().any(|key| key.starts_with("skd://")),
        )
    }

    /// Whether the bytes at `at` are on disk: pinned, or in the media cache.
    pub fn is_stored_at(&self, at: u64) -> bool {
        self.url.starts_with("file:") || self.asset.as_ref().is_some_and(|asset| asset.has_span(at))
    }

    #[cfg(test)]
    pub fn with_asset(mut self, asset: Asset) -> Self {
        self.asset = Some(asset);
        self
    }

    pub fn open(&self, agent: &ureq::Agent, at: u64, stop: Option<u64>) -> Result<Piece> {
        self.open_piece(agent, at, stop, false, false, false)
    }

    pub fn refresh_file_url(&mut self, url: String) {
        if crate::cache::asset_url(&self.url) != crate::cache::asset_url(&url)
            && let Some(asset) = &self.asset
        {
            asset.discard();
            self.asset = asset.for_url(&url);
        }
        self.url = url;
    }

    pub fn open_file_range(
        &self,
        agent: &ureq::Agent,
        at: u64,
        stop: u64,
        sequential: bool,
        refreshed: bool,
    ) -> Result<Piece> {
        self.open_piece(agent, at, Some(stop), true, sequential, refreshed)
    }

    fn open_piece(
        &self,
        agent: &ureq::Agent,
        at: u64,
        stop: Option<u64>,
        plain_file: bool,
        sequential: bool,
        refreshed: bool,
    ) -> Result<Piece> {
        if self.url.starts_with("file:") {
            let path = url::Url::parse(&self.url)
                .ok()
                .and_then(|url| url.to_file_path().ok())
                .ok_or_else(|| Error::Playlist("invalid downloaded media path".into()))?;
            let mut file = File::open(path)?;
            let total = file.metadata()?.len();
            if total < self.minimum || at > total {
                return Err(invalid("truncated downloaded media"));
            }
            file.seek(SeekFrom::Start(at))?;
            let end = stop.map_or(total, |end| end.min(total));
            return Ok(Piece::new(
                file.take(end - at),
                at,
                Some(end),
                Some(total),
                None,
            ));
        }

        let hit = self
            .asset
            .as_ref()
            .map_or_else(Default::default, |a| a.lookup(at));
        // A new signature needs a network response to verify the file length.
        if !refreshed && let Some((bytes, skip)) = hit.bytes {
            let avail = at + (bytes.len() - skip) as u64;
            let end = stop.map_or(avail, |end| end.min(avail));
            let mut cursor = Cursor::new(bytes);
            cursor.set_position(skip as u64);
            return Ok(Piece::new(
                cursor.take(end - at),
                at,
                Some(end),
                hit.total,
                None,
            ));
        }
        if !refreshed && hit.total == Some(at) {
            return Ok(Piece::new(io::empty(), at, Some(at), hit.total, None));
        }

        let stop = match (stop, hit.next) {
            (Some(stop), Some(next)) => Some(stop.min(next)),
            (stop, None) | (None, stop) => stop,
        };
        let mut request = agent.get(&self.url).header("Accept-Encoding", "identity");
        if plain_file {
            request = request.header("User-Agent", crate::catalog::USER_AGENT);
        }
        if !sequential {
            if let Some(end) = stop {
                request = request.header("Range", format!("bytes={at}-{}", end - 1));
            } else if at > 0 {
                request = request.header("Range", format!("bytes={at}-"));
            }
        }
        let response = request.call()?;
        let headers = response.headers();
        let length = headers
            .get("content-length")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u64>().ok());
        let status = response.status().as_u16();
        let (end, total) = match status {
            200 if plain_file || at == 0 => (length, length),
            206 => {
                let invalid_range = |msg| {
                    if plain_file {
                        Error::Io(io::Error::new(io::ErrorKind::InvalidData, msg))
                    } else {
                        invalid(msg)
                    }
                };
                let range = headers
                    .get("content-range")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or_default();
                let (_, end, total) = content_range(range)
                    .filter(|&(start, end, _)| start == at && stop.is_none_or(|stop| end <= stop))
                    .ok_or_else(|| invalid_range("server returned an invalid byte range"))?;
                if length.is_some_and(|len| len != end - at) {
                    return Err(invalid_range("content length and byte range disagree"));
                }
                (Some(end), total)
            }
            status => return Err(Error::Status(status)),
        };
        let truncated = total.is_some_and(|total| total < self.minimum);
        if truncated
            || hit
                .total
                .zip(total)
                .is_some_and(|(known, actual)| known != actual)
        {
            if let Some(asset) = &self.asset {
                asset.discard();
            }
            if !refreshed || truncated {
                return Err(invalid(
                    "media length changed or is shorter than its playlist",
                ));
            }
        }
        // A full response always starts at zero, even after a nonzero seek.
        let whole_file = plain_file && status == 200;
        let at = if whole_file { 0 } else { at };
        let writer = self
            .asset
            .as_ref()
            .filter(|a| a.enabled())
            .zip(total)
            .map(|(a, total)| a.writer(at, total));
        let reader = response.into_body().into_reader();
        if whole_file {
            let mut piece = Piece::new(reader, at, end, total, writer).over_network();
            piece.whole_file = true;
            return Ok(piece);
        }
        let end = match (stop, end) {
            (Some(stop), Some(end)) => Some(stop.min(end)),
            (stop, end) => stop.or(end),
        };
        if status == 200
            && let Some(end) = stop.and(end)
        {
            Ok(Piece::new(reader.take(end - at), at, Some(end), total, writer).over_network())
        } else {
            Ok(Piece::new(reader, at, end, total, writer).over_network())
        }
    }
}

pub(crate) fn expected_minimum(media: &CbcsMedia) -> Result<u64> {
    media
        .ranges
        .iter()
        .copied()
        .chain(media.init_range)
        .try_fold(0, |max, (at, len)| {
            let end = at
                .checked_add(len)
                .ok_or_else(|| invalid("byte range overflows"))?;
            Ok(max.max(end))
        })
}

fn invalid(message: &str) -> Error {
    Error::Http(message.into())
}

fn content_range(range: &str) -> Option<(u64, u64, Option<u64>)> {
    let (range, total) = range.strip_prefix("bytes ")?.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    let start = start.parse().ok()?;
    let end = end.parse::<u64>().ok()?.checked_add(1)?;
    let total = if total == "*" {
        None
    } else {
        Some(total.parse().ok()?)
    };
    (start < end && total.is_none_or(|total| end <= total)).then_some((start, end, total))
}

pub(crate) struct Piece {
    reader: Box<dyn Read + Send + Sync>,
    at: u64,
    end: Option<u64>,
    pub total: Option<u64>,
    writer: Option<Writer>,
    network: bool,
    pub whole_file: bool,
}

impl Piece {
    fn new(
        reader: impl Read + Send + Sync + 'static,
        at: u64,
        end: Option<u64>,
        total: Option<u64>,
        writer: Option<Writer>,
    ) -> Self {
        Self {
            reader: Box::new(reader),
            at,
            end,
            total,
            writer,
            network: false,
            whole_file: false,
        }
    }

    fn over_network(mut self) -> Self {
        self.network = true;
        self
    }

    /// Whether the bytes come from the network, not a pin or the cache.
    pub fn is_network(&self) -> bool {
        self.network
    }

    pub fn position(&self) -> u64 {
        self.at
    }

    pub fn flush_cache(&mut self) {
        if let Some(writer) = &mut self.writer {
            writer.flush();
        }
    }

    pub fn is_last(&self) -> bool {
        match self.total {
            Some(total) => self.at == total,
            None => true,
        }
    }
}

impl Read for Piece {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if out.is_empty() {
            return Ok(0);
        }
        let n = self.reader.read(out)?;
        let next = self
            .at
            .checked_add(n as u64)
            .ok_or_else(|| io::Error::other("media offset overflows"))?;
        if let Some(end) = self.end {
            if n == 0 && self.at != end {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            if next > end {
                return Err(io::Error::other("response body exceeds its byte range"));
            }
        }
        if let Some(writer) = &mut self.writer {
            writer.save(&out[..n]);
        }
        self.at = next;
        Ok(n)
    }
}
