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
      container, codec, bitDepth, sampleRate, bitrate, file_size)
    VALUES (@serverId, @remoteId, @filePath, @title, @album, @artist, @artistId, @duration,
      @container, @codec, @bitDepth, @sampleRate, @bitrate, @size)
    ON CONFLICT(server_id, remote_id) DO UPDATE SET
      title=excluded.title, album=excluded.album, artist=excluded.artist, artist_id=excluded.artist_id,
      duration=excluded.duration, container=excluded.container, codec=excluded.codec,
      bitDepth=excluded.bitDepth, sampleRate=excluded.sampleRate, bitrate=excluded.bitrate,
      file_size=excluded.file_size
  `)
  const setCover = db.prepare("UPDATE tracks SET cover = ? WHERE server_id = ? AND remote_id = ?")
  const covers = new Map()
  const seen = new Set()
  const listed = []

  const write = db.transaction((page) => {
    for (const track of page) {
      const artist = track.artist || "Unknown Artist"
      upsert.run({
        bitDepth: null,
        sampleRate: null,
        bitrate: null,
        size: null,
        ...track,
        serverId: server.id,
        filePath: `server://${server.id}/${track.remoteId}`,
        artist,
        artistId: resolveArtist(artist, null),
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
    db.prepare("UPDATE servers SET last_synced_at = datetime('now') WHERE id = ?").run(server.id)
    log.info(`sync :: server ${server.id} :: ${seen.size} songs, ${added.length} added, ${removed.length} removed`)
    return { added: added.length, updated: seen.size - added.length, removed: removed.length, total: seen.size }
  } finally {
    markDuplicates(db)
  }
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
