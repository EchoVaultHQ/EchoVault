import { addColumnIfMissing } from "../db/migrations.js"

// SQL for sonic-analytics.db (artist countries, tag cache), kept apart from sonicbox.db. Takes any handle with
// exec and prepare().run/get/all, so tests can use node:sqlite.
const RETRY_AFTER = 24 * 60 * 60

export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS artists (
    name TEXT PRIMARY KEY COLLATE NOCASE,
    country TEXT,
    mbid TEXT,
    status TEXT NOT NULL,
    checked_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS wikidata_asked (name TEXT PRIMARY KEY COLLATE NOCASE);
  CREATE TABLE IF NOT EXISTS heard_artists (name TEXT PRIMARY KEY COLLATE NOCASE, heard_at INTEGER);
  CREATE TABLE IF NOT EXISTS library_artists (name TEXT PRIMARY KEY COLLATE NOCASE);
  CREATE TABLE IF NOT EXISTS track_tags (file_path TEXT PRIMARY KEY, mtime INTEGER, genre TEXT, year INTEGER);
  CREATE TABLE IF NOT EXISTS streamed (file_path TEXT PRIMARY KEY, track TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`

export function createStore(db) {
  // NULL = looked up before genres were kept, so the artist is asked again.
  addColumnIfMissing(db, "ALTER TABLE artists ADD COLUMN genres TEXT")
  // NULL = tags read before positions were kept, so the file is read again.
  addColumnIfMissing(db, "ALTER TABLE track_tags ADD COLUMN disc INTEGER")
  addColumnIfMissing(db, "ALTER TABLE track_tags ADD COLUMN track INTEGER")

  return {
    db,
    // Songs played from a streaming service: the library has no row for them.
    saveStreamed(track) {
      db.prepare("INSERT OR REPLACE INTO streamed (file_path, track) VALUES (?, ?)").run(track.file_path, JSON.stringify(track))
    },

    streamed(filePath) {
      const row = db.prepare("SELECT track FROM streamed WHERE file_path = ?").get(filePath)
      return row ? JSON.parse(row.track) : null
    },

    streamedTracks() {
      return db.prepare("SELECT track FROM streamed").all().map((row) => JSON.parse(row.track))
    },

// The artist of a song that has just played jumps the queue.
    hear(name) {
      db.prepare(
        `INSERT INTO heard_artists (name, heard_at) VALUES (?, unixepoch())
         ON CONFLICT(name) DO UPDATE SET heard_at = excluded.heard_at`
      ).run(name)
    },

    artist(name) {
      return db.prepare("SELECT country, status FROM artists WHERE name = ?").get(name) ?? null
    },

    pendingArtists(limit = 50) {
      return db
        .prepare(
          `SELECT n.name AS name FROM (
             SELECT name, MAX(heard_at) AS heard_at FROM (
               SELECT name, heard_at FROM heard_artists UNION ALL SELECT name, 0 FROM library_artists
             ) GROUP BY name COLLATE NOCASE
           ) n
           LEFT JOIN artists a ON a.name = n.name
           WHERE a.name IS NULL OR (a.status = 'error' AND a.checked_at < unixepoch() - ?)
              OR (a.status IN ('found', 'unknown') AND a.genres IS NULL)
           ORDER BY n.heard_at DESC LIMIT ?`
        )
        .all(RETRY_AFTER, limit)
        .map((row) => row.name)
    },

    // Artists without a country that Wikidata has not been asked about, including
    // those MusicBrainz could not place before Wikidata was used.
    unaskedArtists(limit = 50) {
      return db
        .prepare(
          `SELECT n.name AS name FROM (
             SELECT name, MAX(heard_at) AS heard_at FROM (
               SELECT name, heard_at FROM heard_artists UNION ALL SELECT name, 0 FROM library_artists
             ) GROUP BY name COLLATE NOCASE
           ) n
           LEFT JOIN artists a ON a.name = n.name
           WHERE a.country IS NULL AND n.name NOT IN (SELECT name FROM wikidata_asked)
           ORDER BY n.heard_at DESC LIMIT ?`
        )
        .all(limit)
        .map((row) => row.name)
    },

    markAsked(names) {
      const insert = db.prepare("INSERT OR IGNORE INTO wikidata_asked (name) VALUES (?)")
      for (const name of names) insert.run(name)
    },

    saveArtist({ name, country = null, mbid = null, genres = [], status }) {
      db.prepare(
        `INSERT INTO artists (name, country, mbid, status, genres) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET country = excluded.country, mbid = excluded.mbid,
           status = excluded.status,
           genres = CASE WHEN excluded.genres = '[]' THEN COALESCE(artists.genres, '[]') ELSE excluded.genres END,
           checked_at = unixepoch()`
      ).run(name, country, mbid, status, status === "error" ? null : JSON.stringify(genres))
    },

    // lower-cased artist name -> genres, for songs that carry none
    artistGenres() {
      const rows = db.prepare("SELECT name, genres FROM artists WHERE genres IS NOT NULL AND genres <> '[]'").all()
      return new Map(rows.map((r) => [r.name.toLowerCase(), JSON.parse(r.genres)]))
    },

    lookupEnabled() {
      return db.prepare("SELECT value FROM settings WHERE key = 'lookup'").get()?.value !== "0"
    },

    setLookupEnabled(on) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('lookup', ?)").run(on ? "1" : "0")
    },
  }
}
