// Playlists, likes and play history as one readable file. Restoring only ever adds.
import { matchTracks } from "./matchTracks.js"
import { appendTracks, localPath } from "./playlistFiles.js"
import * as playlistsApi from "./playlists.js"

const VERSION = 1

const ref = (db, row) => ({
  // with no local copy, a server song keeps its server:// address
  path: localPath(db, row) ?? row.file_path,
  hash: row.content_hash,
  title: row.title,
  artist: row.artist,
  album: row.album,
  duration: row.duration,
})

export function buildBackup(db) {
  const songs = db
    .prepare(
      `SELECT * FROM tracks WHERE shadowed_by IS NULL AND (isLiked = 1 OR noOfPlays > 0 OR last_played_at IS NOT NULL)`
    )
    .all()
  return {
    app: "EchoVault",
    version: VERSION,
    createdAt: new Date().toISOString(),
    folders: db.prepare("SELECT path FROM folders").all().map((f) => f.path),
    playlists: db
      .prepare("SELECT * FROM playlists ORDER BY id")
      .all()
      .map((p) => ({
        name: p.name,
        server: Boolean(p.server_id),
        createdAt: p.created_at,
        // a smart playlist's rules; its current songs are kept for a build that cannot run them
        rules: p.rules ?? undefined,
        tracks: playlistsApi.getPlaylistTracks(db, p.id).map((row) => ref(db, row)),
      })),
    songs: songs.map((row) => ({
      ...ref(db, row),
      liked: Boolean(row.isLiked),
      plays: row.noOfPlays || 0,
      lastPlayedAt: row.last_played_at,
    })),
  }
}

const isText = (v) => v === undefined || v === null || typeof v === "string"
const isRef = (r) =>
  Boolean(r) &&
  typeof r === "object" &&
  [r.path, r.hash, r.title, r.artist, r.lastPlayedAt].every(isText) &&
  [r.duration, r.plays].every((v) => v === undefined || v === null || Number.isFinite(v))

function validate(data) {
  if (data?.app !== "EchoVault" || !Number.isInteger(data.version)) throw new Error("backup-invalid")
  if (data.version > VERSION) throw new Error("backup-newer")
  const ok =
    Array.isArray(data.folders) &&
    data.folders.every((f) => typeof f === "string") &&
    Array.isArray(data.songs) &&
    data.songs.every(isRef) &&
    Array.isArray(data.playlists) &&
    data.playlists.every(
      (p) => typeof p?.name === "string" && isText(p.createdAt) && isText(p.rules) && Array.isArray(p.tracks) && p.tracks.every(isRef)
    )
  if (!ok) throw new Error("backup-invalid")
}

// Smart playlists come with playlists.saveSmartPlaylist, which refuses rules it cannot run.
function createSmart(db, { name, rules }) {
  try {
    return playlistsApi.saveSmartPlaylist?.(db, { name, rules: JSON.parse(rules) })?.id
  } catch {
    return undefined
  }
}

/** setLike(trackId) also tells a music server; it may fail one song at a time. */
export async function restoreBackup(db, data, setLike) {
  validate(data)
  const unmatched = new Map()
  const match = (refs) => {
    const found = matchTracks(db, refs)
    for (const r of found.unmatched) unmatched.set(r.path ?? `${r.artist}\n${r.title}`, r)
    return found.matched
  }
  const songs = match(data.songs)
  let playlists = 0
  let added = 0

  db.transaction(() => {
    const plays = db.prepare(
      `UPDATE tracks SET noOfPlays = MAX(COALESCE(noOfPlays, 0), @plays),
         last_played_at = CASE WHEN @at IS NULL OR last_played_at >= @at THEN last_played_at ELSE @at END
       WHERE id = @id`
    )
    for (const { ref: song, trackId } of songs) plays.run({ id: trackId, plays: song.plays || 0, at: song.lastPlayedAt || null })

    const claimed = new Set() // two playlists may share a name; each gets its own
    const named = db.prepare("SELECT * FROM playlists WHERE name = ? ORDER BY id")
    for (const playlist of data.playlists) {
      const same = named.all(playlist.name).filter((p) => !claimed.has(p.id))
      if (playlist.rules) {
        const existing = same.find((p) => p.rules)
        const smartId = existing?.id ?? createSmart(db, playlist)
        if (smartId) {
          claimed.add(smartId)
          if (!existing) {
            if (playlist.createdAt) db.prepare("UPDATE playlists SET created_at = ? WHERE id = ?").run(playlist.createdAt, smartId)
            playlists++
          }
          continue
        }
      }
      // a smart playlist picks its own songs, so nothing is merged into one
      let id = same.find((p) => !p.server_id && !p.rules)?.id
      // a server's own playlist is already there; a local one of that name is still restored
      const onServer = !id && playlist.server && same[0]
      if (onServer) {
        claimed.add(onServer.id)
        continue
      }
      if (!id) {
        id = db
          .prepare("INSERT INTO playlists (name, created_at) VALUES (?, COALESCE(?, datetime('now')))")
          .run(playlist.name, playlist.createdAt || null).lastInsertRowid
        playlists++
      }
      claimed.add(id)
      added += appendTracks(db, id, match(playlist.tracks).map((m) => m.trackId))
    }
  })()

  let likes = 0
  let failedLikes = 0
  const liked = db.prepare("SELECT isLiked FROM tracks WHERE id = ?")
  for (const { ref: song, trackId } of songs) {
    if (!song.liked || liked.get(trackId).isLiked) continue
    try {
      await setLike(trackId)
      likes++
    } catch {
      failedLikes++
    }
  }

  const here = new Set(db.prepare("SELECT path FROM folders").all().map((f) => f.path))
  return {
    likes,
    failedLikes,
    playlists,
    added,
    unmatched: [...unmatched.values()],
    missingFolders: data.folders.filter((f) => !here.has(f)),
  }
}
