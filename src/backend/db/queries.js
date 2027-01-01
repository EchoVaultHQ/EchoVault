//  Folders
export const GET_FOLDERS_WITH_TRACK_COUNT = `
  SELECT f.*,
         COUNT(t.id) AS trackCount,
         COALESCE(SUM(t.file_size), 0) AS totalSize,
         COALESCE(SUM(CASE WHEN LOWER(t.file_path) LIKE '%.flac' OR LOWER(t.file_path) LIKE '%.wav'
                             OR LOWER(t.file_path) LIKE '%.aiff' OR LOWER(t.file_path) LIKE '%.aif'
                           THEN 1 ELSE 0 END), 0) AS losslessCount,
         COALESCE(SUM(CASE WHEN LOWER(t.file_path) LIKE '%.mp3' OR LOWER(t.file_path) LIKE '%.ogg'
                             OR LOWER(t.file_path) LIKE '%.opus' OR LOWER(t.file_path) LIKE '%.aac'
                           THEN 1 ELSE 0 END), 0) AS lossyCount,
         COALESCE(SUM(CASE WHEN LOWER(t.file_path) LIKE '%.alac' THEN 1 ELSE 0 END), 0) AS alacCount,
         COALESCE(SUM(CASE WHEN t.loudness_scanned_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS loudnessScanned
  FROM folders f
  LEFT JOIN tracks t ON f.id = t.folder_id
  GROUP BY f.id
`
// What removing a folder takes with it: tracks, how many sit in playlists, and play counts.
export const GET_FOLDER_REMOVAL_IMPACT = `
  SELECT COUNT(t.id) AS tracks,
         COALESCE(SUM(t.noOfPlays), 0) AS plays,
         COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM playlist_tracks pt WHERE pt.track_id = t.id) THEN 1 ELSE 0 END), 0) AS inPlaylists
  FROM tracks t
  WHERE t.folder_id = (SELECT id FROM folders WHERE path = ?)
`
export const GET_TOTAL_TRACK_COUNT = `SELECT COUNT(*) AS total FROM tracks WHERE shadowed_by IS NULL`
export const UPDATE_FOLDER_LAST_SCANNED = `
  UPDATE folders SET last_scanned_at = datetime('now') WHERE id = ?
`
export const GET_LAST_SCANNED_AT = `
  SELECT MAX(last_scanned_at) AS lastScannedAt FROM folders
`
export const DELETE_FOLDER = `DELETE FROM folders WHERE path=?`
export const CLEAN_ORPHAN_TRACKS = `
  DELETE FROM tracks WHERE server_id IS NULL AND folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM folders)
`
// Files opened from the OS are in the library without a folder, until one is added around them.
export const GET_OPENED_TRACK = `
  SELECT * FROM tracks WHERE file_path = ? OR id = (SELECT track_id FROM track_locations WHERE file_path = ?)
`
export const ADOPT_TRACK = `UPDATE tracks SET folder_id = ? WHERE file_path = ? AND folder_id IS NULL`
export const ADOPT_LOCATION = `UPDATE track_locations SET folder_id = ? WHERE file_path = ? AND folder_id IS NULL`
export const GET_FOLDER_PATHS = `SELECT path FROM folders`
export const INSERT_FOLDER_IF_NOT_EXISTS = `
  INSERT OR IGNORE INTO folders (path) VALUES (?)
`
export const GET_FOLDER_ID_BY_PATH = `
  SELECT id FROM folders WHERE path=?
`

//  Tracks
export const GET_TRACKS = `SELECT * FROM tracks WHERE shadowed_by IS NULL ORDER BY LOWER(title)`
export const GET_RECENT_TRACKS = `SELECT * FROM tracks WHERE shadowed_by IS NULL ORDER BY id DESC LIMIT 15`
export const GET_LIKED_TRACKS = `SELECT * FROM tracks WHERE isLiked=1 AND shadowed_by IS NULL ORDER BY LOWER(title)`
export const UPDATE_LIKE = `UPDATE tracks SET isLiked = ? WHERE id = ?`
export const GET_ENHANCED_TRACKS = `SELECT * FROM tracks WHERE isEnhanced=1 AND shadowed_by IS NULL ORDER BY LOWER(title)`
export const MARK_TRACK_ENHANCED = `UPDATE tracks SET isEnhanced = 1 WHERE file_path = ?`
export const DELETE_TRACK_BY_PATH = `DELETE FROM tracks WHERE file_path=?`
export const GET_TRACK_PATHS_BY_FOLDER = `
  SELECT file_path FROM tracks WHERE folder_id=?
`
export const CHECK_TRACK_EXISTS = `
  SELECT 1 FROM tracks WHERE file_path=?
`
export const GET_TRACK_BY_ID = `SELECT * FROM tracks WHERE id=?`
export const GET_TRACK_BY_PATH = `SELECT * FROM tracks WHERE file_path=?`
export const UPSERT_TRACK = `
  INSERT INTO tracks (
    folder_id, artist_id, file_path, title, album, artist, duration, cover, file_size, content_hash
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(file_path) DO UPDATE SET
    folder_id=excluded.folder_id,
    artist_id=excluded.artist_id,
    title=excluded.title,
    album=excluded.album,
    artist=excluded.artist,
    duration=excluded.duration,
    cover=excluded.cover,
    file_size=excluded.file_size,
    content_hash=excluded.content_hash
`

