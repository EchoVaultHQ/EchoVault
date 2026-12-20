//! Verified sparse ranges of immutable CDN assets.

use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicU64, Ordering},
    },
    time::SystemTime,
};
use url::Url;

pub const DEFAULT_LIMIT: u64 = 2 << 30;
static LIMIT: AtomicU64 = AtomicU64::new(DEFAULT_LIMIT);
static CLEARED: AtomicU64 = AtomicU64::new(0);
const BLOCK: usize = 1 << 20;
/// Re-scan cache usage on disk after this many bytes written even while under the limit,
/// keeping multi-process usage bounded without walking the entire tree on every 1 MiB block.
const RESYNC_INTERVAL: u64 = 32 << 20;

fn lock_usage() -> std::sync::MutexGuard<'static, HashMap<PathBuf, (u64, u64)>> {
    static USAGE: OnceLock<Mutex<HashMap<PathBuf, (u64, u64)>>> = OnceLock::new();
    USAGE
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

pub fn set_limit(bytes: u64) -> io::Result<u64> {
    LIMIT.store(bytes, Ordering::Relaxed);
    with_cache(|cache| cache.trim(bytes))
}

pub fn used() -> io::Result<u64> {
    with_cache(|cache| cache.trim(LIMIT.load(Ordering::Relaxed)))
}

pub fn clear() -> io::Result<()> {
    with_cache(|cache| {
        let _lock = cache.locked()?;
        CLEARED.fetch_add(1, Ordering::Relaxed);
        cache.trim_locked(0)?;
        File::open(&cache.root)?.sync_all()
    })
}

fn with_cache<T: Default>(f: impl FnOnce(&Cache) -> io::Result<T>) -> io::Result<T> {
    match Cache::system() {
        Some(cache) => f(&cache),
        None => Ok(T::default()),
    }
}

fn is_transient_param(key: &str) -> bool {
    const TRANSIENT: &[&str] = &[
        "hdnea",
        "hdnts",
        "hdntl",
        "token",
        "auth",
        "signature",
        "sig",
        "expires",
        "expiration",
        "exp",
        "policy",
        "key-pair-id",
        "x-apple-token",
        "access_token",
        "media-user-token",
        "authorization",
    ];
    TRANSIENT.iter().any(|t| key.eq_ignore_ascii_case(t))
        || key
            .get(..6)
            .is_some_and(|p| p.eq_ignore_ascii_case("x-amz-"))
}

/// CDN signatures and expiration are transient. Preserve rendition selectors and other
/// unknown parameters that may identify different bytes.
pub(crate) fn asset_url(raw: &str) -> Option<Url> {
    let mut url = Url::parse(raw).ok()?;
    let kept: Vec<_> = url
        .query_pairs()
        .filter(|(key, _)| !is_transient_param(key))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    url.set_fragment(None);
    url.set_query(None);
    if !kept.is_empty() {
        url.query_pairs_mut().extend_pairs(kept);
    }
    let _ = url.set_username("");
    let _ = url.set_password(None);
    Some(url)
}

pub(crate) fn digest(bytes: &[u8]) -> String {
    hex_digest(Sha256::digest(bytes).as_slice())
}

pub(crate) fn hex_digest(bytes: &[u8]) -> String {
    const HEX: &[u8] = b"0123456789abcdef";
    let mut result = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        result.push(HEX[usize::from(byte >> 4)] as char);
        result.push(HEX[usize::from(byte & 15)] as char);
    }
    result
}

/// The parent must exist. Keep the temporary file in the same directory as its destination.
pub(crate) fn atomic_write(
    path: &Path,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    atomic_write_inner(path, true, write)
}

