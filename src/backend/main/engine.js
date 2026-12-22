import fs from "node:fs"
import path from "node:path"
import { EventEmitter } from "node:events"
import { spawn as nodeSpawn } from "node:child_process"
import log from "../../logger.js"

/**
 * Process manager for the native audio engine (`echovault-engine`).
 *
 * The engine speaks protocol v1 over its standard streams: one JSON object per
 * line, requests on stdin, events on stdout, logs on stderr. See the engine
 * repo's docs/PROTOCOL.md. This module only owns the process: locating the
 * binary, spawning it, the `hello` handshake, request/reply matching, restart
 * after a crash, and shutdown. What the events mean is the IPC layer's job.
 *
 * `engine.on("state", ({ state, reason }) => ...)` reports lifecycle changes
 * and `engine.on("event", (event) => ...)` carries every protocol event that
 * is not the reply to a request (position, track_changed, ended, ...).
 */

export const PROTOCOL_VERSION = 1

export const ENGINE_BINARY = process.platform === "win32" ? "echovault-engine.exe" : "echovault-engine"

const DEFAULTS = {
  /** How long the engine has to print `ready` and ack `hello`. */
  startTimeoutMs: 5000,
  requestTimeoutMs: 10000,
  /** A loudness scan is given up when no file finishes for this long. */
  scanIdleTimeoutMs: 120000,
  /** Delays before restart attempts 1, 2, 3, ...; the last one repeats. */
  backoffMs: [500, 1000, 2000, 4000, 8000],
  /** A run this long clears the crash count. */
  stableAfterMs: 30000,
  /** Consecutive failed (re)starts before giving up. */
  maxRestarts: 5,
  /** After `shutdown`, how long to wait before killing the process. */
  stopGraceMs: 1500,
}

/** Lifecycle states. `failed` and `unavailable` are final: the caller should fall back to the web backend. */
export const STATES = {
  STOPPED: "stopped",
  STARTING: "starting",
  READY: "ready",
  RESTARTING: "restarting",
  /** Could not start, or crashed too often. */
  FAILED: "failed",
  /** Started, but speaks a different protocol version. Restarting cannot fix it. */
  UNAVAILABLE: "unavailable",
}

export class EngineError extends Error {
  constructor(code, message) {
    super(message ?? code)
    this.name = "EngineError"
    this.code = code
  }
}

/**
 * Find the engine binary: `ECHOVAULT_ENGINE_PATH` (development), then
 * `<resources>/engine/` (a build that ships it), then `installedPath`, the
 * verified download in userData. Returns null when none exists.
 */
export function resolveEnginePath({
  env = process.env,
  resourcesPath = process.resourcesPath,
  binaryName = ENGINE_BINARY,
  exists = fs.existsSync,
  installedPath = null,
} = {}) {
  const override = env.ECHOVAULT_ENGINE_PATH
  if (override) {
    if (exists(override)) return override
    log.warn(`engine :: ECHOVAULT_ENGINE_PATH does not exist: ${override}`)
  }
  if (resourcesPath) {
    const packaged = path.join(resourcesPath, "engine", binaryName)
    if (exists(packaged)) return packaged
  }
  // The downloaded, checksum-verified copy (see engineInstall.js).
  if (installedPath && exists(installedPath)) return installedPath
  return null
}

/** Splits a stream of chunks into lines, holding back a trailing partial line. */
function lineSplitter(onLine) {
  let buffer = ""
  return (chunk) => {
    buffer += chunk.toString("utf8")
    let nl
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, "")
      buffer = buffer.slice(nl + 1)
      if (line.trim()) onLine(line)
    }
  }
}

/**
 * @param {object} opts
 * @param {string} opts.binaryPath
 * @param {string[]} [opts.args]       extra command line flags, e.g. ["--null-output"]
 * @param {Function} [opts.spawn]      child_process.spawn, injectable for tests
 * @param {object} [opts.timing]       overrides for the DEFAULTS above
 */
