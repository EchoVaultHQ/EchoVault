import { app, ipcMain } from "electron"
import log from "../../logger.js"
import { getEngine, EngineError, PROTOCOL_VERSION } from "./engine.js"
import { leaseEngine, releaseEngine } from "./engineLease.js"
import { engineStatus, installEngine, installedEnginePath } from "./engineInstall.js"
import { loadEngineFeatures, probeEngineFeatures } from "./engineFeatures.js"

// The renderer drives the engine with protocol requests. Only these commands
// may be sent: the engine is a local process running with the user's rights,
// so the renderer gets the playback surface, not a free-form pipe.
// `reply` is the event that answers the command when it is not a plain `ack`.
const COMMANDS = {
  load: {},
  play: {},
  pause: {},
  stop: {},
  seek: {},
  set_volume: {},
  set_eq: {},
  set_replaygain: {},
  set_next: {},
  set_device: {},
  set_output: {},
  list_devices: { reply: "devices" },
  set_spectrum: {},
  // Decodes the whole file, possibly behind a loudness scan.
  analyze: { reply: "analysis", timeoutMs: 120000 },
}

let installing = null

function toPlain(err) {
  return { ok: false, code: err instanceof EngineError ? err.code : "failed", message: err?.message ?? String(err) }
}

const forwarded = new WeakSet()

/**
 * Forward engine output to the window that owns playback. Once per engine,
 * whoever started it: the loudness scan may start the engine before playback
 * asks for it.
 */
export function attachEngineForwarding(engine, mainWindow) {
  if (forwarded.has(engine)) return
  forwarded.add(engine)
  const send = (channel, payload) => {
    if (!mainWindow || mainWindow.isDestroyed?.()) return
    mainWindow.webContents.send(channel, payload)
  }
  engine.on("event", (event) => send("engine:event", event))
  engine.on("state", (change) => send("engine:state", change))
}

export function registerEngineHandlers(mainWindow) {
  const userData = app?.getPath("userData")
  if (userData) loadEngineFeatures(userData)

  ipcMain.handle("engine:status", async () => {
    const status = await engineStatus()
    return { ...status, state: getEngine()?.state ?? "stopped" }
  })

  // Download and verify the pinned engine. Concurrent callers share one download.
  ipcMain.handle("engine:install", async () => {
    if (!installing) {
      installing = installEngine((progress) => {
        if (!mainWindow || mainWindow.isDestroyed?.()) return
        mainWindow.webContents.send("engine:install-progress", progress)
      }).finally(() => {
        installing = null
      })
    }
    try {
      await installing
      return { ok: true }
    } catch (err) {
      log.error(`engine :: install failed :: ${err.message}`)
      return toPlain(err)
    }
  })

  // Start the engine. Resolves { ok: false, code } instead of throwing so the
  // renderer can fall back to the web backend without a try/catch per call.
  ipcMain.handle("engine:start", async () => {
    try {
      const engine = await leaseEngine("playback", { installedPath: installedEnginePath() })
      attachEngineForwarding(engine, mainWindow)
      const features = await probeEngineFeatures(engine, userData)
      return { ok: true, version: engine.engineVersion, protocolVersion: PROTOCOL_VERSION, features }
    } catch (err) {
      return toPlain(err)
    }
  })

  // Playback lets go of the engine. The process ends unless a loudness scan
  // is still using it; in that case it is only told to stop playing.
  ipcMain.handle("engine:stop", async () => {
    await releaseEngine("playback")
    return { ok: true }
  })

  ipcMain.handle("engine:request", async (_event, cmd, fields = {}) => {
    const spec = COMMANDS[cmd]
    if (!spec) return { ok: false, code: "bad_request", message: `command not allowed: ${cmd}` }
    const engine = getEngine()
    if (!engine) return { ok: false, code: "not_running", message: "engine is not running" }
    try {
      const { reply: event, timeoutMs } = spec
      const options = event ? { reply: event, ...(timeoutMs ? { timeoutMs } : {}) } : undefined
      const reply = await engine.request(cmd, fields, options)
      return { ok: true, reply }
    } catch (err) {
      return toPlain(err)
    }
  })
}
