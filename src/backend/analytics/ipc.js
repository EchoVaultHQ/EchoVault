import path from "node:path"
import Database from "better-sqlite3"
import { app, ipcMain } from "electron"
import log from "electron-log/main"
import { createStore, SCHEMA } from "./store.js"
import { createLookup } from "./lookup.js"
import { createLibrary } from "./library.js"
import { youtubeService } from "../youtube/ipc.js"
import { parseAudioFile } from "../utils/audioMeta.js"

const PROJECT_URL = "https://github.com/ACS-lessgo/EchoVault"
// Lookups resolve one a second; the view does not need to redraw that often.
const NOTIFY_EVERY_MS = 3000
// How often a queue that gave up is picked up again.
const RETRY_EVERY_MS = 5 * 60 * 1000

export function registerAnalyticsHandlers(mainWindow, libraryDb, dbPath) {
  let store
  try {
    const db = new Database(dbPath ?? path.join(app.getPath("userData"), "sonic-analytics.db"))
    db.pragma("journal_mode = WAL")
    db.exec(SCHEMA)
    store = createStore(db)
  } catch (err) {
    // Analytics is optional: the app carries on without it.
    log.error(`analytics :: database unavailable: ${err.message}`)
    return
  }

  let notifyTimer = null
  const notify = () => {
    notifyTimer ??= setTimeout(() => {
      notifyTimer = null
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send("analytics:updated")
    }, NOTIFY_EVERY_MS)
  }

  const lookup = createLookup({
    store,
    userAgent: `EchoVault/${app.getVersion()} (${PROJECT_URL})`,
    onChange: notify,
    log,
  })
  const runLookup = () => lookup.run().catch((err) => log.warn(`analytics :: lookup stopped: ${err.message}`))

  const library = createLibrary({
    libraryDb,
    store,
    parse: parseAudioFile,
    releaseOf: (...args) => youtubeService()?.release(...args),
    onChange: notify,
    log,
  })
  ipcMain.handle("analytics:played", (_e, track) => library.played(track))
  ipcMain.handle("analytics:library", () => {
    const tracks = library.tracks()
    runLookup()
    return tracks
  })
  ipcMain.handle("analytics:artist-country", (_e, artist, filePath) => {
    const found = library.playing(artist, filePath)
    if (found && !found.checked) runLookup()
    return found
  })
  ipcMain.handle("analytics:library-status", () => ({ ...library.status(), lookupEnabled: store.lookupEnabled() }))

  ipcMain.handle("analytics:set-lookup", (_e, on) => {
    store.setLookupEnabled(Boolean(on))
    if (on) runLookup()
  })

  runLookup()
  setInterval(runLookup, RETRY_EVERY_MS).unref?.()
}
