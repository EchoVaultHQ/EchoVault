//! User-pinned media has its own store and lifetime. It contains no decrypted
//! samples or FairPlay key material. HLS is stored in its parsed form.

use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::SystemTime,
};

use ev_apple_core::{
    Artwork,
    downloads::{Collection, Pin, Progress},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::Url;

use crate::{
    Error, Result,
    cache::{asset_url, atomic_write, digest, hex_digest},
    catalog::Song,
    fmp4,
    hls::{CbcsMedia, Master},
    media::Source,
    stream::{Selected, Track},
};

const MEDIA: &str = "media.mp4";

#[derive(Clone, Copy, PartialEq, Eq)]
struct FileStamp {
    modified: Option<SystemTime>,
    len: u64,
    #[cfg(unix)]
    ino: u64,
}

fn file_stamp(meta: &fs::Metadata) -> FileStamp {
    FileStamp {
        modified: meta.modified().ok(),
        len: meta.len(),
        #[cfg(unix)]
        ino: std::os::unix::fs::MetadataExt::ino(meta),
    }
}

type IndexCache = HashMap<PathBuf, (FileStamp, HashSet<String>)>;

fn lock_index_cache() -> std::sync::MutexGuard<'static, IndexCache> {
    static CACHE: OnceLock<Mutex<IndexCache>> = OnceLock::new();
    CACHE
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn store_index_cache(
    path: PathBuf,
    stamp: FileStamp,
    index: &[Collection],
    check_id: Option<&str>,
) -> bool {
    let ids: HashSet<String> = index
        .iter()
        .flat_map(|c| c.tracks.iter().map(|song| song.id.clone()))
        .collect();
    let found = check_id.is_some_and(|id| ids.contains(id));
    let mut cache = lock_index_cache();
    if cache.len() >= 8 && !cache.contains_key(&path) {
        cache.clear();
    }
    cache.insert(path, (stamp, ids));
    found
}

#[derive(Deserialize, Serialize)]
struct Receipt {
    song: Song,
    variant: Selected,
    master: Master,
    media: CbcsMedia,
    bytes: u64,
    checksum: String,
}

pub struct Store {
    root: PathBuf,
}

impl Store {
    pub fn system() -> Result<Self> {
        let root = dirs::data_dir()
            .ok_or_else(|| Error::Unavailable("The downloads folder is unavailable.".into()))?
            .join("echovault/apple/downloads");
        Ok(Self { root })
    }

    pub fn list(&self) -> Result<Vec<Collection>> {
        let path = self.root.join("collections.json");
        match File::open(path) {
            Ok(file) => read_json(file),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.into()),
        }
    }

    fn write_index(&self, index: &[Collection]) -> Result<()> {
        let path = self.root.join("collections.json");
        atomic_write(&path, |file| write_json(file, index))?;
        match fs::metadata(&path) {
            Ok(meta) => {
                store_index_cache(path, file_stamp(&meta), index, None);
            }
            Err(_) => {
                lock_index_cache().remove(&path);
            }
        }
        Ok(())
    }

    fn lock_changes(&self) -> Result<File> {
        fs::create_dir_all(&self.root)?;
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.root.join(".lock"))?;
        lock.try_lock()
            .map_err(|_| Error::Unavailable("Another download operation is running.".into()))?;
        Ok(lock)
    }

    fn pack(&self, id: &str) -> PathBuf {
        self.root.join("songs").join(digest(id.as_bytes()))
    }

    fn artwork_path(&self, art: &Artwork) -> PathBuf {
        self.root
            .join("artwork")
            .join(digest(art.url_template.as_bytes()))
    }

    pub fn artwork(&self, template: &str) -> Option<Vec<u8>> {
        fs::read(self.root.join("artwork").join(digest(template.as_bytes()))).ok()
    }

    pub fn contains(&self, id: &str) -> bool {
        let path = self.root.join("collections.json");
        let Ok(meta) = fs::metadata(&path) else {
            lock_index_cache().remove(&path);
            return false;
        };
        let stamp = file_stamp(&meta);
        if let Some((cached, ids)) = lock_index_cache().get(&path)
            && *cached == stamp
            && stamp.modified.is_some()
        {
            return ids.contains(id);
        }
        let Ok(list) = self.list() else {
            return false;
        };
        store_index_cache(path, stamp, &list, Some(id))
    }

    pub fn track(&self, id: &str) -> Result<Option<Track>> {
        if !self.contains(id) {
            return Ok(None);
        }
        let track = load_pack(&self.pack(id)).map_err(|_| {
            Error::Unavailable("This download is damaged. Remove it and download it again.".into())
        })?;
        Ok(Some(track))
    }

    /// Publish each completed song into the collection. Retrying a collection reuses
    /// its completed packs and fetches only tracks that are still missing.
    pub fn pin(
        &self,
        agent: &ureq::Agent,
        collection: Collection,
        mut resolve: impl FnMut(&str) -> Result<(Track, Master)>,
        mut fetch_art: impl FnMut(&Artwork) -> Option<Vec<u8>>,
        mut progress: impl FnMut(Progress),
    ) -> Result<()> {
        let _lock = self.lock_changes()?;
        let mut index = self.list()?;
        self.prune(&index);
        let Collection {
            pin,
            title,
            artwork,
            tracks,
            ..
        } = collection;
        let expected = tracks.len();
        if expected == 0 {
            return Err(Error::Unavailable(
                "There are no downloadable songs here.".into(),
            ));
        }
        let mut pinned = index
            .iter()
            .find(|c| c.pin == pin)
            .cloned()
            .unwrap_or_else(|| Collection {
                pin: pin.clone(),
                title: title.clone(),
                artwork: artwork.clone(),
                tracks: Vec::new(),
                expected,
            });
        pinned.title = title;
        pinned.artwork = artwork;
        pinned.expected = expected;
        if let Some(art) = &pinned.artwork {
            self.save_art(art, &mut fetch_art);
        }

        // Build the visible order from the original album or playlist, including repeats.
        pinned.tracks.clear();
        for (done, song) in tracks.into_iter().enumerate() {
            progress(Progress {
                done,
                songs: expected,
                ..Progress::default()
            });
            if let Some(art) = &song.artwork {
                self.save_art(art, &mut fetch_art);
            }
            let target = self.pack(&song.id);
            if load_pack(&target).is_err() {
                let (track, master) = resolve(&song.id)?;
                save_pack(agent, &target, track, master, |bytes, total| {
                    progress(Progress {
                        done,
                        songs: expected,
                        bytes,
                        total,
                    });
                })?;
            }
            pinned.tracks.push(song);
            // Keep the existing index until at least as much of this collection is ready.
            if let Some(existing) = index.iter_mut().find(|c| c.pin == pin) {
                if pinned.tracks.len() < existing.tracks.len() && pinned.tracks.len() != expected {
                    continue;
                }
                existing.clone_from(&pinned);
            } else {
                index.push(pinned.clone());
            }
            self.write_index(&index)?;
        }
        progress(Progress {
            done: expected,
            songs: expected,
            ..Progress::default()
        });
        self.prune(&index);
        Ok(())
    }

    pub fn remove(&self, pin: &Pin) -> Result<()> {
        let _lock = self.lock_changes()?;
        let mut index = self.list()?;
        index.retain(|collection| &collection.pin != pin);
        self.write_index(&index)?;
        self.prune(&index);
        Ok(())
    }

    fn save_art(&self, artwork: &Artwork, fetch: &mut impl FnMut(&Artwork) -> Option<Vec<u8>>) {
        let path = self.artwork_path(artwork);
        if !path.is_file()
            && !artwork.url_template.is_empty()
            && let Some(bytes) = fetch(artwork)
            && let Some(parent) = path.parent()
            && fs::create_dir_all(parent).is_ok()
        {
            let _ = atomic_write(&path, |file| file.write_all(&bytes));
        }
    }

    fn prune(&self, index: &[Collection]) {
        let mut songs = HashSet::new();
        let mut artwork = HashSet::new();
        for c in index {
            if let Some(art) = &c.artwork {
                artwork.insert(self.artwork_path(art));
            }
            for track in &c.tracks {
                songs.insert(self.pack(&track.id));
                if let Some(art) = &track.artwork {
                    artwork.insert(self.artwork_path(art));
                }
            }
        }
        remove_unreferenced(&self.root.join("songs"), &songs);
        remove_unreferenced(&self.root.join("artwork"), &artwork);
    }
}

