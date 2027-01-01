import fs from "fs"
import path from "path"
import { buildM3u, parseM3u } from "../utils/m3u.js"
import { GET_LIKED_TRACKS } from "../db/queries.js"
import { getPlaylistTracks } from "./playlists.js"
import { matchTracks } from "./matchTracks.js"

const MAX_M3U = 10 * 1024 * 1024

export function readLimited(file, max) {
  if (fs.statSync(file).size > max) throw new Error("file-too-large")
  return fs.readFileSync(file)
}

// a failed write must not leave half a file over the last good one
export function writeAtomic(file, text) {
  const temp = `${file}.${process.pid}.tmp`
  try {
    fs.writeFileSync(temp, text)
    fs.renameSync(temp, file)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

// The file on this computer behind a row: a server song has one only as a hidden copy.
export function localPath(db, row) {
  if (!row.server_id) return row.file_path
  return db.prepare("SELECT file_path FROM tracks WHERE shadowed_by = ? AND server_id IS NULL").get(row.id)?.file_path ?? null
}

export function exportPlaylist(db, playlistId, file) {
  const liked = playlistId === "liked"
  const name = liked ? "Liked Songs" : db.prepare("SELECT name FROM playlists WHERE id = ?").get(playlistId)?.name
  if (name === undefined) throw new Error("no-playlist")
  const rows = liked ? db.prepare(GET_LIKED_TRACKS).all() : getPlaylistTracks(db, playlistId)
  const entries = rows.map((row) => ({ path: localPath(db, row), title: row.title, artist: row.artist, duration: row.duration }))
  writeAtomic(file, buildM3u({ name, entries, baseDir: path.dirname(file) }))
  const written = entries.filter((e) => e.path).length
  return { written, skipped: entries.length - written }
}

function freeName(db, wanted) {
  const taken = db.prepare("SELECT 1 FROM playlists WHERE name = ?")
  let name = wanted
  for (let n = 2; taken.get(name); n++) name = `${wanted} (${n})`
  return name
}

/** Adds the songs to a playlist after what it holds; returns how many were new. */
export function appendTracks(db, playlistId, trackIds) {
  let position = db.prepare("SELECT COALESCE(MAX(position) + 1, 0) AS n FROM playlist_tracks WHERE playlist_id = ?").get(playlistId).n
  const insert = db.prepare(
    "INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_at, position) VALUES (?, ?, datetime('now'), ?)"
  )
  let added = 0
  for (const trackId of trackIds) {
    const { changes } = insert.run(playlistId, trackId, position)
    position += changes
    added += changes
  }
  db.prepare(
    `UPDATE playlists SET cover = COALESCE(cover, (SELECT t.cover FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
       WHERE pt.playlist_id = @id AND t.cover IS NOT NULL ORDER BY pt.position LIMIT 1)) WHERE id = @id`
  ).run({ id: playlistId })
  return added
}

export function importPlaylist(db, file) {
  const parsed = parseM3u(readLimited(file, MAX_M3U), path.dirname(file))
  const { matched, unmatched } = matchTracks(db, parsed.entries)
  const name = freeName(db, parsed.name || path.parse(file).name)
  if (!matched.length) return { playlistId: null, name, added: 0, unmatched }
  return db.transaction(() => {
    const playlistId = db.prepare("INSERT INTO playlists (name) VALUES (?)").run(name).lastInsertRowid
    const added = appendTracks(db, playlistId, matched.map((m) => m.trackId))
    return { playlistId, name, added, unmatched }
  })()
}