fn atomic_write_inner(
    path: &Path,
    sync: bool,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> io::Result<()> {
    let parent = path.parent().expect("path has a parent");
    let mut temp = tempfile::NamedTempFile::new_in(parent)?;
    write(temp.as_file_mut())?;
    if sync {
        temp.as_file().sync_all()?;
    }
    temp.persist(path).map_err(|e| e.error)?;
    if sync {
        File::open(parent)?.sync_all()?;
    }
    Ok(())
}

fn read_verified_block(path: &Path, expected: u64, hash: &str) -> io::Result<Option<Vec<u8>>> {
    let mut file = File::open(path)?;
    if file.metadata()?.len() != expected {
        return Ok(None);
    }
    let mut bytes = vec![0u8; expected as usize];
    file.read_exact(&mut bytes)?;
    Ok((digest(&bytes) == hash).then_some(bytes))
}

#[derive(Clone)]
pub(crate) struct Cache {
    root: PathBuf,
}

impl Cache {
    fn system() -> Option<Self> {
        Some(Self {
            root: dirs::cache_dir()?.join("echovault/apple/media"),
        })
    }

    fn locked(&self) -> io::Result<File> {
        fs::create_dir_all(&self.root)?;
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.root.join(".lock"))?;
        file.lock()?;
        Ok(file)
    }

    fn trim(&self, limit: u64) -> io::Result<u64> {
        let _lock = self.locked()?;
        self.trim_locked(limit)
    }

    fn trim_locked(&self, limit: u64) -> io::Result<u64> {
        let mut entries = Vec::new();
        let mut used: u64 = 0;
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let path = entry.path();
            let mut size: u64 = 0;
            for part in fs::read_dir(&path)? {
                let part = part?;
                if part.file_name().as_encoded_bytes().starts_with(b".tmp") {
                    fs::remove_file(part.path())?;
                    continue;
                }
                size = size.saturating_add(part.metadata()?.len());
            }
            used = used.saturating_add(size);
            entries.push((
                entry
                    .metadata()?
                    .modified()
                    .unwrap_or(SystemTime::UNIX_EPOCH),
                size,
                path,
            ));
        }
        entries.sort_unstable();
        for (_, size, path) in entries {
            if limit != 0 && used <= limit {
                break;
            }
            fs::remove_dir_all(path)?;
            used = used.saturating_sub(size);
        }
        let mut table = lock_usage();
        if table.len() >= 16 && !table.contains_key(&self.root) {
            table.clear();
        }
        table.insert(self.root.clone(), (used, 0));
        Ok(used)
    }

    fn span(&self, key: &str, at: u64, minimum: u64, load: bool) -> io::Result<Lookup> {
        let dir = self.root.join(key);
        if !dir.is_dir() {
            return Ok(Lookup::default());
        }
        let _lock = self.locked()?;
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Lookup::default()),
            Err(e) => return Err(e),
        };
        let mut lookup = Lookup::default();
        let mut latest: Option<(u64, u64, PathBuf, String)> = None;
        for entry in entries {
            let entry = entry?;
            let name = entry.file_name();
            let Some((start, end, total, hash)) = name.to_str().and_then(parse_name) else {
                continue;
            };
            if total < minimum || lookup.total.is_some_and(|previous| previous != total) {
                if load {
                    fs::remove_dir_all(dir)?;
                }
                return Ok(Lookup::default());
            }
            lookup.total = Some(total);
            if start > at {
                lookup.next = Some(lookup.next.map_or(start, |n| n.min(start)));
            } else if at < end && latest.as_ref().is_none_or(|(_, prior, ..)| end > *prior) {
                latest = Some((start, end, entry.path(), hash.to_owned()));
            }
        }
        if let Some((start, end, path, hash)) = latest {
            if !load {
                if fs::metadata(path).is_ok_and(|m| m.len() == end - start) {
                    lookup.bytes = Some((Vec::new(), 0));
                }
                return Ok(lookup);
            }
            let Some(bytes) = read_verified_block(&path, end - start, &hash)? else {
                fs::remove_dir_all(dir)?;
                return Ok(Lookup::default());
            };
            File::open(&dir)?.set_modified(SystemTime::now())?;
            lookup.bytes = Some((bytes, (at - start) as usize));
        } else if load && lookup.total == Some(at) && !self.span_at_tail(at, &dir)? {
            return Ok(Lookup::default());
        }
        Ok(lookup)
    }

    fn span_at_tail(&self, at: u64, dir: &Path) -> io::Result<bool> {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name();
            if let Some((start, end, _, hash)) = name.to_str().and_then(parse_name)
                && end == at
            {
                if read_verified_block(&entry.path(), end - start, hash)?.is_some() {
                    return Ok(true);
                }
                break;
            }
        }
        fs::remove_dir_all(dir)?;
        Ok(false)
    }

    fn write(&self, key: &str, at: u64, total: u64, bytes: &[u8], epoch: u64) -> io::Result<()> {
        let _lock = self.locked()?;
        let limit = LIMIT.load(Ordering::Relaxed);
        let len = bytes.len() as u64;
        if limit == 0 || len > limit || epoch != CLEARED.load(Ordering::Relaxed) {
            return Ok(());
        }
        let dir = self.root.join(key);
        fs::create_dir_all(&dir)?;
        let end = at + len;
        let path = dir.join(format!("{at}-{end}-{total}-{}", digest(bytes)));
        if path.is_file() {
            return Ok(());
        }
        atomic_write_inner(&path, false, |file| file.write_all(bytes))?;
        let needs_trim = {
            let mut table = lock_usage();
            match table.get_mut(&self.root) {
                Some((bytes, since_scan))
                    if bytes.saturating_add(len) <= limit
                        && since_scan.saturating_add(len) < RESYNC_INTERVAL =>
                {
                    *bytes += len;
                    *since_scan += len;
                    false
                }
                _ => true,
            }
        };
        if needs_trim {
            self.trim_locked(limit)?;
        }
        Ok(())
    }
}