fn remove_unreferenced(dir: &Path, keep: &HashSet<PathBuf>) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !keep.contains(&path) {
                let _ = if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                    fs::remove_dir_all(path)
                } else {
                    fs::remove_file(path)
                };
            }
        }
    }
}

fn save_pack(
    agent: &ureq::Agent,
    target: &Path,
    track: Track,
    mut master: Master,
    mut progress: impl FnMut(u64, u64),
) -> Result<()> {
    let dir = target.parent().expect("song pack has a parent");
    fs::create_dir_all(dir)?;
    let staging = tempfile::tempdir_in(dir)?;
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(staging.path().join(MEDIA))?;
    let Some((media, codec)) = track.media.as_ref().zip(track.codec()) else {
        return Err(Error::Unavailable(
            "Only catalog streams support downloads.".into(),
        ));
    };
    if !media.key_uris.iter().any(|key| key.starts_with("skd://")) {
        return Err(Error::Unavailable(
            "This rendition has no FairPlay key.".into(),
        ));
    }
    let source = Source::media(media)?;
    let mut offset = 0;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 64 << 10];
    let mut known_total = None;
    loop {
        let mut piece = crate::retry("download range request", || {
            source.open(agent, offset, None)
        })?;
        let total = piece
            .total
            .filter(|total| *total != 0 && known_total.is_none_or(|prior| prior == *total))
            .ok_or_else(|| Error::Http("download has no consistent media length".into()))?;
        known_total = Some(total);
        let mut failures = 0;
        loop {
            let n = match piece.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => {
                    failures += 1;
                    if failures == 3 {
                        return Err(e.into());
                    }
                    drop(piece);
                    piece =
                        crate::retry("resume download range", || source.open(agent, offset, None))?;
                    if piece.total != Some(total) {
                        return Err(Error::Http("download length changed while resuming".into()));
                    }
                    continue;
                }
            };
            file.write_all(&buf[..n])?;
            hash.update(&buf[..n]);
            offset += n as u64;
            progress(offset, total);
        }
        if offset == total {
            break;
        }
    }
    file.rewind()?;
    let (_, init) = fmp4::Reader::new(&mut file)?;
    if init.tenc.is_none() || init.codec != codec.fourcc() {
        return Err(Error::Unavailable(
            "This download is not a supported encrypted rendition.".into(),
        ));
    }
    file.sync_all()?;
    let Track {
        mut song,
        mut variant,
        media,
        ..
    } = track;
    let mut media = media.expect("checked stream media");
    song.enhanced_hls = None;
    for entry in &mut master.variants {
        entry.url = sanitized_url(&entry.url);
    }
    match &mut variant {
        Selected::Atmos(a) => a.url = sanitized_url(&a.url),
        Selected::Alac(a) => a.url = sanitized_url(&a.url),
        Selected::Aac(a) => a.url = sanitized_url(&a.url),
        Selected::File { .. } => unreachable!("checked stream codec"),
    }
    media.file_url = sanitized_url(&media.file_url);
    let receipt = Receipt {
        song,
        variant,
        master,
        media,
        bytes: offset,
        checksum: hex_digest(hash.finalize().as_slice()),
    };
    atomic_write(&staging.path().join("song.json"), |file| {
        write_json(file, &receipt)
    })?;
    if target.is_dir() {
        fs::remove_dir_all(target)?;
    }
    fs::rename(staging.path(), target)?;
    File::open(dir)?.sync_all()?;
    Ok(())
}

