import { ipcMain } from "electron"
import log from "../../logger.js"
import { createYouTube } from "./client.js"
import { getYouTubeLyrics } from "./lyrics.js"

let service = null
/** The running client, for the audio proxy. Null before registration. */
export const youtubeService = () => service

export function registerYouTubeHandlers() {
  service = createYouTube()
  ipcMain.handle("youtube:lyrics", (_e, track, options) => getYouTubeLyrics(track, options))
  ipcMain.handle("youtube:search", async (_e, query) => {
    try {
      return { ok: true, tracks: await service.search(query) }
    } catch (err) {
      log.warn("youtube :: search failed ::", err.message)
      return { ok: false, error: err.code || "unavailable" }
    }
  })
}
