//! Playback of plain files in iCloud Music Library.

use crate::{
    Error, Result,
    catalog::{Song, USER_AGENT, header_safe},
    media::{Piece, Source},
    stream::{Selected, Track},
};
use serde_json::{Value, json};
use std::io::{self, Read, Seek, SeekFrom};

const PLAYBACK_URL: &str = "https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/webPlayback";
const MAX_BODY_BYTES: u64 = 4 << 20;
/// Long mixes are large, but nothing bigger than this is a song.
const MAX_FILE_BYTES: u64 = 2 << 30;
// Bound any response we have in flight when the demuxer seeks to another byte range.
const RANGE_BYTES: u64 = 256 << 10;
const ATTEMPTS: u32 = 3;

/// Whether `id` is a library song id (`i.…`) instead of a numeric catalog id.
pub fn is_library_id(id: &str) -> bool {
    id.len() <= 64
        && id
            .strip_prefix("i.")
            .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// Asks Apple for the file behind library song `id`. The track has no duration: the caller
/// knows it from the library.
pub fn resolve(
    agent: &ureq::Agent,
    developer_token: &str,
    media_user_token: &str,
    id: &str,
) -> Result<Track> {
    let url = crate::retry("library song request", || {
        lookup_url(agent, developer_token, media_user_token, id)
    })?;
    Ok(track(id, url))
}

/// Perform one webPlayback lookup, including when a signed file URL expires.
pub fn lookup_url(
    agent: &ureq::Agent,
    developer_token: &str,
    media_user_token: &str,
    id: &str,
) -> Result<String> {
    if !is_library_id(id) {
        return Err(Error::Catalog("invalid library song id".into()));
    }
    if developer_token.is_empty() || !header_safe(developer_token) {
        return Err(Error::Catalog("invalid developer token".into()));
    }
    if media_user_token.is_empty() || !header_safe(media_user_token) {
        return Err(Error::Catalog("invalid media-user-token".into()));
    }
    // Request shape from vibez's FetchLibraryAssetURL (MIT).
    let request = json!({ "universalLibraryId": id, "isLibrary": true }).to_string();
    let body = {
        let mut response = agent
            .post(PLAYBACK_URL)
            .header("Authorization", &format!("Bearer {developer_token}"))
            .header("X-Apple-Music-User-Token", media_user_token)
            .header("Origin", "https://music.apple.com")
            .header("Referer", "https://music.apple.com/")
            .header("User-Agent", USER_AGENT)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .send(request.as_str())?;
        match response.status().as_u16() {
            200 => response
                .body_mut()
                .with_config()
                .limit(MAX_BODY_BYTES)
                .read_to_vec()?,
            status => return Err(Error::Status(status)),
        }
    };
    parse_asset(id, &body)
}

/// The file's URL in a `webPlayback` answer.
fn parse_asset(id: &str, body: &[u8]) -> Result<String> {
    let json: Value =
        serde_json::from_slice(body).map_err(|_| Error::Catalog("invalid JSON response".into()))?;
    let url = json
        .pointer("/songList/0/assets/0/URL")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            let why = ["customerMessage", "failureType"]
                .iter()
                .find_map(|key| json.get(key)?.as_str())
                .unwrap_or("Apple returned no file");
            Error::Unavailable(format!("library song {id} ({why})"))
        })?;
    match url::Url::parse(url) {
        Ok(parsed) if parsed.scheme() == "https" => Ok(url.to_owned()),
        _ => Err(Error::Unavailable(format!("library song {id}"))),
    }
}

/// A [`Track`] for a plain file. What it is encoded as is only known once it is opened.
fn track(id: &str, url: String) -> Track {
    Track {
        song: Song {
            id: id.to_owned(),
            name: String::new(),
            artist: String::new(),
            album: String::new(),
            duration_ms: 0,
            enhanced_hls: None,
            audio_traits: Vec::new(),
        },
        variant: Selected::File { url },
        media: None,
        aac: None,
    }
}

type Refresh = Box<dyn Fn(&ureq::Agent) -> Result<String> + Send + Sync>;

/// A seekable view of a plain CDN file backed by the shared sparse media cache.
/// Keep a full response open across seeks when the CDN ignores Range. Reads
/// behind its cursor come from the cache, forward seeks fill the missing bytes.
pub struct LibraryReader {
    source: Source,
    agent: ureq::Agent,
    piece: Option<Piece>,
    whole: Option<Piece>,
    sequential: bool,
    refresh: Option<Refresh>,
    cancelled: Box<dyn Fn() -> bool + Send + Sync>,
    len: u64,
    at: u64,
}

