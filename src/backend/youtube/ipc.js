import { app, ipcMain, safeStorage } from "electron"
import { execFile, spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { Parser } from "youtubei.js"
import log from "../../logger.js"
import { createCredentials } from "../servers/credentials.js"
import { findBrowser } from "./browser.js"
import { createYouTube } from "./client.js"
import { signInWithBrowser } from "./signIn.js"
import { getYouTubeLyrics } from "./lyrics.js"

let service = null
/** The running client, for the audio proxy. Null before registration. */
export const youtubeService = () => service

const findSystemBrowser = () =>
  findBrowser({
    platform: process.platform,
    env: process.env,
    exists: fs.existsSync,
    read: (file) => fs.promises.readFile(file, "utf-8"),
    run: async (command, args) => (await promisify(execFile)(command, args)).stdout,
    defaultApp: () => app.getApplicationInfoForProtocol("https://"),
  })

export function registerYouTubeHandlers() {
  // YouTube adds page elements the library doesn't know yet; it copes, so one line is enough.
  Parser.setParserErrorHandler(({ error_type, classname }) => log.info(`youtube :: parser :: ${error_type} ${classname}`))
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
  let signingIn = null // one browser at a time; every caller gets its result
  async function signIn() {
    const browser = await findSystemBrowser()
    if (!browser) return { ok: false, error: "no-browser" }
    const cookie = await signInWithBrowser({ browser, spawn })
    if (cookie) credentials.save("account", { cookie })
    return { ok: Boolean(cookie) }
  }
  ipcMain.handle("youtube:sign-in", () => (signingIn ??= signIn().finally(() => (signingIn = null))))
  ipcMain.handle("youtube:sign-out", () => credentials.remove("account"))
  ipcMain.handle("youtube:account", () => reply("name", () => service.accountName()))
  ipcMain.handle("youtube:playlists", () => reply("playlists", () => service.playlists()))
  ipcMain.handle("youtube:playlist", (_e, id) => reply("tracks", () => service.playlist(id)))
  ipcMain.handle("youtube:explore", () => reply("sections", () => service.explore()))
  ipcMain.handle("youtube:collection", (_e, id, kind) => reply("tracks", () => service.collection(id, kind)))
  // Each of these is the client's method of the same name.
  for (const name of ["rate", "addToPlaylist", "removeFromPlaylist", "createPlaylist", "renamePlaylist", "deletePlaylist", "follow", "saveAlbum", "reportPlay", "saved", "radio", "artist", "searchOthers", "suggest"]) {
    ipcMain.handle(`youtube:${name}`, async (_e, ...args) => {
      try {
        const data = await service[name](...args)
        // which changes reached the account, for when one is reported missing
        if (!["radio", "artist", "searchOthers", "suggest", "saved"].includes(name)) log.info(`youtube :: ${name} done`)
        return { ok: true, data }
      } catch (err) {
        log.warn(`youtube :: ${name} failed ::`, err.message)
        return { ok: false, error: err.code || "unavailable" }
      }
    })
  }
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