// Audio facts (bit depth, sample rate, bitrate) are written separately from
// UPSERT_TRACK so that statement's positional callers stay unchanged.
export const UPDATE_TRACK_AUDIO = `
  UPDATE tracks SET bitDepth = ?, sampleRate = ?, bitrate = ? WHERE file_path = ?
`

// Album position, album artist, genre and year, which the engine does not report.
export const UPDATE_TRACK_ORDER = `
  UPDATE tracks SET track_no = ?, disc_no = ?, album_artist = ?, genre = ?, year = ? WHERE file_path = ?
`

// Loudness scan (see LOUDNESS_COLUMNS in migrations.js)
export const GET_LOUDNESS_CANDIDATES = `
  SELECT id, file_path, title, album, artist, folder_id, loudness_scanned_at
  FROM tracks
  WHERE server_id IS NULL
  ORDER BY folder_id, LOWER(COALESCE(album, '')), id
`
export const GET_LOUDNESS_COUNTS = `
  SELECT COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN loudness_scanned_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS scanned,
         COALESCE(SUM(CASE WHEN track_gain_db IS NOT NULL THEN 1 ELSE 0 END), 0) AS measured
  FROM tracks
  WHERE server_id IS NULL
`
export const UPDATE_TRACK_LOUDNESS = `
  UPDATE tracks
  SET loudness_lufs = ?, track_gain_db = ?, track_peak = ?, loudness_scanned_at = datetime('now')
  WHERE id = ?
`
export const MARK_TRACK_UNMEASURABLE = `
  UPDATE tracks
  SET loudness_lufs = NULL, track_gain_db = NULL, track_peak = NULL, loudness_scanned_at = datetime('now')
  WHERE id = ?
`
export const UPDATE_TRACK_ALBUM_LOUDNESS = `
  UPDATE tracks SET album_gain_db = ?, album_peak = ? WHERE id = ?
`
export const RESET_LOUDNESS = `
  UPDATE tracks
  SET loudness_lufs = NULL, track_gain_db = NULL, track_peak = NULL,
      album_gain_db = NULL, album_peak = NULL, loudness_scanned_at = NULL
`
// A song can be played from a duplicate copy listed in track_locations; both paths find the same row.
export const GET_REPLAYGAIN_BY_PATH = `
  SELECT track_gain_db, track_peak, album_gain_db, album_peak FROM tracks WHERE file_path = ?
  UNION ALL
  SELECT t.track_gain_db, t.track_peak, t.album_gain_db, t.album_peak
  FROM track_locations l JOIN tracks t ON t.id = l.track_id WHERE l.file_path = ?
  LIMIT 1
`

//  Track dedup / locations
export const GET_TRACK_BY_HASH = `
  SELECT * FROM tracks WHERE content_hash = ? ORDER BY id ASC LIMIT 1
`
export const GET_OTHER_TRACK_BY_HASH = `
  SELECT * FROM tracks WHERE content_hash = ? AND id != ? ORDER BY id ASC LIMIT 1
`
export const UPDATE_TRACK_HASH = `
  UPDATE tracks SET content_hash = ? WHERE file_path = ?
`
export const DELETE_TRACK_BY_ID = `DELETE FROM tracks WHERE id = ?`

