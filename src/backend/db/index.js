import { app } from "electron"
import fs from "fs"
import path from "path"
import Database from "better-sqlite3"
import log from "../../logger"
import { LINK_ENHANCED_ORIGINS } from "./queries.js"
import { addColumnIfMissing, AUDIO_COLUMNS, LOUDNESS_COLUMNS, MTIME_COLUMNS, ORDER_COLUMNS, SERVER_COLUMNS, SMART_COLUMNS, ORIGIN_COLUMNS } from "./migrations.js"

export function initDB(dbPath = path.join(app.getPath("userData"), "sonicbox.db")) {
  log.info("InitDB :: Start")
  const db = new Database(dbPath)
  db.pragma("journal_mode = WAL") // Write-Ahead Logging
  db.pragma("foreign_keys = ON") // Enforce foreign key constraints

  log.info(
    "InitDB :: Foreign keys:",
    db.pragma("foreign_keys", { simple: true })
  )

  const possibleSchemaPaths = [
    process.resourcesPath ? path.join(process.resourcesPath, "schema.sql") : null, // for packaged app
    path.join(__dirname, "schema.sql"), // for dev build
    path.join(app.getAppPath(), "schema.sql"), // fallback
  ].filter(Boolean)

  let schema = null
  for (const p of possibleSchemaPaths) {
    if (fs.existsSync(p)) {
      schema = fs.readFileSync(p, "utf-8")
      break
    }
  }

  if (!schema) {
    console.warn("Schema.sql not found — using FALLBACK.")
    schema = `
      CREATE TABLE IF NOT EXISTS folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT UNIQUE,
        last_scanned_at TEXT
      );

      CREATE TABLE IF NOT EXISTS artists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE,
        cover TEXT
      );

      CREATE TABLE IF NOT EXISTS servers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        url TEXT NOT NULL,
        name TEXT,
        user_id TEXT,
        username TEXT,
        device_id TEXT,
        last_synced_at TEXT,
        UNIQUE (type, url)
      );

      CREATE TABLE IF NOT EXISTS tracks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        folder_id INTEGER,
        artist_id INTEGER,
        file_path TEXT UNIQUE,
        title TEXT,
        album TEXT,
        artist TEXT,
        duration REAL,
        cover TEXT,
        isLiked INTEGER DEFAULT 0,
        isEnhanced INTEGER DEFAULT 0,
        noOfPlays INTEGER DEFAULT 0,
        last_played_at TEXT,
        file_size INTEGER,
        content_hash TEXT,
        FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE,
        FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        cover TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS playlist_tracks (
        playlist_id INTEGER NOT NULL,
        track_id INTEGER NOT NULL,
        added_at TEXT DEFAULT (datetime('now')),
        PRIMARY KEY (playlist_id, track_id),
        FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
        FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS track_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        track_id INTEGER NOT NULL,
        folder_id INTEGER,
        file_path TEXT UNIQUE,
        file_size INTEGER,
        added_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE,
        FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS apple_prefs (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `
  }

  db.exec(schema)

  // Existing installs predate the last_played_at column — CREATE TABLE IF NOT EXISTS
  // won't add it, so migrate it in directly. Fails harmlessly if already present.
  try {
    db.exec("ALTER TABLE tracks ADD COLUMN last_played_at TEXT")
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }

  try {
    db.exec("ALTER TABLE tracks ADD COLUMN file_size INTEGER")
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }

  try {
    db.exec("ALTER TABLE tracks ADD COLUMN isEnhanced INTEGER DEFAULT 0")
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }

  try {
    db.exec("ALTER TABLE folders ADD COLUMN last_scanned_at TEXT")
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }

  try {
    db.exec("ALTER TABLE tracks ADD COLUMN content_hash TEXT")
  } catch (err) {
    if (!/duplicate column/i.test(err.message)) throw err
  }

  for (const ddl of AUDIO_COLUMNS) addColumnIfMissing(db, ddl)
  for (const ddl of LOUDNESS_COLUMNS) addColumnIfMissing(db, ddl)
  for (const ddl of MTIME_COLUMNS) addColumnIfMissing(db, ddl)
  for (const ddl of SERVER_COLUMNS) addColumnIfMissing(db, ddl)
  for (const ddl of ORDER_COLUMNS) addColumnIfMissing(db, ddl)
  for (const ddl of SMART_COLUMNS) addColumnIfMissing(db, ddl)
  for (const ddl of ORIGIN_COLUMNS) addColumnIfMissing(db, ddl)
  db.prepare(LINK_ENHANCED_ORIGINS).run()

  // Extra artists of songs credited to several; filled by linkArtists()
  db.exec(`
    CREATE TABLE IF NOT EXISTS track_artists (
      track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      PRIMARY KEY (track_id, artist_id)
    )
  `)

  const indexStatements = [
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_server ON tracks(server_id, remote_id);`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_shadowed ON tracks(shadowed_by);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_playlists_server ON playlists(server_id, remote_id);`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_title_lower ON tracks(LOWER(title));`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_artist_lower ON tracks(LOWER(artist));`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_album_lower ON tracks(LOWER(album));`,

    `CREATE INDEX IF NOT EXISTS idx_tracks_folder_id ON tracks(folder_id);`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_artist_id ON tracks(artist_id);`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_file_path ON tracks(file_path);`,
    `CREATE INDEX IF NOT EXISTS idx_artists_name ON artists(name);`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_plays ON tracks(noOfPlays DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_tracks_content_hash ON tracks(content_hash);`,
    `CREATE INDEX IF NOT EXISTS idx_track_locations_track_id ON track_locations(track_id);`,
  ]

  for (const stmt of indexStatements) {
    db.prepare(stmt).run()
  }

  // A winning copy that goes away hands what the listener did to it back to a
  // hidden copy, whichever code path deletes it.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS tracks_unshadow BEFORE DELETE ON tracks
    WHEN EXISTS (SELECT 1 FROM tracks WHERE shadowed_by = OLD.id)
    BEGIN
      UPDATE tracks SET isLiked = OLD.isLiked, noOfPlays = OLD.noOfPlays, last_played_at = OLD.last_played_at
        WHERE id = (SELECT MIN(id) FROM tracks WHERE shadowed_by = OLD.id);
      INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_at)
        SELECT playlist_id, (SELECT MIN(id) FROM tracks WHERE shadowed_by = OLD.id), added_at
        FROM playlist_tracks WHERE track_id = OLD.id;
    END;
  `)

  log.info("InitDB :: SQLite initialized at :: End :: ", dbPath)
  return db
}
