import { ipcMain } from "electron"
import log from "../../logger.js"
import { EngineError } from "./engine.js"
import { leaseEngine, releaseEngine } from "./engineLease.js"
import { engineStatus, installedEnginePath } from "./engineInstall.js"
import { attachEngineForwarding } from "./engineHandlers.js"
import { createLoudnessScan } from "./loudnessScan.js"
import { createLoudnessStore } from "./loudnessStore.js"

let scan = null

/** The single shared scan (null until registerLoudnessHandlers has run). */
export function getLoudnessScan() {
  return scan
}

/** Test hook: forget the singleton so a fresh register creates a new scan. */
export function resetLoudnessForTests() {
  scan = null
}

export function registerLoudnessHandlers(mainWindow, db) {
  if (scan) return scan
  const store = createLoudnessStore(db)

  const alive = () => !(mainWindow.isDestroyed && mainWindow.isDestroyed())
  const emit = (state) => {
    try {
      if (alive()) mainWindow.webContents.send("loudness:progress", state)
    } catch (err) {
      log.warn(`loudness :: send failed :: ${err.message}`)
    }
  }

  scan = createLoudnessScan({
    store,
    log,
    emit,
    leaseEngine: async () => {
      const status = await engineStatus()
      if (!status.supported) throw new EngineError("unsupported", "no engine build for this computer")
      if (!status.installed) throw new EngineError("not_installed", "the native engine is not installed")
      const engine = await leaseEngine("scan", { installedPath: installedEnginePath() })
      attachEngineForwarding(engine, mainWindow)
      return engine
    },
    releaseEngine: () => releaseEngine("scan"),
  })

  // What the Settings page shows: how much of the library is measured, and what a running scan is doing.
  ipcMain.handle("loudness:status", async () => {
    const engine = await engineStatus().catch(() => ({ supported: false, installed: false }))
    return {
      library: store.counts(), // { total, scanned, measured } over all tracks
      scan: scan.getState(), // { phase, total, done, title, error } of the current or last scan
      engineSupported: !!engine.supported,
      engineInstalled: !!engine.installed,
    }
  })
  ipcMain.handle("loudness:start", () => scan.start())
  ipcMain.handle("loudness:cancel", () => scan.cancel())
  ipcMain.handle("loudness:reset", () => scan.reset())
  // The values the player hands the engine for a file (null when it has not been measured).
  ipcMain.handle("loudness:replaygain", (_event, filePath) =>
    typeof filePath === "string" ? store.replayGainFor(filePath) : null
  )
  return scan
}