fn sanitized_url(url: &str) -> String {
    asset_url(url)
        .map(|mut safe| {
            // Offline playback never opens these URLs. No query or credentials need to survive.
            safe.set_query(None);
            safe.into()
        })
        .unwrap_or_default()
}

fn load_pack(path: &Path) -> Result<Track> {
    let receipt: Receipt = read_json(File::open(path.join("song.json"))?)?;
    let media_path = path.join(MEDIA);
    let mut file = File::open(&media_path)?;
    if receipt.variant.codec().is_none()
        || receipt.media.key_uris.len() != receipt.media.ranges.len()
        || !receipt
            .media
            .key_uris
            .iter()
            .any(|key| key.starts_with("skd://"))
        || receipt.media.durations.len() != receipt.media.ranges.len()
        || file.metadata()?.len() != receipt.bytes
        || receipt.bytes < crate::media::expected_minimum(&receipt.media)?
    {
        return Err(io::Error::from(io::ErrorKind::UnexpectedEof).into());
    }
    let mut hash = Sha256::new();
    let mut buffer = [0; 64 << 10];
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    if hex_digest(hash.finalize().as_slice()) != receipt.checksum {
        return Err(io::Error::other("checksum mismatch").into());
    }
    let mut media = receipt.media;
    media.file_url = Url::from_file_path(media_path)
        .map_err(|_| io::Error::other("invalid download path"))?
        .into();
    Ok(Track {
        song: receipt.song,
        variant: receipt.variant,
        media: Some(media),
        // A download plays as it was saved: no lighter rendition to fall back to.
        aac: None,
    })
}

