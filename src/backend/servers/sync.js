// Brings the rows of one server in line with what it lists. Knows nothing about
// any particular server: that is the adapter's job.
import log from "../../logger.js"
import { artistResolver } from "../db/artists.js"
import { DELETE_ARTIST_WITHOUT_TRACKS, REPOINT_PLAYLIST_TRACKS } from "../db/queries.js"
import { markDuplicates, songKey } from "./duplicates.js"
import { ServerError } from "./errors.js"

const running = new WeakMap()

/** A second call for a server already syncing gets the first call's promise. */
export function syncServer(db, options) {
  const active = running.get(db) ?? new Map()
  running.set(db, active)
  const id = options.server.id
  if (!active.has(id)) active.set(id, run(db, options).finally(() => active.delete(id)))
  return active.get(id)
}

async function run(db, { server, account, adapter, saveCover, onProgress }) {
  const resolveArtist = artistResolver(db)
  const existing = new Map(
    db.prepare("SELECT * FROM tracks WHERE server_id = ?").all(server.id).map((row) => [row.remote_id, row])
  )
  const upsert = db.prepare(`
    INSERT INTO tracks (server_id, remote_id, file_path, title, album, artist, artist_id, duration,
      container, codec, bitDepth, sampleRate, bitrate, file_size, isLiked, noOfPlays, track_no, disc_no, album_artist, genre, year)
    VALUES (@serverId, @remoteId, @filePath, @title, @album, @artist, @artistId, @duration,
      @container, @codec, @bitDepth, @sampleRate, @bitrate, @size, COALESCE(@liked, 0),
      CASE WHEN @plays IS NULL THEN 0 ELSE @plays END, @trackNo, @discNo, @albumArtist, @genre, @year)
    ON CONFLICT(server_id, remote_id) DO UPDATE SET
      title=excluded.title, album=excluded.album, artist=excluded.artist, artist_id=excluded.artist_id,
      duration=excluded.duration, container=excluded.container, codec=excluded.codec,
      bitDepth=excluded.bitDepth, sampleRate=excluded.sampleRate, bitrate=excluded.bitrate,
      file_size=excluded.file_size,
      track_no=excluded.track_no, disc_no=excluded.disc_no, album_artist=excluded.album_artist, genre=excluded.genre, year=excluded.year,
      -- the server holds likes and plays; a hidden copy's plays are on its winner
      isLiked=COALESCE(@liked, tracks.isLiked),
      noOfPlays=CASE WHEN tracks.shadowed_by IS NULL THEN MAX(COALESCE(tracks.noOfPlays, 0), COALESCE(@plays, 0))
        ELSE tracks.noOfPlays END
  `)
  const before = db.prepare("SELECT isLiked, shadowed_by FROM tracks WHERE server_id = ? AND remote_id = ?")
  const likeWinner = db.prepare("UPDATE tracks SET isLiked = ? WHERE id = ?")
  const setCover = db.prepare("UPDATE tracks SET cover = ? WHERE server_id = ? AND remote_id = ?")
  const covers = new Map()
  const seen = new Set()
  const listed = []

  const write = db.transaction((page) => {
    for (const track of page) {
      const artist = track.artist || "Unknown Artist"
      const liked = track.liked === undefined ? null : Number(track.liked)
      const had = before.get(server.id, track.remoteId)
      // A star added or removed elsewhere also shows on the copy standing in for this one.
      if (had?.shadowed_by && liked !== null && liked !== had.isLiked) likeWinner.run(liked, had.shadowed_by)
      upsert.run({
        bitDepth: null,
        sampleRate: null,
        bitrate: null,
        size: null,
        container: null,
        codec: null,
        trackNo: 0,
        discNo: 0,
        albumArtist: "",
        genre: "",
        year: 0,
        ...track,
        serverId: server.id,
        filePath: `server://${server.id}/${track.remoteId}`,
        artist,
        artistId: resolveArtist(artist, null),
        liked,
        plays: track.plays ?? null,
      })
      seen.add(track.remoteId)
    }
  })

  const coverFor = (track) => {
    if (!track.coverId) return null
    const key = track.albumId || track.coverId
    if (!covers.has(key)) {
      const saved = Promise.resolve()
        .then(() => saveCover(adapter.coverRequest(account, track.coverId), key))
        .catch((err) => {
          log.warn("sync :: cover failed ::", err.message)
          return null
        })
      covers.set(key, saved)
    }
    return covers.get(key)
  }

  try {
    await sendEarlierLikes(db, server, account, adapter)
    // Pages are offsets into a live list, so nothing slow happens between them:
    // a song deleted mid-listing would shift the next page past a live one.
    for await (const page of adapter.listTracks(account)) {
      write(page)
      listed.push(...page)
      onProgress?.(seen.size)
    }

    if (!seen.size && existing.size) {
      throw new ServerError("failed", "the server listed no songs; it may still be scanning")
    }

    const removed = [...existing.values()].filter((row) => !seen.has(row.remote_id))
    const added = [...seen].filter((id) => !existing.has(id))
    removeRows(db, server.id, removed, seen, new Set(added))
    for (const track of listed) {
      const cover = await coverFor(track)
      if (cover) setCover.run(cover, server.id, track.remoteId)
    }
    db.prepare(DELETE_ARTIST_WITHOUT_TRACKS).run()
    db.prepare(
      "UPDATE artists SET cover = (SELECT cover FROM tracks WHERE artist_id = artists.id AND cover IS NOT NULL LIMIT 1) WHERE cover IS NULL"
    ).run()
    await pullPlaylists(db, server, account, adapter)
    db.prepare("UPDATE servers SET last_synced_at = datetime('now') WHERE id = ?").run(server.id)
    log.info(`sync :: server ${server.id} :: ${seen.size} songs, ${added.length} added, ${removed.length} removed`)
    return { added: added.length, updated: seen.size - added.length, removed: removed.length, total: seen.size }
  } finally {
    markDuplicates(db)
  }
}