export const INSERT_TRACK_LOCATION = `
  INSERT OR IGNORE INTO track_locations (track_id, folder_id, file_path, file_size)
  VALUES (?, ?, ?, ?)
`
export const GET_LOCATION_BY_PATH = `
  SELECT * FROM track_locations WHERE file_path = ?
`
export const DELETE_TRACK_LOCATION_BY_PATH = `
  DELETE FROM track_locations WHERE file_path = ?
`
export const DELETE_TRACK_LOCATION_BY_ID = `
  DELETE FROM track_locations WHERE id = ?
`
export const GET_ONE_LOCATION_BY_TRACK = `
  SELECT * FROM track_locations WHERE track_id = ? LIMIT 1
`
export const REPOINT_TRACK_LOCATIONS = `
  UPDATE track_locations SET track_id = ? WHERE track_id = ?
`
export const PROMOTE_LOCATION_TO_PRIMARY = `
  UPDATE tracks SET folder_id = ?, file_path = ?, file_size = ? WHERE id = ?
`
export const CLEAN_ORPHAN_TRACK_LOCATIONS = `
  DELETE FROM track_locations WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM folders)
`
export const REPOINT_PLAYLIST_TRACKS = `
  INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_at)
  SELECT playlist_id, ?, added_at FROM playlist_tracks WHERE track_id = ?
`
export const UPDATE_TRACK_MERGED_STATS = `
  UPDATE tracks SET noOfPlays = ?, isLiked = ?, isEnhanced = ?, last_played_at = ? WHERE id = ?
`
export const GET_METADATA_DUPLICATE_GROUPS = `
  SELECT GROUP_CONCAT(id) as ids
  FROM tracks
  WHERE server_id IS NULL
  GROUP BY LOWER(TRIM(title)), LOWER(TRIM(album)), artist_id,
    -- "A;B" and "A;C" share a primary artist but are not the same song
    CASE WHEN instr(artist, ';') > 0 THEN LOWER(artist) ELSE '' END
  HAVING COUNT(*) > 1
`
// queries

export const GET_ORDERED_TRACKS = `
  SELECT * FROM tracks
  WHERE shadowed_by IS NULL
  ORDER BY title ASC
  LIMIT ?
`

//  Artists
// Artists with the facts the Artists page shows on each tile. Format is judged
// by file extension (the same way the UI does); last_track_id stands in for
// "recently added" because tracks carry no added-at timestamp.
export const GET_ARTISTS = `
  SELECT
    a.id,
    a.name,
    a.cover,
    COUNT(t.id) AS track_count,
    COUNT(DISTINCT CASE WHEN t.album IS NOT NULL AND t.album <> '' THEN t.album END) AS album_count,
    COALESCE(SUM(t.duration), 0) AS total_duration,
    COALESCE(SUM(
      CASE WHEN lower(t.file_path) LIKE '%.mp3' OR lower(t.file_path) LIKE '%.aac'
             OR lower(t.file_path) LIKE '%.ogg' OR lower(t.file_path) LIKE '%.opus'
           THEN 1 ELSE 0 END
    ), 0) AS lossy_count,
    COALESCE(MAX(t.id), 0) AS last_track_id
  FROM artists a
  LEFT JOIN (
    SELECT id AS track_id, artist_id FROM tracks
    UNION SELECT track_id, artist_id FROM track_artists
  ) c ON c.artist_id = a.id
  LEFT JOIN tracks t ON t.id = c.track_id AND t.shadowed_by IS NULL
  GROUP BY a.id
  HAVING COUNT(t.id) > 0 OR COUNT(c.track_id) = 0
  ORDER BY a.name
`
export const GET_TRACKS_BY_ARTIST = `
  SELECT * FROM tracks
  WHERE (artist_id = @id OR id IN (SELECT track_id FROM track_artists WHERE artist_id = @id))
    AND shadowed_by IS NULL
  ORDER BY album, title
`
export const INSERT_ARTIST_IF_NOT_EXISTS = `
  INSERT OR IGNORE INTO artists (name) VALUES (?)
`
export const GET_ARTIST_BY_NAME = `
  SELECT id, cover FROM artists WHERE name=?
`
// Same artist spelled with different case, dots or spacing ("A. R. Rahman" / "a.r. rahman").
// Keep in step with normalizeArtistName() in utils/artistName.js.
export const GET_ARTIST_BY_NORMALIZED_NAME = `
  SELECT id, cover FROM artists
  WHERE trim(replace(replace(replace(replace(replace(lower(name), '.', ' '), '  ', ' '), '  ', ' '), '  ', ' '), '  ', ' ')) = ?
  ORDER BY id LIMIT 1
`
// A row for "A;B" left over from before artists were split
export const DELETE_COMBINED_ARTISTS = `
  DELETE FROM artists
  WHERE instr(name, ';') > 0
    AND id NOT IN (SELECT artist_id FROM tracks WHERE artist_id IS NOT NULL)
`
// An enhanced copy is saved in another folder; it belongs to its original's album
export const LINK_ENHANCED_ORIGINS = `
  UPDATE tracks SET origin_path = (
    SELECT o.file_path FROM tracks o
    WHERE o.server_id IS NULL AND o.title || ' (Enhanced)' = tracks.title
      AND o.album = tracks.album AND o.artist = tracks.artist
    ORDER BY o.id LIMIT 1
  )
  WHERE origin_path IS NULL AND title LIKE '% (Enhanced)'
`
export const UPDATE_ARTIST_COVER = `
  UPDATE artists SET cover=? WHERE id=?
`
export const DELETE_ARTIST_WITHOUT_TRACKS = `
  DELETE FROM artists
  WHERE id NOT IN (SELECT DISTINCT artist_id FROM tracks WHERE artist_id IS NOT NULL)
    AND id NOT IN (SELECT artist_id FROM track_artists)
`
// Play Count
export const INCREMENT_PLAY_COUNT = `
  UPDATE tracks SET noOfPlays = noOfPlays + 1, last_played_at = datetime('now') WHERE id = ?
`