fn read_json<T: serde::de::DeserializeOwned>(file: File) -> Result<T> {
    serde_json::from_reader(io::BufReader::new(file))
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid download metadata").into())
}

fn write_json<T: Serialize + ?Sized>(file: &mut File, value: &T) -> io::Result<()> {
    serde_json::to_writer(file, value).map_err(io::Error::other)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hls::{AacVariant, PREFETCH_KEY};
    use ev_apple_core::downloads::Kind;

    fn fixture() -> (tempfile::TempDir, Store, ev_apple_core::Track) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store {
            root: dir.path().to_owned(),
        };
        let core = ev_apple_core::Track {
            id: "42".into(),
            title: "Song".into(),
            ..Default::default()
        };
        let pack = store.pack("42");
        fs::create_dir_all(&pack).unwrap();
        let bytes = b"encrypted media fixture";
        fs::write(pack.join(MEDIA), bytes).unwrap();
        let receipt = Receipt {
            song: Song {
                id: "42".into(),
                name: "Song".into(),
                artist: String::new(),
                album: String::new(),
                duration_ms: 4000,
                enhanced_hls: None,
                audio_traits: Vec::new(),
            },
            variant: Selected::Aac(AacVariant {
                url: "https://example.com/media.m3u8".into(),
                bitrate_kbps: 256,
            }),
            master: Master {
                variants: Vec::new(),
            },
            media: CbcsMedia {
                file_url: "https://example.com/media.mp4".into(),
                key_uris: vec![PREFETCH_KEY.into()],
                durations: vec![4.0],
                ranges: vec![(0, bytes.len() as u64)],
                init_range: None,
            },
            bytes: bytes.len() as u64,
            checksum: digest(bytes),
        };
        atomic_write(&pack.join("song.json"), |file| write_json(file, &receipt)).unwrap();
        (dir, store, core)
    }

    fn collection(kind: Kind, id: &str, songs: Vec<ev_apple_core::Track>) -> Collection {
        Collection {
            pin: Pin {
                kind,
                id: id.into(),
            },
            title: "A title".into(),
            artwork: None,
            expected: songs.len(),
            tracks: songs,
        }
    }

    #[test]
    fn shared_pins_survive_reopen_and_remove_only_unreferenced_media() {
        let (_dir, store, song) = fixture();
        let single = collection(Kind::Song, &song.id, vec![song.clone()]);
        store.write_index(std::slice::from_ref(&single)).unwrap();
        let playlist = collection(Kind::Playlist, "p.1", vec![song.clone(), song]);
        let mut status = Progress::default();
        store
            .pin(
                &crate::agent(),
                playlist.clone(),
                |_| panic!("already pinned"),
                |_| panic!("no artwork"),
                |p| status = p,
            )
            .unwrap();

        let reopened = Store {
            root: store.root.clone(),
        };
        let groups = reopened.list().unwrap();
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[1].tracks.len(), 2);
        assert!(groups.iter().all(Collection::complete));
        assert_eq!(status.done, 2);
        assert!(reopened.contains("42") && !reopened.contains("99"));
        assert!(reopened.track("42").unwrap().unwrap().is_downloaded());
        reopened.remove(&single.pin).unwrap();
        assert!(reopened.contains("42"));
        assert!(reopened.track("42").unwrap().is_some());
        reopened.remove(&playlist.pin).unwrap();
        assert!(!reopened.contains("42"));
        assert!(!reopened.pack("42").exists());
        assert!(reopened.list().unwrap().is_empty());
    }

    #[test]
    fn interrupted_collection_keeps_completed_tracks_but_corrupt_packs_cannot_play() {
        let (_dir, store, song) = fixture();
        let single = collection(Kind::Song, "42", vec![song.clone()]);
        store.write_index(std::slice::from_ref(&single)).unwrap();
        let other = ev_apple_core::Track {
            id: "43".into(),
            ..song.clone()
        };
        let album = collection(Kind::Album, "100", vec![song, other]);
        let result = store.pin(
            &crate::agent(),
            album,
            |_| Err(Error::Unavailable("fixture stopped".into())),
            |_| None,
            |_| {},
        );
        assert!(result.is_err());
        let saved = store.list().unwrap();
        assert_eq!(saved[1].tracks.len(), 1);
        assert!(!saved[1].complete());
        let path = store.pack("42").join(MEDIA);
        let mut bytes = fs::read(&path).unwrap();
        bytes[0] ^= 1;
        fs::write(path, bytes).unwrap();
        assert!(store.track("42").is_err());
    }
}