fn parse_name(name: &str) -> Option<(u64, u64, u64, &str)> {
    let (start, rest) = name.split_once('-')?;
    let (end, rest) = rest.split_once('-')?;
    let (total, hash) = rest.split_once('-')?;
    let (start, end, total) = (
        start.parse::<u64>().ok()?,
        end.parse::<u64>().ok()?,
        total.parse::<u64>().ok()?,
    );
    (start < end && end <= total && end - start <= BLOCK as u64 && hash.len() == 64)
        .then_some((start, end, total, hash))
}

#[derive(Default)]
pub(crate) struct Lookup {
    pub bytes: Option<(Vec<u8>, usize)>,
    pub next: Option<u64>,
    pub total: Option<u64>,
}

#[derive(Clone)]
pub(crate) struct Asset {
    cache: Cache,
    key: String,
    minimum: u64,
}

impl Asset {
    #[cfg(test)]
    pub(crate) fn in_dir(root: PathBuf, url: &str, minimum: u64) -> Self {
        Self::new(Cache { root }, url, minimum).unwrap()
    }

    #[cfg(test)]
    pub(crate) fn trim(&self, limit: u64) -> io::Result<u64> {
        self.cache.trim(limit)
    }

    pub fn system(url: &str, minimum: u64) -> Option<Self> {
        let cache = Cache::system()?;
        Self::new(cache, url, minimum)
    }

    fn new(cache: Cache, url: &str, minimum: u64) -> Option<Self> {
        let key = digest(asset_url(url)?.as_str().as_bytes());
        Some(Self {
            cache,
            key,
            minimum,
        })
    }

    pub fn for_url(&self, url: &str) -> Option<Self> {
        Self::new(self.cache.clone(), url, self.minimum)
    }

    pub fn lookup(&self, at: u64) -> Lookup {
        if LIMIT.load(Ordering::Relaxed) == 0 {
            return Lookup::default();
        }
        self.cache
            .span(&self.key, at, self.minimum, true)
            .unwrap_or_default()
    }

    pub fn has_span(&self, at: u64) -> bool {
        LIMIT.load(Ordering::Relaxed) != 0
            && self
                .cache
                .span(&self.key, at, self.minimum, false)
                .is_ok_and(|l| l.bytes.is_some())
    }

    pub fn discard(&self) {
        if let Ok(_lock) = self.cache.locked() {
            let _ = fs::remove_dir_all(self.cache.root.join(&self.key));
            lock_usage().remove(&self.cache.root);
        }
    }

    pub fn writer(&self, at: u64, total: u64) -> Writer {
        Writer {
            asset: self.clone(),
            at,
            total,
            buf: Vec::new(),
            epoch: CLEARED.load(Ordering::Relaxed),
            failed: false,
        }
    }

    pub fn enabled(&self) -> bool {
        LIMIT.load(Ordering::Relaxed) != 0
    }
}

pub(crate) struct Writer {
    asset: Asset,
    at: u64,
    total: u64,
    buf: Vec<u8>,
    epoch: u64,
    failed: bool,
}

impl Writer {
    pub fn save(&mut self, mut bytes: &[u8]) {
        if !bytes.is_empty() && !self.failed && self.buf.capacity() == 0 {
            let cap = self
                .total
                .saturating_sub(self.at)
                .clamp(bytes.len() as u64, BLOCK as u64) as usize;
            self.buf.reserve(cap);
        }
        while !bytes.is_empty() && !self.failed {
            let head = bytes.len().min(BLOCK - self.buf.len());
            self.buf.extend_from_slice(&bytes[..head]);
            bytes = &bytes[head..];
            if self.buf.len() == BLOCK {
                self.flush();
            }
        }
    }

    pub(crate) fn flush(&mut self) {
        if self.buf.is_empty() {
            return;
        }
        self.failed = self
            .asset
            .cache
            .write(&self.asset.key, self.at, self.total, &self.buf, self.epoch)
            .is_err();
        self.at += self.buf.len() as u64;
        self.buf.clear();
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        self.flush();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Asset) {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache {
            root: dir.path().to_owned(),
        };
        let asset = Asset::new(
            cache,
            "https://aod.itunes.apple.com/file.mp4?hdnea=a&rendition=4",
            12,
        )
        .unwrap();
        (dir, asset)
    }