impl LibraryReader {
    pub fn open(
        agent: ureq::Agent,
        track: &Track,
        cancelled: impl Fn() -> bool + Send + Sync + 'static,
    ) -> Result<Self> {
        let source = Self::source(track)?;
        Self::from_source(agent, source, Box::new(cancelled), None)
    }

    /// Open a signed upload. The callback receives the original library song ID.
    pub fn open_with_refresh(
        agent: ureq::Agent,
        track: &Track,
        cancelled: impl Fn() -> bool + Send + Sync + 'static,
        refresh: impl Fn(&ureq::Agent, &str) -> Result<String> + Send + Sync + 'static,
    ) -> Result<Self> {
        let source = Self::source(track)?;
        let id = track.song.id.clone();
        Self::from_source(
            agent,
            source,
            Box::new(cancelled),
            Some(Box::new(move |agent| refresh(agent, &id))),
        )
    }

    fn source(track: &Track) -> Result<Source> {
        let Selected::File { url } = &track.variant else {
            return Err(Error::Unavailable("expected a library file".into()));
        };
        Source::new(url.clone(), 1, true)
    }

    fn from_source(
        agent: ureq::Agent,
        source: Source,
        cancelled: Box<dyn Fn() -> bool + Send + Sync>,
        refresh: Option<Refresh>,
    ) -> Result<Self> {
        let mut reader = Self {
            source,
            agent,
            piece: None,
            whole: None,
            sequential: false,
            refresh,
            cancelled,
            len: 0,
            at: 0,
        };
        let mut failures = 0;
        let mut refreshed = false;
        loop {
            check_cancelled(&*reader.cancelled)?;
            match reader.next_piece(&mut refreshed) {
                Ok(()) => return Ok(reader),
                Err(e) if !refreshed && retryable_range(&e) && failures + 1 < ATTEMPTS => {
                    std::thread::sleep(crate::RETRY_DELAYS[failures as usize]);
                    failures += 1;
                }
                Err(e) => return Err(e),
            }
        }
    }

    pub fn file_len(&self) -> u64 {
        self.len
    }

    fn install(&mut self, piece: Piece) {
        if piece.whole_file {
            self.sequential = true;
            self.whole = Some(piece);
        } else {
            self.piece = Some(piece);
        }
    }

    fn read_piece(&mut self, out: &mut [u8], refreshed: &mut bool) -> io::Result<usize> {
        if self.piece.is_none() && self.whole.as_ref().is_none_or(|p| p.position() > self.at) {
            self.next_piece(refreshed).map_err(io::Error::other)?;
        }
        if let Some(piece) = &mut self.piece {
            return piece.read(out);
        }
        let whole = self.whole.as_mut().expect("installed a full response");
        if whole.position() < self.at {
            let mut buf = [0; 32 << 10];
            while whole.position() < self.at {
                check_cancelled(&*self.cancelled)?;
                let n = (self.at - whole.position()).min(buf.len() as u64) as usize;
                whole.read_exact(&mut buf[..n])?;
            }
        }
        whole.read(out)
    }

    fn next_piece(&mut self, refreshed: &mut bool) -> Result<()> {
        let stop = if self.len == 0 {
            RANGE_BYTES
        } else {
            (self.at + RANGE_BYTES).min(self.len)
        };
        let open = |source: &Source, fresh| {
            source.open_file_range(&self.agent, self.at, stop, self.sequential, fresh)
        };
        let piece = match open(&self.source, false) {
            Err(error)
                if error.is_url_rejected()
                    && !*refreshed
                    && let Some(refresh) = &self.refresh =>
            {
                *refreshed = true;
                check_cancelled(&*self.cancelled)?;
                let url = refresh(&self.agent)?;
                check_cancelled(&*self.cancelled)?;
                self.whole = None;
                self.source.refresh_file_url(url);
                open(&self.source, true)?
            }
            result => result?,
        };
        let len = piece
            .total
            .filter(|len| (1..=MAX_FILE_BYTES).contains(len))
            .ok_or_else(|| Error::Unavailable("library file has no usable byte length".into()))?;
        if self.at >= len || (self.len != 0 && self.len != len && !*refreshed) {
            return Err(
                io::Error::new(io::ErrorKind::InvalidData, "library file length changed").into(),
            );
        }
        self.len = len;
        self.install(piece);
        Ok(())
    }
}

