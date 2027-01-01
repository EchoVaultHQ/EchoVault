import { ipcMain } from "electron"
import { GET_TRACKS, GET_ALL_ARTISTS, GET_PLAYLISTS_WITH_COUNT } from "../db/queries.js"
import { getTracksByArtist } from "./artists.js"
import { search } from "../../shared/textMatch.js"
import log from "../../logger.js"

// shortcut: every row is matched in JavaScript; move to an FTS index if typing lags on huge libraries.
const trackText = (t) => `${t.title ?? ""}\n${t.artist ?? ""}\n${t.album ?? ""}`

export function searchTracks(db, payload) {
  const query = typeof payload === "string" ? payload : payload?.query || ""
  const artistId = payload?.artistId ?? null
  log.info("Search track ::", query, artistId ?? "")
  let rows = db.prepare(GET_TRACKS).all()
  if (artistId) {
    const ids = new Set(getTracksByArtist(db, artistId).map((t) => t.id))
    rows = rows.filter((t) => ids.has(t.id))
  }
  return search(rows, query, trackText)
}

export function searchArtists(db, query) {
  return search(db.prepare(GET_ALL_ARTISTS).all(), query || "", (a) => a.name)
}

export function searchGlobal(db, query) {
  if (!(query || "").trim()) return { tracks: [], artists: [], playlists: [] }
  return {
    tracks: searchTracks(db, query).slice(0, 8),
    artists: searchArtists(db, query).slice(0, 6),
    playlists: search(db.prepare(GET_PLAYLISTS_WITH_COUNT).all(), query, (p) => p.name).slice(0, 6),
  }
}

export function registerSearchHandlers(mainWindow, db) {
  ipcMain.handle("search:tracks", (event, payload) => searchTracks(db, payload))
  ipcMain.handle("search:artists", (event, query) => searchArtists(db, query))
  ipcMain.handle("search:global", (event, query) => searchGlobal(db, query))
}