    #[test]
    fn cache_key_ignores_rotating_signatures_but_keeps_rendition() {
        let (_, asset) = setup();
        let key = |url| Asset::new(asset.cache.clone(), url, 12).unwrap().key;
        assert_eq!(
            asset.key,
            key("https://aod.itunes.apple.com/file.mp4?rendition=4&hdnea=b&Expires=123")
        );
        assert_ne!(
            asset.key,
            key("https://aod.itunes.apple.com/file.mp4?rendition=5")
        );
    }

    #[test]
    fn verified_sparse_ranges_survive_reopen() {
        let (_, asset) = setup();
        let mut prefix = asset.writer(0, 12);
        prefix.save(b"abcd");
        drop(prefix);
        asset.writer(8, 12).save(b"ijkl");
        let reopened = Asset::new(
            asset.cache.clone(),
            "https://aod.itunes.apple.com/file.mp4?rendition=4",
            12,
        )
        .unwrap();
        assert!(reopened.has_span(0) && reopened.has_span(2) && !reopened.has_span(4));
        assert_eq!(reopened.lookup(2).bytes, Some((b"abcd".to_vec(), 2)));
        let hole = reopened.lookup(4);
        assert!(hole.bytes.is_none());
        assert_eq!(hole.next, Some(8));
        assert_eq!(reopened.lookup(12).total, Some(12));
    }

    #[test]
    fn fetches_only_the_hole_and_replays_or_seeks_without_a_server() {
        use crate::media::Source;
        use std::{
            io::{BufRead, BufReader},
            net::TcpListener,
            thread,
            time::Duration,
        };
        let (_root, original) = setup();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/media", listener.local_addr().unwrap());
        let asset = Asset::new(original.cache, &url, 12).unwrap();
        asset.writer(0, 12).save(b"abcd");
        asset.writer(8, 12).save(b"ijkl");
        let server = thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let range = BufReader::new(&socket)
                .lines()
                .map(|l| l.unwrap().to_ascii_lowercase())
                .take_while(|l| !l.is_empty())
                .find_map(|l| l.strip_prefix("range: ").map(|v| v.trim().to_owned()));
            assert_eq!(range.as_deref(), Some("bytes=4-7"));
            socket.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/12\r\nContent-Length: 4\r\nConnection: close\r\n\r\nefgh").unwrap();
        });
        let agent = ureq::Agent::new_with_defaults();
        let source = Source::new(url, 12, false).unwrap().with_asset(asset);
        let read = |start| {
            let mut bytes = Vec::new();
            loop {
                let mut piece = source
                    .open(&agent, start + bytes.len() as u64, None)
                    .unwrap();
                assert_ne!(piece.read_to_end(&mut bytes).unwrap(), 0);
                if piece.is_last() {
                    return bytes;
                }
            }
        };
        assert_eq!(read(0), b"abcdefghijkl");
        server.join().unwrap();
        assert_eq!(read(0), b"abcdefghijkl");
        assert_eq!(read(6), b"ghijkl");
    }

    #[test]
    fn corrupted_ranges_are_discarded() {
        for bad in [&b"x"[..], &b"zzzz"[..]] {
            let (_, asset) = setup();
            asset.writer(0, 12).save(b"abcd");
            let dir = asset.cache.root.join(&asset.key);
            let file = fs::read_dir(&dir).unwrap().next().unwrap().unwrap().path();
            fs::write(file, bad).unwrap();
            assert!(asset.lookup(0).bytes.is_none());
            assert!(!dir.exists());
        }
    }

    #[test]
    fn eviction_prefers_least_recently_read_asset() {
        let (_, old) = setup();
        let new = Asset::new(old.cache.clone(), "https://example.com/new", 12).unwrap();
        old.writer(0, 12).save(b"old!");
        new.writer(0, 12).save(b"new!");
        File::open(new.cache.root.join(&new.key))
            .unwrap()
            .set_modified(SystemTime::UNIX_EPOCH)
            .unwrap();
        assert!(old.lookup(0).bytes.is_some());
        assert_eq!(old.cache.trim(4).unwrap(), 4);
        assert!(old.lookup(0).bytes.is_some());
        assert!(new.lookup(0).bytes.is_none());
        assert_eq!(old.cache.trim(0).unwrap(), 0);
    }

    #[test]
    fn interrupted_atomic_write_preserves_the_previous_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("range");
        atomic_write(&path, |file| file.write_all(b"verified")).unwrap();
        let error = atomic_write(&path, |file| {
            file.write_all(b"partial")?;
            Err(io::Error::other("interrupted"))
        });
        assert!(error.is_err());
        assert_eq!(fs::read(path).unwrap(), b"verified");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