fn check_cancelled(cancelled: &dyn Fn() -> bool) -> io::Result<()> {
    if cancelled() {
        return Err(io::Error::other("library file read cancelled"));
    }
    Ok(())
}

impl Read for LibraryReader {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if out.is_empty() || self.at >= self.len {
            return Ok(0);
        }
        let mut failures = 0;
        let mut refreshed = false;
        loop {
            check_cancelled(&*self.cancelled)?;
            match self.read_piece(out, &mut refreshed) {
                Ok(0) => self.piece = None,
                Ok(n) => {
                    self.at += n as u64;
                    return Ok(n);
                }
                Err(e) => {
                    self.piece = None;
                    self.whole = None;
                    failures += 1;
                    let retry = e
                        .get_ref()
                        .and_then(|e| e.downcast_ref::<Error>())
                        .map_or(e.kind() != io::ErrorKind::InvalidData, retryable_range);
                    if refreshed || !retry || failures == ATTEMPTS {
                        // A truncated response is a network error, not the EOF that
                        // the file demuxer should interpret as natural completion.
                        return Err(if e.kind() == io::ErrorKind::UnexpectedEof {
                            io::Error::other(e)
                        } else {
                            e
                        });
                    }
                }
            }
        }
    }
}

fn retryable_range(error: &Error) -> bool {
    matches!(error, Error::Http(_) | Error::Status(429 | 500..=599))
}

impl Seek for LibraryReader {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let at = match to {
            SeekFrom::Start(at) => Some(at),
            SeekFrom::End(by) => self.len.checked_add_signed(by),
            SeekFrom::Current(by) => self.at.checked_add_signed(by),
        }
        .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        if self.at != at {
            self.piece = None;
            if let Some(whole) = &mut self.whole
                && at < whole.position()
            {
                whole.flush_cache();
            }
            self.at = at;
        }
        Ok(self.at)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_library_ids_from_catalog_ids() {
        assert!(is_library_id("i.AbCd1234EfGh"));
        for id in ["1450030121", "i.", "", "i.a/b", "i.a?b", "p.abc", "pl.abc"] {
            assert!(!is_library_id(id), "{id}");
        }
    }

    #[test]
    fn unmatched_upload_reaches_library_auth_before_catalog_validation() {
        let result = Track::resolve(
            &ureq::Agent::new_with_defaults(),
            "dev",
            "",
            "us",
            "i.upload",
            crate::stream::Want::Aac,
        );
        assert!(
            matches!(result, Err(Error::Catalog(reason)) if reason == "invalid media-user-token")
        );
    }

    #[test]
    fn finds_the_file_in_the_answer() {
        let body = br#"{"songList":[{"songId":"-1","assets":[{"URL":"https://a.test/f?x=1"}]}]}"#;
        let found = track("i.a", parse_asset("i.a", body).unwrap());
        assert_eq!(found.variant.url(), "https://a.test/f?x=1");
        assert!(found.is_library_file());
        assert!(!found.is_downloaded());
    }

    #[test]
    fn answers_without_a_usable_file_are_unavailable() {
        for body in [
            r#"{}"#,
            r#"{"songList":[]}"#,
            r#"{"songList":[{"assets":[]}]}"#,
            r#"{"failureType":"3077","customerMessage":"no"}"#,
            r#"{"songList":[{"assets":[{"URL":"http://a.test/f"}]}]}"#,
            r#"{"songList":[{"assets":[{"URL":"file:///etc/passwd"}]}]}"#,
        ] {
            assert!(
                matches!(
                    parse_asset("i.a", body.as_bytes()),
                    Err(Error::Unavailable(_))
                ),
                "{body}"
            );
        }
    }

    fn server(replies: Vec<(String, String)>) -> (String, std::thread::JoinHandle<()>) {
        server_paths(
            replies
                .into_iter()
                .map(|(range, reply)| ("/plain", range, reply))
                .collect(),
        )
    }

