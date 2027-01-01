import { ipcMain } from "electron"
import { createLibraryWriter } from "../servers/library.js"
import { serverService } from "../servers/ipc.js"
import { listGenres, listMixes, mixTracks, rulesToSql, runRules } from "../db/smartRules.js"

const rulesOf = (db, playlistId) => {
  const rules = db.prepare("SELECT rules FROM playlists WHERE id = ?").get(playlistId)?.rules
  return rules ? JSON.parse(rules) : null
}

/** Creates a smart playlist, or with `id` rewrites one. Throws on rules it cannot run. */
export function saveSmartPlaylist(db, { id, name, rules }) {
  const title = String(name ?? "").trim()
  if (!title) throw new Error("a playlist needs a name")
  rulesToSql(rules)
  const json = JSON.stringify(rules)
  if (id) {
    // never turns a hand-made playlist into a smart one
    db.prepare("UPDATE playlists SET name = ?, rules = ? WHERE id = ? AND rules IS NOT NULL").run(title, json, id)
    return { id: Number(id) }
  }
  const added = db.prepare("INSERT INTO playlists (name, rules, created_at) VALUES (?, ?, datetime('now'))").run(title, json)
  return { id: Number(added.lastInsertRowid) }
}

export function getPlaylists(db) {
  try {
    const rows = db
      .prepare(
        `
      SELECT
        p.*,
        COUNT(pt.track_id) as track_count
      FROM playlists p
      LEFT JOIN playlist_tracks pt ON p.id = pt.playlist_id
      GROUP BY p.id
      ORDER BY p.created_at DESC
    `
      )
      .all()
    return rows.map((p) => (p.rules ? { ...p, track_count: runRules(db, JSON.parse(p.rules)).length } : p))
  } catch (error) {
    console.error("Error getting playlists:", error)
    throw error
  }
}

export function createPlaylist(db, name) {
  try {
    const result = db
      .prepare(
        `
      INSERT INTO playlists (name, created_at)
      VALUES (?, datetime('now'))
    `
      )
      .run(name)

    return {
      id: result.lastInsertRowid,
      name,
      cover: null,
      created_at: new Date().toISOString(),
      track_count: 0,
    }
  } catch (error) {
    console.error("Error creating playlist:", error)
    throw error
  }
}

export function getPlaylistTracks(db, playlistId) {
  try {
    const rules = rulesOf(db, playlistId)
    if (rules) return runRules(db, rules)

    return db
      .prepare(
        `
      SELECT t.*, pt.added_at
      FROM tracks t
      INNER JOIN playlist_tracks pt ON t.id = pt.track_id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position IS NOT NULL, pt.position, pt.added_at DESC
    `
      )
      .all(playlistId)
  } catch (error) {
    console.error("Error getting playlist tracks:", error)
    throw error
  }
}

export function addTrackToPlaylist(db, playlistId, trackId) {
  try {
    if (rulesOf(db, playlistId)) throw new Error("a smart playlist picks its own songs")

    db.prepare(
      `
      INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, added_at)
      VALUES (?, ?, datetime('now'))
    `
    ).run(playlistId, trackId)

    const playlist = db
      .prepare("SELECT cover FROM playlists WHERE id = ?")
      .get(playlistId)
    if (!playlist.cover) {
      const track = db.prepare("SELECT cover FROM tracks WHERE id = ?").get(trackId)
      if (track.cover) {
        db.prepare("UPDATE playlists SET cover = ? WHERE id = ?").run(
          track.cover,
          playlistId
        )
      }
    }

    return { success: true }
  } catch (error) {
    console.error("Error adding track to playlist:", error)
    throw error
  }
}

export function removeTrackFromPlaylist(db, playlistId, trackId) {
  try {
    db.prepare(
      `
      DELETE FROM playlist_tracks
      WHERE playlist_id = ? AND track_id = ?
    `
    ).run(playlistId, trackId)
    return { success: true }
  } catch (error) {
    console.error("Error removing track from playlist:", error)
    throw error
  }
}

export function reorderPlaylist(db, playlistId, trackIds) {
  const update = db.prepare("UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?")
  db.transaction(() => trackIds.forEach((trackId, position) => update.run(position, playlistId, trackId)))()
  return { success: true }
}

export function deletePlaylist(db, playlistId) {
  try {
    db.prepare("DELETE FROM playlists WHERE id = ?").run(playlistId)
    return { success: true }
  } catch (error) {
    console.error("Error deleting playlist:", error)
    throw error
  }
}

export function updatePlaylist(db, playlistId, name) {
  try {
    db.prepare("UPDATE playlists SET name = ? WHERE id = ?").run(name, playlistId)
    return { success: true }
  } catch (error) {
    console.error("Error updating playlist:", error)
    throw error
  }
}

export function getPlaylistIdsForTrack(db, trackId) {
  try {
    return db
      .prepare("SELECT playlist_id FROM playlist_tracks WHERE track_id = ?")
      .all(trackId)
      .map((r) => r.playlist_id)
  } catch (error) {
    console.error("Error getting playlists for track:", error)
    throw error
  }
}

export function registerPlaylistHandlers(mainWindow, db) {
  // A server's playlist is changed on the server; the local ones only here.
  const writer = createLibraryWriter(db, (id) => serverService()?.accountFor(id) ?? null)
  const route = (playlistId, remote, local) => (writer.isRemotePlaylist(playlistId) ? remote() : local())
  ipcMain.handle("get-playlists", async () => getPlaylists(db))
  ipcMain.handle("create-playlist", async (event, name, serverId) =>
    serverId ? writer.createPlaylist(serverId, name) : createPlaylist(db, name)
  )
  ipcMain.handle("save-smart-playlist", async (event, playlist) => saveSmartPlaylist(db, playlist))
  ipcMain.handle("get-genres", async () => listGenres(db))
  ipcMain.handle("get-mixes", async () => listMixes(db))
  ipcMain.handle("get-mix-tracks", async (event, id) => mixTracks(db, String(id)))
  ipcMain.handle("get-playlist-tracks", async (event, playlistId) => getPlaylistTracks(db, playlistId))
  ipcMain.handle("get-playlist-ids-for-track", async (event, trackId) =>
    getPlaylistIdsForTrack(db, trackId)
  )
  ipcMain.handle("add-track-to-playlist", async (event, playlistId, trackId) =>
    route(playlistId, () => writer.addTrack(playlistId, trackId), () => addTrackToPlaylist(db, playlistId, trackId))
  )
  ipcMain.handle("remove-track-from-playlist", async (event, playlistId, trackId) =>
    route(playlistId, () => writer.removeTrack(playlistId, trackId), () => removeTrackFromPlaylist(db, playlistId, trackId))
  )
  // a server keeps its own order, so only local playlists can be rearranged
  ipcMain.handle("reorder-playlist", async (event, playlistId, trackIds) =>
    writer.isRemotePlaylist(playlistId) ? { success: false } : reorderPlaylist(db, playlistId, trackIds)
  )
  ipcMain.handle("delete-playlist", async (event, playlistId) =>
    route(playlistId, () => writer.deletePlaylist(playlistId), () => deletePlaylist(db, playlistId))
  )
  ipcMain.handle("update-playlist", async (event, playlistId, name) =>
    route(playlistId, () => writer.renamePlaylist(playlistId, name), () => updatePlaylist(db, playlistId, name))
  )
}