export function createEngine({ binaryPath, args = [], spawn = nodeSpawn, timing = {} } = {}) {
  const cfg = { ...DEFAULTS, ...timing }
  const emitter = new EventEmitter()

  let state = STATES.STOPPED
  let engineVersion = null
  let child = null
  let nextId = 1
  /** id -> { resolve, reject, reply, timer } */
  const pending = new Map()
  let stopping = false
  let restartTimer = null
  let failures = 0
  let readyAt = 0

  function setState(next, reason) {
    if (state === next) return
    state = next
    log.info(`engine :: ${next}${reason ? ` (${reason})` : ""}`)
    emitter.emit("state", { state, reason })
  }

  function write(obj) {
    const stdin = child?.stdin
    if (!stdin || stdin.destroyed || stdin.writable === false) return false
    stdin.write(`${JSON.stringify(obj)}\n`)
    return true
  }

  function settlePending(id, fn, value) {
    const p = pending.get(id)
    if (!p) return
    pending.delete(id)
    clearTimeout(p.timer)
    fn(p, value)
  }

  function rejectAll(error) {
    for (const id of [...pending.keys()]) settlePending(id, (p, e) => p.reject(e), error)
  }

  /**
   * Send a command and wait for its reply. Most commands are answered by an
   * `ack` carrying the request id; `list_devices` and `ping` are answered by an
   * id-less `devices` / `pong`, so pass `reply` for those.
   * Rejects with an EngineError carrying the engine's error `code`.
   */
  function request(cmd, fields = {}, { reply = "ack", timeoutMs = cfg.requestTimeoutMs } = {}) {
    if (state !== STATES.READY && cmd !== "hello") {
      return Promise.reject(new EngineError("not_running", `engine is ${state}`))
    }
    return sendRequest(cmd, fields, reply, timeoutMs)
  }

  /**
   * Measure files' loudness without playing them. The engine answers with one
   * `scanned` event per file, then `scan_done`; `onFile(event)` is called for
   * each file as it finishes. Resolves { files, album } when the scan is done,
   * where `files` holds every `scanned` event and `album` is the measurement
   * of all the files taken as one programme (null if none could be measured).
   * Rejects with an EngineError if the engine stops, crashes or goes quiet
   * for scanIdleTimeoutMs; there is no way to cancel a scan in the engine, so
   * send an album's files per call and stop between calls.
   */
  function scan(paths, { onFile, idleTimeoutMs = cfg.scanIdleTimeoutMs } = {}) {
    if (state !== STATES.READY) {
      return Promise.reject(new EngineError("not_running", `engine is ${state}`))
    }
    return new Promise((resolve, reject) => {
      const id = nextId++
      const files = []
      const entry = { reply: "scan_done", timer: null }
      const arm = () => {
        clearTimeout(entry.timer)
        entry.timer = setTimeout(() => {
          settlePending(id, (p) => p.reject(new EngineError("timeout", "scan stalled")))
        }, idleTimeoutMs)
      }
      entry.onScanned = (ev) => {
        files.push(ev)
        arm() // a file finished: the engine is alive
        try {
          onFile?.(ev)
        } catch (err) {
          log.warn(`engine :: scan callback failed :: ${err.message}`)
        }
      }
      entry.resolve = (done) => resolve({ files, album: done.album ?? null })
      entry.reject = reject
      pending.set(id, entry)
      arm()
      if (!write({ id, cmd: "scan", paths })) {
        settlePending(id, (p) => p.reject(new EngineError("not_running", "engine stdin is closed")))
      }
    })
  }

  function sendRequest(cmd, fields, reply, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => {
        settlePending(id, (p) => p.reject(new EngineError("timeout", `${cmd} timed out`)))
      }, timeoutMs)
      pending.set(id, { resolve, reject, reply, timer })
      if (!write({ id, cmd, ...fields })) {
        settlePending(id, (p) => p.reject(new EngineError("not_running", "engine stdin is closed")))
      }
    })
  }

  function handleEvent(ev, onReady) {
    if (ev.event === "ready") {
      onReady?.(ev)
      return
    }
    if (ev.event === "ack" && ev.id != null) {
      settlePending(ev.id, (p, e) => (p.reply === "ack" ? p.resolve(e) : p.reject(new EngineError("bad_reply", `unexpected ack`))), ev)
      return
    }
    if (ev.event === "error" && ev.id != null && pending.has(ev.id)) {
      settlePending(ev.id, (p, e) => p.reject(new EngineError(e.code, e.message)), ev)
      return
    }
    // One file of a loudness scan; the scan is settled by its `scan_done`.
    if (ev.event === "scanned" && ev.id != null && pending.get(ev.id)?.onScanned) {
      pending.get(ev.id).onScanned(ev)
      return
    }
    if (ev.event === "scan_done" && ev.id != null && pending.get(ev.id)?.reply === "scan_done") {
      settlePending(ev.id, (p, e) => p.resolve(e), ev)
      return
    }
    if (ev.event === "analysis" && ev.id != null && pending.get(ev.id)?.reply === "analysis") {
      settlePending(ev.id, (p, e) => p.resolve(e), ev)
      return
    }
    if (ev.event === "devices" || ev.event === "pong") {
      const oldest = [...pending.entries()].find(([, p]) => p.reply === ev.event)
      if (oldest) {
        settlePending(oldest[0], (p, e) => p.resolve(e), ev)
        return
      }
    }
    // Everything else is a notification. Unknown events are passed on too: the
    // protocol says additive events must be ignored, not dropped.
    emitter.emit("event", ev)
  }

  /** One spawn + handshake. Resolves when the engine is ready, rejects otherwise. */
  function attempt() {
    return new Promise((resolve, reject) => {
      let settled = false
      // Set when this attempt failed and its process is being thrown away: the
      // exit that follows is not a crash and must not trigger a restart.
      let abandoned = false
      let startTimer = null
      const finish = (err) => {
        if (settled) return
        settled = true
        clearTimeout(startTimer)
        if (err) {
          abandoned = true
          reject(err)
          // A failed handshake leaves a running process behind; do not keep it.
          if (child === proc) killProcess(proc)
        } else resolve()
      }

      let proc
      try {
        proc = spawn(binaryPath, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
      } catch (err) {
        reject(new EngineError("spawn_failed", err.message))
        return
      }
      child = proc
      log.info(`engine :: spawned ${binaryPath} (pid ${proc.pid ?? "?"})`)

      startTimer = setTimeout(
        () => finish(new EngineError("start_timeout", "engine did not finish its handshake in time")),
        cfg.startTimeoutMs,
      )

      let gone = false
      const onGone = (reason, code, signal) => {
        if (gone) return
        gone = true
        if (child === proc) child = null
        if (abandoned) return
        rejectAll(new EngineError("engine_exited", reason))
        if (!settled) {
          finish(new EngineError("engine_exited", reason))
          return
        }
        if (stopping) {
          setState(STATES.STOPPED)
          return
        }
        log.error(`engine :: exited unexpectedly (${reason})`)
        emitter.emit("crashed", { code, signal })
        scheduleRestart()
      }

      proc.stdin?.on("error", (err) => log.warn(`engine :: stdin error :: ${err.message}`))
      proc.stderr?.on(
        "data",
        lineSplitter((line) => log.info(line.startsWith("engine ::") ? line : `engine :: ${line}`)),
      )
      proc.stdout?.on(
        "data",
        lineSplitter((line) => {
          let ev
          try {
            ev = JSON.parse(line)
          } catch {
            log.warn(`engine :: ignoring non-JSON stdout line: ${line.slice(0, 200)}`)
            return
          }
          if (!ev || typeof ev.event !== "string") return
          if (child !== proc) return
          handleEvent(ev, (ready) => {
            if (settled) return
            if (ready.protocol_version !== PROTOCOL_VERSION) {
              const e = new EngineError(
                "protocol_mismatch",
                `engine speaks protocol ${ready.protocol_version}, app speaks ${PROTOCOL_VERSION}`,
              )
              e.fatal = true
              finish(e)
              return
            }
            engineVersion = ready.engine_version ?? null
            sendRequest("hello", { protocol_version: PROTOCOL_VERSION }, "ack", cfg.startTimeoutMs)
              .then(() => finish())
              .catch((err) => {
                if (err.code === "protocol_mismatch") err.fatal = true
                finish(err)
              })
          })
        }),
      )
      proc.on("error", (err) => onGone(err.message, null, null))
      proc.on("exit", (code, signal) => onGone(`code ${code}, signal ${signal}`, code, signal))
    })
  }

  function killProcess(proc) {
    try {
      proc.kill()
    } catch {
      // already gone
    }
  }

  function scheduleRestart() {
    if (stopping) return
    const uptime = readyAt ? Date.now() - readyAt : 0
    if (uptime >= cfg.stableAfterMs) failures = 0
    failures += 1
    if (failures > cfg.maxRestarts) {
      setState(STATES.FAILED, `crashed ${failures - 1} times in a row`)
      return
    }
    const delay = cfg.backoffMs[Math.min(failures - 1, cfg.backoffMs.length - 1)]
    setState(STATES.RESTARTING, `attempt ${failures} in ${delay} ms`)
    restartTimer = setTimeout(async () => {
      restartTimer = null
      if (stopping) return
      try {
        await attempt()
        readyAt = Date.now()
        setState(STATES.READY)
      } catch (err) {
        if (stopping) return
        if (err.fatal) {
          setState(STATES.UNAVAILABLE, err.message)
          return
        }
        log.error(`engine :: restart failed :: ${err.message}`)
        // A process that died during the handshake was already reported by
        // `onGone` -> `finish`; there is no exit event left to trigger the next
        // attempt, so schedule it here.
        scheduleRestart()
      }
    }, delay)
  }

  /**
   * Start the engine and wait for the handshake. Rejects when it cannot start;
   * there is no retry for the first start, so the caller can fall back at once.
   * After a successful start, crashes are retried with backoff.
   */
  async function start() {
    if (state !== STATES.STOPPED && state !== STATES.FAILED && state !== STATES.UNAVAILABLE) {
      throw new EngineError("already_started", `engine is ${state}`)
    }
    if (!binaryPath) throw new EngineError("not_found", "no engine binary")
    stopping = false
    failures = 0
    setState(STATES.STARTING)
    try {
      await attempt()
    } catch (err) {
      setState(err.fatal ? STATES.UNAVAILABLE : STATES.FAILED, err.message)
      throw err
    }
    readyAt = Date.now()
    setState(STATES.READY)
  }

  /** Ask the engine to exit; kill it if it has not within the grace period. */
  function stop() {
    stopping = true
    clearTimeout(restartTimer)
    restartTimer = null
    const proc = child
    if (!proc) {
      if (state !== STATES.FAILED && state !== STATES.UNAVAILABLE) setState(STATES.STOPPED)
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const killer = setTimeout(() => killProcess(proc), cfg.stopGraceMs)
      proc.once("exit", () => {
        clearTimeout(killer)
        resolve()
      })
      // The engine also exits when stdin closes, so this works even if
      // `shutdown` never gets through.
      write({ cmd: "shutdown" })
      proc.stdin?.end?.()
    })
  }

  return {
    start,
    stop,
    request,
    scan,
    get state() {
      return state
    },
    get engineVersion() {
      return engineVersion
    },
    on: (name, fn) => emitter.on(name, fn),
    off: (name, fn) => emitter.off(name, fn),
  }
}

let instance = null

/** The running engine, or null. */
export function getEngine() {
  return instance
}

/**
 * Start the shared engine. Resolves to the engine, or rejects (with an
 * EngineError whose `code` says why) so the caller can fall back to the web
 * backend.
 */
export async function startEngine({ args = [], installedPath = null } = {}) {
  if (instance) return instance
  const binaryPath = resolveEnginePath({ installedPath })
  if (!binaryPath) throw new EngineError("not_found", "engine binary not found")
  const engine = createEngine({ binaryPath, args })
  try {
    await engine.start()
  } catch (err) {
    log.error(`engine :: could not start :: ${err.message}`)
    throw err
  }
  instance = engine
  return engine
}

/** Stop the shared engine. Safe to call when it was never started. */
export async function stopEngine() {
  const engine = instance
  instance = null
  if (engine) await engine.stop()
}
