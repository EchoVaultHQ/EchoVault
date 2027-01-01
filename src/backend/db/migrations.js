// ALTER TABLE ... ADD COLUMN is not idempotent in SQLite, and CREATE TABLE IF
// NOT EXISTS won't add columns to an existing table, so each migration runs
// and tolerates "duplicate column".
export function addColumnIfMissing(db, ddl) {
  try {
    db.exec(ddl)
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }
}

// NULL = never probed; 0 = probed but the file didn't say.
export const AUDIO_COLUMNS = [
  "ALTER TABLE tracks ADD COLUMN bitDepth INTEGER",
  "ALTER TABLE tracks ADD COLUMN sampleRate INTEGER",
  "ALTER TABLE tracks ADD COLUMN bitrate INTEGER",
]

// Loudness measured by the native engine's scan (EBU R128). loudness_scanned_at
// NULL = not scanned yet; set with the numbers still NULL = scanned but the file
// has no measurable loudness (silent, too short, unreadable). Gains are in dB
// against the ReplayGain reference (-18 LUFS); peaks are linear (1.0 = full scale).
export const LOUDNESS_COLUMNS = [
  "ALTER TABLE tracks ADD COLUMN loudness_lufs REAL",
  "ALTER TABLE tracks ADD COLUMN track_gain_db REAL",
  "ALTER TABLE tracks ADD COLUMN track_peak REAL",
  "ALTER TABLE tracks ADD COLUMN album_gain_db REAL",
  "ALTER TABLE tracks ADD COLUMN album_peak REAL",
  "ALTER TABLE tracks ADD COLUMN loudness_scanned_at TEXT",
]

// Modification time (ms) of the file when last read: with file_size it tells a
// rescan the file is unchanged. NULL (rows from before) matches any time.
export const MTIME_COLUMNS = [
  "ALTER TABLE tracks ADD COLUMN file_mtime INTEGER",
  "ALTER TABLE track_locations ADD COLUMN file_mtime INTEGER",
]

// NULL = never read; 0 or "" = read, the tags don't say.
export const ORDER_COLUMNS = [
  "ALTER TABLE tracks ADD COLUMN track_no INTEGER",
  "ALTER TABLE tracks ADD COLUMN disc_no INTEGER",
  "ALTER TABLE tracks ADD COLUMN album_artist TEXT",
  // genres joined with "; "
  "ALTER TABLE tracks ADD COLUMN genre TEXT",
  "ALTER TABLE tracks ADD COLUMN year INTEGER",
  // the order the listener dragged a playlist into; NULL = added since, shown first
  "ALTER TABLE playlist_tracks ADD COLUMN position INTEGER",
]

// rules: a smart playlist's JSON spec (see smartRules.js); NULL = a normal one.
export const SMART_COLUMNS = ["ALTER TABLE playlists ADD COLUMN rules TEXT"]

// The file an enhanced copy was made from.
export const ORIGIN_COLUMNS = ["ALTER TABLE tracks ADD COLUMN origin_path TEXT"]

// A song on a music server has server_id set and no file. shadowed_by points at
// the copy of the same song (from another source) that is shown in its place.
export const SERVER_COLUMNS = [
  "ALTER TABLE tracks ADD COLUMN server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE",
  "ALTER TABLE tracks ADD COLUMN remote_id TEXT",
  "ALTER TABLE tracks ADD COLUMN container TEXT",
  "ALTER TABLE tracks ADD COLUMN codec TEXT",
  "ALTER TABLE tracks ADD COLUMN shadowed_by INTEGER REFERENCES tracks(id) ON DELETE SET NULL",
  // A server's playlists are cached beside the local ones. owns_likes: likes made
  // before the server held them have been sent to it.
  "ALTER TABLE playlists ADD COLUMN server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE",
  "ALTER TABLE playlists ADD COLUMN remote_id TEXT",
  "ALTER TABLE servers ADD COLUMN owns_likes INTEGER NOT NULL DEFAULT 0",
]