// Likes made while they were only kept here go up before the server's are read.
async function sendEarlierLikes(db, server, account, adapter) {
  if (db.prepare("SELECT owns_likes FROM servers WHERE id = ?").get(server.id)?.owns_likes) return
  const ids = db
    .prepare(
      `SELECT remote_id FROM tracks WHERE server_id = ?
         AND (isLiked = 1 OR shadowed_by IN (SELECT id FROM tracks WHERE isLiked = 1))`
    )
    .all(server.id)
    .map((row) => row.remote_id)
  if (ids.length) await adapter.setStar(account, ids, true)
  db.prepare("UPDATE servers SET owns_likes = 1 WHERE id = ?").run(server.id)
}

// The cache of the server's playlists is rebuilt from what it lists. If they
// cannot be listed, the cache stays as it was.
async function pullPlaylists(db, server, account, adapter) {
  if (!adapter.playlists) return
  let lists
  try {
    lists = await adapter.playlists(account)
  } catch (err) {
    log.warn(`sync :: server ${server.id} :: playlists not listed ::`, err.message)
    return
  }
  const upsert = db.prepare(
    `INSERT INTO playlists (server_id, remote_id, name) VALUES (?, ?, ?)
     ON CONFLICT(server_id, remote_id) DO UPDATE SET name = excluded.name`
  )
  const idOf = db.prepare("SELECT id FROM playlists WHERE server_id = ? AND remote_id = ?")
  const track = db.prepare("SELECT COALESCE(shadowed_by, id) AS id, cover FROM tracks WHERE server_id = ? AND remote_id = ?")
  const clear = db.prepare("DELETE FROM playlist_tracks WHERE playlist_id = ?")
  // Pages list newest first, so earlier songs get the later time.
  const add = db.prepare(
    "INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_at) VALUES (?, ?, datetime('now', ?))"
  )
  const setCover = db.prepare("UPDATE playlists SET cover = ? WHERE id = ?")

  db.transaction(() => {
    const kept = new Set()
    for (const list of lists) {
      upsert.run(server.id, list.id, list.name)
      const { id } = idOf.get(server.id, list.id)
      kept.add(id)
      clear.run(id)
      const songs = list.songIds.map((songId) => track.get(server.id, songId)).filter(Boolean)
      songs.forEach((song, i) => add.run(id, song.id, `-${i} seconds`))
      setCover.run(songs.find((song) => song.cover)?.cover ?? null, id)
    }
    for (const row of db.prepare("SELECT id FROM playlists WHERE server_id = ?").all(server.id)) {
      if (!kept.has(row.id)) db.prepare("DELETE FROM playlists WHERE id = ?").run(row.id)
    }
  })()
}

// A song that vanished while an identical one is listed was moved, renamed or
// de-duplicated on the server: what the listener did to the old row follows it.
// Every listed row is a candidate, not only new ones, because an interrupted
// sync may already have added the new id.
function removeRows(db, serverId, removed, seenIds, addedIds) {
  if (!removed.length) return
  const candidates = new Map()
  for (const row of db.prepare("SELECT * FROM tracks WHERE server_id = ?").all(serverId)) {
    const key = seenIds.has(row.remote_id) && songKey(row)
    if (key) candidates.set(key, [...(candidates.get(key) ?? []), row])
  }
  const carry = db.prepare(
    `UPDATE tracks SET isLiked = MAX(COALESCE(isLiked, 0), ?), noOfPlays = COALESCE(noOfPlays, 0) + ?,
       last_played_at = NULLIF(MAX(COALESCE(last_played_at, ''), ?), '') WHERE id = ?`
  )
  const repoint = db.prepare(REPOINT_PLAYLIST_TRACKS)
  const reshadow = db.prepare("UPDATE tracks SET shadowed_by = ? WHERE shadowed_by = ?")
  const remove = db.prepare("DELETE FROM tracks WHERE id = ?")
  const claimed = new Set()

  db.transaction(() => {
    for (const old of removed) {
      const key = old.duration > 0 && songKey(old)
      const matches = (key ? (candidates.get(key) ?? []) : []).filter((row) => Math.abs(row.duration - old.duration) <= 2)
      // A new id not yet claimed is the likeliest successor; any identical copy will do.
      const next = matches.find((row) => addedIds.has(row.remote_id) && !claimed.has(row.id)) ?? matches[0]
      if (next) {
        claimed.add(next.id)
        carry.run(old.isLiked || 0, old.noOfPlays || 0, old.last_played_at || "", next.id)
        repoint.run(next.id, old.id)
        reshadow.run(next.id, old.id)
      }
      remove.run(old.id)
    }
  })()
}
