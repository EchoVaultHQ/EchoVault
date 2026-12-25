// Changes to what a server owns: likes, plays and its playlists. The server is
// told first; the rows here are only its cache and follow once it has agreed.
import log from "../../logger.js"
import { UPDATE_LIKE } from "../db/queries.js"
import { ServerError } from "./errors.js"

export function createLibraryWriter(db, accountFor) {
  // The row itself and the hidden copies it stands in for.
  const copies = (trackId) =>
    db
      .prepare("SELECT id, server_id, remote_id FROM tracks WHERE (id = ? OR shadowed_by = ?) AND server_id IS NOT NULL")
      .all(trackId, trackId)

  function signedIn(serverId) {
    const found = accountFor(serverId)
    if (!found) throw new ServerError("auth", "not signed in")
    return found
  }

  const playlistRow = (id) => db.prepare("SELECT * FROM playlists WHERE id = ?").get(id)

  function remote(playlistId) {
    const playlist = playlistRow(playlistId)
    return { playlist, ...signedIn(playlist.server_id) }
  }

  function serverCopy(trackId, serverId) {
    const found = copies(trackId).find((row) => row.server_id === serverId)
    if (!found) throw new ServerError("failed", "not-on-server")
    return found.remote_id
  }

  const has = (playlistId, trackId) =>
    Boolean(db.prepare("SELECT 1 FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?").get(playlistId, trackId))

  return {
    isRemotePlaylist: (id) => Boolean(playlistRow(id)?.server_id),

    async setLike(trackId, liked) {
      const rows = copies(trackId)
      for (const row of rows) {
        const { adapter, account } = signedIn(row.server_id)
        await adapter.setStar(account, [row.remote_id], liked)
      }
      const set = db.prepare(UPDATE_LIKE)
      for (const id of [trackId, ...rows.map((r) => r.id)]) set.run(liked ? 1 : 0, id)
      return true
    },

    // A play that cannot be reported is not worth failing anything over.
    async scrobble(trackId) {
      for (const row of copies(trackId)) {
        try {
          const { adapter, account } = signedIn(row.server_id)
          await adapter.scrobble(account, row.remote_id)
        } catch (err) {
          log.warn("library :: scrobble failed ::", err.message)
        }
      }
    },

    async createPlaylist(serverId, name) {
      const { adapter, account } = signedIn(serverId)
      const remoteId = await adapter.createPlaylist(account, name)
      const { lastInsertRowid } = db
        .prepare("INSERT INTO playlists (server_id, remote_id, name) VALUES (?, ?, ?)")
        .run(serverId, remoteId, name)
      return { ...playlistRow(lastInsertRowid), track_count: 0 }
    },

    async renamePlaylist(id, name) {
      const { playlist, adapter, account } = remote(id)
      await adapter.renamePlaylist(account, playlist.remote_id, name)
      db.prepare("UPDATE playlists SET name = ? WHERE id = ?").run(name, id)
      return { success: true }
    },

    async deletePlaylist(id) {
      const { playlist, adapter, account } = remote(id)
      await adapter.deletePlaylist(account, playlist.remote_id)
      db.prepare("DELETE FROM playlists WHERE id = ?").run(id)
      return { success: true }
    },

    async addTrack(id, trackId) {
      const { playlist, adapter, account } = remote(id)
      const songId = serverCopy(trackId, playlist.server_id)
      if (has(id, trackId)) return { success: true }
      await adapter.addToPlaylist(account, playlist.remote_id, songId)
      // listed newest first, and the server appends: it goes to the end here too
      db.prepare(
        `INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_at)
         SELECT ?, ?, COALESCE(datetime(MIN(added_at), '-1 seconds'), datetime('now'))
         FROM playlist_tracks WHERE playlist_id = ?`
      ).run(id, trackId, id)
      db.prepare("UPDATE playlists SET cover = COALESCE(cover, (SELECT cover FROM tracks WHERE id = ?)) WHERE id = ?").run(trackId, id)
      return { success: true }
    },

    async removeTrack(id, trackId) {
      const { playlist, adapter, account } = remote(id)
      await adapter.removeFromPlaylist(account, playlist.remote_id, serverCopy(trackId, playlist.server_id))
      db.prepare("DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?").run(id, trackId)
      return { success: true }
    },
  }
}
