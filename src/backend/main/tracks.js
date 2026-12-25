import { isServerPath } from "../../frontend/utils/sourcePath.js"
import { getServerLyrics } from "../servers/stream.js"
import { serverService } from "../servers/ipc.js"
import { createLibraryWriter } from "../servers/library.js"
import { ipcMain } from "electron"
import fs from "fs"
import path from "path"
import { parseAudioFile } from "../utils/audioMeta.js"
import { extractEmbeddedLyrics } from "../utils/embeddedLyrics.js"
import { parseLrc, withEndTimes } from "../utils/lrcParser.js"
import { fetchLyricsFromLrclib } from "../utils/lrclibClient.js"
import {
  GET_TRACKS,
  GET_RECENT_TRACKS,
  GET_LIKED_TRACKS,
  UPDATE_LIKE,
  GET_ENHANCED_TRACKS,
} from "../db/queries.js"
import log from "../../logger.js"

// Tracks file_path -> true for lookups that returned no online match this session
const onlineLookupMisses = new Set()

function formatLrcTime(seconds) {
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0")
  const ss = (seconds % 60).toFixed(2).padStart(5, "0")
  return `${mm}:${ss}`
}

export function getTracks(db) {
  return db.prepare(GET_TRACKS).all()
}

export function getRecentTracks(db) {
  return db.prepare(GET_RECENT_TRACKS).all()
}

export function getLikedTracks(db) {
  return db.prepare(GET_LIKED_TRACKS).all()
}

export function getEnhancedTracks(db) {
  return db.prepare(GET_ENHANCED_TRACKS).all()
}

// What one source has. Where another source holds the winning copy of a song,
// that copy is the row listed, so likes and playlists stay right.
export function getSourceTracks(db, sourceId) {
  if (sourceId === "local") {
    return db.prepare("SELECT * FROM tracks WHERE server_id IS NULL AND shadowed_by IS NULL ORDER BY LOWER(title)").all()
  }
  return db
    .prepare(
      `SELECT * FROM tracks WHERE shadowed_by IS NULL
         AND (server_id = @id OR id IN (SELECT shadowed_by FROM tracks WHERE server_id = @id))
       ORDER BY LOWER(title)`
    )
    .all({ id: Number(sourceId) || 0 })
}

export function updateLike(db, trackId, isLiked) {
  const result = db.prepare(UPDATE_LIKE).run(isLiked ? 1 : 0, trackId)
  return result.changes > 0
}

export async function getLyrics(filePath, options = {}) {
  const empty = { text: null, timestamps: null, synchronized: false, source: null }
  const fetchOnline = options.fetchOnline !== false

  try {
    const { dir, name } = path.parse(filePath)
    const lrcPath = path.join(dir, `${name}.lrc`)
    if (fs.existsSync(lrcPath)) {
      const lrcResult = parseLrc(fs.readFileSync(lrcPath, "utf-8"))
      if (lrcResult) {
        log.info("lyrics :: .lrc file :: hit", filePath)
        return { ...lrcResult, source: "lrc" }
      }
    }
    log.info("lyrics :: .lrc file :: miss", filePath)

    const metadata = await parseAudioFile(filePath)
    const embedded = extractEmbeddedLyrics(metadata)
    if (embedded) {
      log.info("lyrics :: embedded tags :: hit", filePath)
      // embedded.timestamps (SYLT) is { time, text } — normalize to the
      // same { startTime, endTime, text } shape every other source uses.
      const timestamps = embedded.timestamps
        ? withEndTimes(
            embedded.timestamps.map((t) => ({ startTime: t.time, text: t.text }))
          )
        : null
      return {
        text: embedded.text,
        timestamps,
        synchronized: !!embedded.synchronized,
        source: "embedded",
      }
    }
    log.info("lyrics :: embedded tags :: miss", filePath)

    if (fetchOnline && !onlineLookupMisses.has(filePath)) {
      const { lyrics: online, reason } = await fetchLyricsFromLrclib({
        artist: metadata.common?.artist,
        title: metadata.common?.title,
        album: metadata.common?.album,
        duration: metadata.format?.duration,
      })

      if (online) {
        log.info("lyrics :: online lookup :: hit", filePath)
        try {
          fs.writeFileSync(
            lrcPath,
            online.timestamps
              .map((t) => `[${formatLrcTime(t.startTime)}]${t.text}`)
              .join("\n")
          )
        } catch (writeErr) {
          console.error("Failed to write .lrc file:", writeErr)
        }
        return { ...online, source: "online" }
      }

      log.info(`lyrics :: online lookup :: miss (${reason})`, filePath)
      onlineLookupMisses.add(filePath)
      return { ...empty, reason }
    } else if (!fetchOnline) {
      log.info("lyrics :: online lookup :: skipped (setting disabled)", filePath)
    }

    return empty
  } catch (err) {
    console.error("Failed to read lyrics:", err)
    return empty
  }
}

export function registerTrackHandlers(mainWindow, db) {
  // tracks
  ipcMain.handle("tracks:get-tracks", () => getTracks(db))
  ipcMain.handle("tracks:get-by-source", (event, sourceId) => getSourceTracks(db, sourceId))
  ipcMain.handle("tracks:get-recent", () => getRecentTracks(db))

  // liked
  ipcMain.handle("tracks:get-liked-tracks", () => getLikedTracks(db))

  // enhanced
  ipcMain.handle("tracks:get-enhanced-tracks", () => getEnhancedTracks(db))

  // like a track
  const writer = createLibraryWriter(db, (id) => serverService()?.accountFor(id) ?? null)
  ipcMain.handle("tracks:updateLike", (event, trackId, isLiked) => writer.setLike(trackId, isLiked))

  // lyrics
  ipcMain.handle("tracks:get-lyrics", (event, filePath, options = {}) =>
    isServerPath(filePath) ? getServerLyrics(serverService(), filePath, options) : getLyrics(filePath, options)
  )
}