    fn server_paths(
        replies: Vec<(&'static str, String, String)>,
    ) -> (String, std::thread::JoinHandle<()>) {
        use std::{
            io::{BufRead, BufReader, Write},
            net::TcpListener,
            thread,
            time::{Duration, Instant},
        };

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let url = format!("http://{}/plain", listener.local_addr().unwrap());
        let worker = thread::spawn(move || {
            for (path, range, reply) in replies {
                let start = Instant::now();
                let mut socket = loop {
                    match listener.accept() {
                        Ok((socket, _)) => break socket,
                        Err(e)
                            if e.kind() == io::ErrorKind::WouldBlock
                                && start.elapsed() < Duration::from_secs(3) =>
                        {
                            thread::sleep(Duration::from_millis(1));
                        }
                        Err(e) => panic!("{e}"),
                    }
                };
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let headers: Vec<_> = BufReader::new(&socket)
                    .lines()
                    .map(|line| line.unwrap().to_ascii_lowercase())
                    .take_while(|line| !line.is_empty())
                    .collect();
                assert_eq!(headers[0], format!("get {path} http/1.1"));
                if range.is_empty() {
                    assert!(!headers.iter().any(|h| h.starts_with("range:")));
                } else {
                    assert!(
                        headers.contains(&format!("range: bytes={range}")),
                        "{headers:?}"
                    );
                }
                socket.write_all(reply.as_bytes()).unwrap();
            }
        });
        (url, worker)
    }

    fn rejection(status: u16) -> String {
        format!("HTTP/1.1 {status} Expired\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
    }

    fn partial(range: &str, total: u64, body: &str) -> String {
        format!(
            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {range}/{total}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    fn open_test(source: Source, refresh: Option<Refresh>) -> Result<LibraryReader> {
        LibraryReader::from_source(
            ureq::Agent::new_with_defaults(),
            source,
            Box::new(|| false),
            refresh,
        )
    }

    #[test]
    fn expired_range_resumes_at_the_hole_and_checks_asset_identity() {
        for (path, len, keep_head) in [
            ("/plain?sig=new", 12, true),
            ("/plain?sig=new", 16, false),
            ("/plain?version=2", 12, false),
        ] {
            let (url, worker) = server_paths(vec![
                (
                    "/plain?sig=old",
                    format!("0-{}", RANGE_BYTES - 1),
                    partial("0-3", 12, "head"),
                ),
                ("/plain?sig=old", "8-11".into(), rejection(403)),
                (path, "8-11".into(), partial("8-11", len, "tail")),
            ]);
            let old = format!("{url}?sig=old");
            let new = url.replace("/plain", path);
            let dir = tempfile::tempdir().unwrap();
            let asset = crate::cache::Asset::in_dir(dir.path().into(), &old, 1);
            let fresh = asset.for_url(&new).unwrap();
            let source = Source::new(old, 1, false)
                .unwrap()
                .with_asset(asset.clone());
            let mut reader = open_test(source, Some(Box::new(move |_| Ok(new.clone())))).unwrap();
            let mut bytes = [0; 4];
            reader.read_exact(&mut bytes).unwrap();
            assert_eq!(&bytes, b"head");
            reader.seek(SeekFrom::Start(8)).unwrap();
            reader.read_exact(&mut bytes).unwrap();
            assert_eq!(&bytes, b"tail");
            assert_eq!(reader.file_len(), len);
            drop(reader);
            worker.join().unwrap();
            assert_eq!(asset.lookup(0).bytes.is_some(), keep_head);
            assert_eq!(fresh.lookup(8).bytes, Some((b"tail".to_vec(), 0)));
        }
    }

    #[test]
    fn a_rejected_replacement_is_final() {
        for status in [401, 403, 410] {
            let head = format!("0-{}", RANGE_BYTES - 1);
            let (url, worker) = server_paths(vec![
                ("/plain?sig=old", head.clone(), rejection(status)),
                ("/plain?sig=new", head, rejection(403)),
            ]);
            let track = track("i.Original", format!("{url}?sig=old"));
            let called = std::sync::atomic::AtomicBool::new(false);
            let result = LibraryReader::open_with_refresh(
                ureq::Agent::new_with_defaults(),
                &track,
                || false,
                move |_, id| {
                    assert_eq!(id, "i.Original");
                    assert!(!called.swap(true, std::sync::atomic::Ordering::Relaxed));
                    Ok(format!("{url}?sig=new"))
                },
            );
            assert!(matches!(result, Err(Error::Status(403))));
            worker.join().unwrap();
        }
    }

    fn full_response(body: &str) -> String {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    #[test]
    fn full_body_streams_through_forward_and_backward_seeks() {
        let body = format!(
            "head{}mdat{}moov",
            "a".repeat(RANGE_BYTES as usize),
            "b".repeat(123)
        );
        let (url, worker) = server(vec![(
            format!("0-{}", RANGE_BYTES - 1),
            full_response(&body),
        )]);
        let dir = tempfile::tempdir().unwrap();
        let asset = crate::cache::Asset::in_dir(dir.path().into(), &url, 1);
        let source = Source::new(url, 1, false)
            .unwrap()
            .with_asset(asset.clone());
        let mut reader = open_test(source, None).unwrap();
        assert_eq!(reader.file_len(), body.len() as u64);
        let mut bytes = [0; 4];
        for (pos, want) in [
            (SeekFrom::Start(0), b"head"),
            (SeekFrom::Start(RANGE_BYTES + 4), b"mdat"),
            (SeekFrom::Start(0), b"head"),
            (SeekFrom::End(-4), b"moov"),
            (SeekFrom::Start(RANGE_BYTES), b"aaaa"),
        ] {
            reader.seek(pos).unwrap();
            reader.read_exact(&mut bytes).unwrap();
            assert_eq!(&bytes, want);
        }
        worker.join().unwrap();
        assert_eq!(asset.trim(u64::MAX).unwrap(), body.len() as u64);
    }

    #[test]
    fn uncached_rewind_does_not_request_ranges_again() {
        let (url, worker) = server(vec![
            (format!("0-{}", RANGE_BYTES - 1), full_response("headtail")),
            (String::new(), full_response("headtail")),
        ]);
        let mut reader = open_test(Source::new(url, 1, false).unwrap(), None).unwrap();
        let mut bytes = [0; 4];
        reader.seek(SeekFrom::End(-4)).unwrap();
        reader.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"tail");
        reader.rewind().unwrap();
        reader.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"head");
        worker.join().unwrap();
    }

    #[test]
    fn a_nonzero_range_can_also_return_the_entire_file() {
        let (url, worker) = server(vec![
            (format!("0-{}", RANGE_BYTES - 1), partial("0-3", 12, "head")),
            ("8-11".into(), full_response("headbodytail")),
        ]);
        let mut reader = open_test(Source::new(url, 1, false).unwrap(), None).unwrap();
        reader.seek(SeekFrom::Start(8)).unwrap();
        let mut bytes = Vec::new();
        reader.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"tail");
        worker.join().unwrap();
    }

    #[test]
    fn sparse_file_ranges_are_counted_reused_and_evicted() {
        let total = RANGE_BYTES * 4;
        let at = total - 4;
        let tail_range = format!("{at}-{}", total - 1);
        let (url, worker) = server(vec![
            (
                format!("0-{}", RANGE_BYTES - 1),
                partial("0-3", total, "head"),
            ),
            (tail_range.clone(), partial(&tail_range, total, "tail")),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let asset = crate::cache::Asset::in_dir(dir.path().into(), &url, 1);
        let open = || {
            let source = Source::new(url.clone(), 1, false)
                .unwrap()
                .with_asset(asset.clone());
            open_test(source, None).unwrap()
        };
        let mut bytes = [0; 4];
        let mut reader = open();
        reader.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"head");
        assert_eq!(reader.seek(SeekFrom::End(-4)).unwrap(), at);
        reader.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"tail");
        drop(reader);
        worker.join().unwrap();

        assert_eq!(asset.trim(u64::MAX).unwrap(), 8);
        let mut reopened = open();
        reopened.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"head");
        reopened.seek(SeekFrom::End(-4)).unwrap();
        reopened.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"tail");
        drop(reopened);
        assert_eq!(asset.trim(7).unwrap(), 0);
        assert!(asset.lookup(0).bytes.is_none());
        assert!(asset.lookup(at).bytes.is_none());
    }

    #[test]
    fn interrupted_body_resumes_at_the_bytes_already_read() {
        let (url, worker) = server(vec![
            (
                format!("0-{}", RANGE_BYTES - 1),
                "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/4\r\nContent-Length: 4\r\nConnection: close\r\n\r\nhe".into(),
            ),
            ("2-3".into(), partial("2-3", 4, "ad")),
        ]);
        let mut reader = open_test(Source::new(url, 1, false).unwrap(), None).unwrap();
        let mut bytes = Vec::new();
        reader.read_to_end(&mut bytes).unwrap();
        assert_eq!(bytes, b"head");
        worker.join().unwrap();
    }

    #[test]
    fn rejects_an_inconsistent_content_range() {
        let (url, worker) = server(vec![(
            format!("0-{}", RANGE_BYTES - 1),
            partial("1-4", 10, "body"),
        )]);
        let result = open_test(Source::new(url, 1, false).unwrap(), None);
        assert!(matches!(result, Err(Error::Io(e)) if e.kind() == io::ErrorKind::InvalidData));
        worker.join().unwrap();
    }
}