export const GET_RECENTLY_PLAYED = `
  SELECT * FROM tracks
  WHERE last_played_at IS NOT NULL AND shadowed_by IS NULL
  ORDER BY last_played_at DESC
  LIMIT 6
`

export const GET_TOP_PLAYED_TRACKS = `
  SELECT * FROM tracks 
  WHERE noOfPlays > 0 AND shadowed_by IS NULL
  ORDER BY noOfPlays DESC 
  LIMIT 10
`

export const GET_TOP_PLAYED_ARTISTS = `
  SELECT 
    artist, 
    SUM(noOfPlays) as totalPlays,
    COUNT(*) as trackCount
  FROM tracks 
  WHERE artist IS NOT NULL AND noOfPlays > 0 AND shadowed_by IS NULL
  GROUP BY artist 
  ORDER BY totalPlays DESC 
  LIMIT 10
`

export const GET_TOTAL_PLAYS = `
  SELECT SUM(noOfPlays) as totalPlays FROM tracks
`

//  Profile
export const GET_PROFILE = `SELECT username, avatar_path FROM profile WHERE id = 1`
export const UPSERT_PROFILE_USERNAME = `
  INSERT INTO profile (id, username) VALUES (1, ?)
  ON CONFLICT(id) DO UPDATE SET username = excluded.username
`
export const UPSERT_PROFILE_AVATAR = `
  INSERT INTO profile (id, avatar_path) VALUES (1, ?)
  ON CONFLICT(id) DO UPDATE SET avatar_path = excluded.avatar_path
`

// Library scan
export const GET_KNOWN_TRACKS = `SELECT file_path, file_size, file_mtime, content_hash, sampleRate FROM tracks WHERE server_id IS NULL`
export const GET_KNOWN_LOCATIONS = `SELECT file_path, file_size, file_mtime FROM track_locations`
export const SET_TRACK_MTIME = `UPDATE tracks SET file_mtime = ? WHERE file_path = ?`
export const SET_LOCATION_SEEN = `UPDATE track_locations SET file_size = ?, file_mtime = ? WHERE file_path = ?`
export const DELETE_EMPTY_FOLDER = `
  DELETE FROM folders WHERE path = ?
    AND NOT EXISTS (SELECT 1 FROM tracks WHERE folder_id = folders.id)
    AND NOT EXISTS (SELECT 1 FROM track_locations WHERE folder_id = folders.id)
`
export const DELETE_TRACK_LOCATIONS_BY_FOLDER = `DELETE FROM track_locations WHERE folder_id = ?`
export const GET_UNPROBED_PATHS = `SELECT file_path FROM tracks WHERE (sampleRate IS NULL OR track_no IS NULL OR genre IS NULL) AND server_id IS NULL`

export const GET_ALL_ARTISTS = `SELECT * FROM artists ORDER BY LOWER(name)`
export const GET_PLAYLISTS_WITH_COUNT = `
  SELECT p.*, COUNT(pt.track_id) as track_count
  FROM playlists p
  LEFT JOIN playlist_tracks pt ON p.id = pt.playlist_id
  GROUP BY p.id
  ORDER BY p.created_at DESC
`
