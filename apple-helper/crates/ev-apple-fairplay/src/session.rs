//! The saved FairPlay session on disk: the session lock, the device identity, the
//! session-ready marker, the key store and the account's tokens.

use crate::Error;
use std::fs::{self, DirBuilder, File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::Path;

/// Nine-field Android device string prefix without its last field, the Android ID.
const DEVICE_INFO_PREFIX: &str = "Music/4.9/Android/10/Samsung S9/7663313/en-US/en-US/";
/// Fallback Android ID for a pre-existing session created without a per-install device-id.
const LEGACY_ANDROID_ID: &str = "dc28071e981c439e";
/// Saved sessions are reused only when this marker exists.
pub(crate) const SESSION_READY: &str = "session-ready";

/// Creates `dir` (and parents) with private 0700 permissions.
pub(crate) fn mkdir_private(dir: &Path) -> std::io::Result<()> {
    DirBuilder::new().recursive(true).mode(0o700).create(dir)
}

/// Takes the exclusive session lock: a non-blocking flock on
/// `dir/session.lock` holding the owner's pid. Keep the file open to keep the lock.
pub(crate) fn lock(dir: &Path) -> Result<File, Error> {
    mkdir_private(dir)?;
    let path = dir.join("session.lock");
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .mode(0o600)
        .open(&path)?;
    match file.try_lock() {
        Ok(()) => {}
        Err(TryLockError::WouldBlock) => {
            let pid = fs::read_to_string(&path)
                .ok()
                .and_then(|s| s.trim().parse().ok());
            return Err(Error::Busy { pid });
        }
        Err(TryLockError::Error(e)) => return Err(e.into()),
    }
    file.set_len(0)?;
    writeln!(file, "{}", std::process::id())?;
    Ok(file)
}

/// This install's device string. Only reads: the Android ID is tied to the
/// saved login, so a missing or malformed device-id means the session cannot be reused.
pub(crate) fn device_info(base_dir: &Path) -> Result<String, Error> {
    let path = base_dir.join("device-id");
    let id = read_trimmed(&path).ok_or_else(|| {
        Error::NotSignedIn(format!(
            "{} is missing; sign in to Apple Music in EchoVault's Settings",
            path.display()
        ))
    })?;
    if !valid_android_id(&id) {
        return Err(Error::Setup(format!(
            "{} does not hold a 16-digit lowercase hex Android ID",
            path.display()
        )));
    }
    Ok(format!("{DEVICE_INFO_PREFIX}{id}"))
}

/// This install's device string for a sign-in: the saved Android ID,
/// or a new one (64 random bits) written to `device-id`. An install that already has a session
/// but no ID keeps the fallback ID the saved login was made with.
pub(crate) fn ensure_device_info(base_dir: &Path) -> Result<String, Error> {
    let path = base_dir.join("device-id");
    if let Some(id) = read_trimmed(&path).filter(|id| valid_android_id(id)) {
        return Ok(format!("{DEVICE_INFO_PREFIX}{id}"));
    }
    let id = if base_dir.join("session-ready").exists() {
        LEGACY_ANDROID_ID.to_owned()
    } else {
        let mut bytes = [0_u8; 8];
        File::open("/dev/urandom")?.read_exact(&mut bytes)?;
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    };
    mkdir_private(base_dir)?;
    write_private(&path, format!("{id}\n").as_bytes())?;
    Ok(format!("{DEVICE_INFO_PREFIX}{id}"))
}

/// Writes a private (0600) file atomically: a temp file renamed over `path`.
pub(crate) fn write_private(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = std::path::PathBuf::from(tmp);
    let written = (|| {
        let mut f = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written
}

/// The session-ready marker a successful sign-in writes: saved sessions
/// are only reused when it exists.
pub(crate) fn write_session_ready(base_dir: &Path) -> std::io::Result<()> {
    write_private(&base_dir.join(SESSION_READY), b"1")
}

fn valid_android_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Removes the FairPlay key store and HTTP cache before drm_init: persistent keys
/// expire within hours and a cached one decrypts to garbage. Account and cookie databases stay.
pub(crate) fn clear_key_store(base_dir: &Path) -> Result<(), Error> {
    let db = base_dir.join("mpl_db");
    mkdir_private(&db)?;
    let removed: Vec<&str> = [
        "kvs.sqlitedb",
        "kvs.sqlitedb-wal",
        "kvs.sqlitedb-shm",
        "kvs.db",
        "httpcache.sqlitedb",
        "httpcache.sqlitedb-wal",
        "httpcache.sqlitedb-shm",
    ]
    .into_iter()
    .filter(|name| fs::remove_file(db.join(name)).is_ok())
    .collect();
    if !removed.is_empty() {
        log::info!("cleared stale FairPlay key store: {}", removed.join(", "));
    }
    Ok(())
}

/// A small session file without surrounding whitespace; None when missing, empty or larger
/// than 64 KiB.
pub(crate) fn read_trimmed(path: &Path) -> Option<String> {
    const MAX: u64 = 64 * 1024;
    let mut text = String::new();
    File::open(path)
        .ok()?
        .take(MAX + 1)
        .read_to_string(&mut text)
        .ok()?;
    if text.len() as u64 > MAX {
        return None;
    }
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_owned())
}

/// Strips the "-<platform>,<class>" suffix stored by Apple's library ("143467-2,31" → "143467").
pub(crate) fn normalize_storefront(raw: &str) -> &str {
    raw.split_once('-').map_or(raw, |(id, _)| id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;

    #[test]
    fn second_lock_is_busy_with_the_owner_pid() {
        let t = TempDir::new("lock");
        let dir = t.0.join("files");
        let held = lock(&dir).unwrap();
        let pid = fs::read_to_string(dir.join("session.lock")).unwrap();
        assert_eq!(pid, format!("{}\n", std::process::id()));

        // flock belongs to the open file description, so a second open conflicts in-process.
        match lock(&dir) {
            Err(e @ Error::Busy { pid: Some(p) }) => {
                assert_eq!(p, std::process::id());
                assert!(e.to_string().contains("another EchoVault process"), "{e}");
            }
            other => panic!("expected Busy, got {other:?}"),
        }
        drop(held);
        let again = lock(&dir).unwrap();
        drop(again);
    }

    #[test]
    fn busy_without_a_readable_pid() {
        let t = TempDir::new("lock-nopid");
        let path = t.0.join("session.lock");
        fs::write(&path, "not a pid\n").unwrap();
        let other = File::open(&path).unwrap();
        other.try_lock().unwrap();
        assert!(matches!(lock(&t.0), Err(Error::Busy { pid: None })));
    }

    #[test]
    fn device_info_needs_a_valid_saved_id() {
        let t = TempDir::new("device");
        assert!(matches!(device_info(&t.0), Err(Error::NotSignedIn(_))));
        assert!(
            !t.0.join("device-id").exists(),
            "must not create a device id"
        );

        fs::write(t.0.join("device-id"), "0123456789abcdef\n").unwrap();
        assert_eq!(
            device_info(&t.0).unwrap(),
            "Music/4.9/Android/10/Samsung S9/7663313/en-US/en-US/0123456789abcdef"
        );
        assert_eq!(device_info(&t.0).unwrap().split('/').count(), 9);

        for bad in [
            "0123456789ABCDEF",
            "0123456789abcde",
            "0123456789abcdef0",
            "0123456789abcdeg",
            "",
        ] {
            fs::write(t.0.join("device-id"), bad).unwrap();
            assert!(device_info(&t.0).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn sign_in_creates_a_device_id_once() {
        let t = TempDir::new("device-new");
        let dir = t.0.join("files");
        let info = ensure_device_info(&dir).unwrap();
        let id = fs::read_to_string(dir.join("device-id")).unwrap();
        let id = id.trim();
        assert!(valid_android_id(id), "{id}");
        assert_ne!(id, LEGACY_ANDROID_ID);
        assert_eq!(info, format!("{DEVICE_INFO_PREFIX}{id}"));
        assert_eq!(ensure_device_info(&dir).unwrap(), info, "stable");
        assert_eq!(device_info(&dir).unwrap(), info);

        // A session saved before device-id existed keeps the shared ID it was made with.
        let t = TempDir::new("device-legacy");
        fs::write(t.0.join("session-ready"), "1").unwrap();
        fs::write(t.0.join("device-id"), "not an id").unwrap();
        let legacy = ensure_device_info(&t.0).unwrap();
        assert!(legacy.ends_with(LEGACY_ANDROID_ID));
    }

    #[test]
    fn key_store_is_cleared_and_accounts_kept() {
        let t = TempDir::new("kvs");
        let db = t.0.join("mpl_db");
        fs::create_dir_all(&db).unwrap();
        for name in [
            "kvs.sqlitedb",
            "httpcache.sqlitedb-wal",
            "accounts.sqlitedb",
        ] {
            fs::write(db.join(name), b"x").unwrap();
        }
        clear_key_store(&t.0).unwrap();
        assert!(!db.join("kvs.sqlitedb").exists());
        assert!(!db.join("httpcache.sqlitedb-wal").exists());
        assert!(db.join("accounts.sqlitedb").exists());
    }

    #[test]
    fn account_files() {
        let t = TempDir::new("account");
        let tok = t.0.join("MUSIC_TOKEN");
        assert_eq!(read_trimmed(&tok), None);
        fs::write(&tok, "  \n").unwrap();
        assert_eq!(read_trimmed(&tok), None);
        fs::write(&tok, "abc\n").unwrap();
        assert_eq!(read_trimmed(&tok).as_deref(), Some("abc"));
        fs::write(t.0.join("big"), vec![b'a'; 64 * 1024 + 1]).unwrap();
        assert_eq!(read_trimmed(&t.0.join("big")), None);
        assert_eq!(normalize_storefront("143467-2,31"), "143467");
        assert_eq!(normalize_storefront("143441"), "143441");
        assert_eq!(normalize_storefront("us"), "us");
    }
}
