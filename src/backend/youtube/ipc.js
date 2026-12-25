import { app, BrowserWindow, ipcMain, safeStorage, session } from "electron"
import path from "node:path"
import log from "../../logger.js"
import { createCredentials } from "../servers/credentials.js"
import { createYouTube } from "./client.js"
import { signInWithWindow } from "./signIn.js"
import { getYouTubeLyrics } from "./lyrics.js"

let service = null
/** The running client, for the audio proxy. Null before registration. */
export const youtubeService = () => service

export function registerYouTubeHandlers(mainWindow) {
  // The cookie is the sign-in: kept encrypted here, never sent to the renderer.
  const credentials = createCredentials({ safeStorage, filePath: path.join(app.getPath("userData"), "youtube-auth.json") })
  const getCookie = () => credentials.load("account")?.cookie ?? null
  service = createYouTube({ getCookie })

  const reply = async (name, read) => {
    try {
      return { ok: true, [name]: await read() }
    } catch (err) {
      log.warn(`youtube :: reading ${name} failed ::`, err.message)
      return { ok: false, error: err.code || "unavailable" }
    }
  }
  ipcMain.handle("youtube:status", () => ({ signedIn: Boolean(getCookie()) }))
  ipcMain.handle("youtube:sign-in", async () => {
    const cookie = await signInWithWindow({ BrowserWindow, session, parent: mainWindow })
    if (cookie) credentials.save("account", { cookie })
    return { ok: Boolean(cookie) }
  })
  ipcMain.handle("youtube:sign-out", () => credentials.remove("account"))
  ipcMain.handle("youtube:playlists", () => reply("playlists", () => service.playlists()))
  ipcMain.handle("youtube:playlist", (_e, id) => reply("tracks", () => service.playlist(id)))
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
