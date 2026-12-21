import fs from "node:fs"
import path from "node:path"
import { EventEmitter } from "node:events"
import { spawn as nodeSpawn } from "node:child_process"
import log from "../../logger.js"

export const APPLE_HELPER_PROTOCOL_VERSION = 1
export const APPLE_HELPER_BINARY = "echovault-apple-helper"

const DEFAULTS = {
  startTimeoutMs: 10000,
  requestTimeoutMs: 90000, // sign-in step_wait can be up to 60s
  backoffMs: [500, 1000, 2000, 4000, 8000],
  stableAfterMs: 30000,
  maxRestarts: 5,
  stopGraceMs: 2000,
}

export const HELPER_STATES = {
  STOPPED: "stopped",
  STARTING: "starting",
  READY: "ready",
  RESTARTING: "restarting",
  FAILED: "failed",
  UNAVAILABLE: "unavailable",
}

export class AppleHelperError extends Error {
  constructor(code, message) {
    super(message ?? code)
    this.name = "AppleHelperError"
    this.code = code
  }
}

/**
 * Convert a Windows absolute path (e.g. C:\foo\bar) to a WSL DrvFs path (/mnt/c/foo/bar).
 */
export function toWslPath(winPath) {
  if (typeof winPath !== "string") return winPath
  const m = winPath.match(/^([A-Za-z]):[\\/](.*)$/)
  if (!m) return winPath.replace(/\\/g, "/")
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, "/")}`
}

/**
 * Locate the bundled Linux x86_64 `echovault-apple-helper` binary.
 * Development can override with ECHOVAULT_APPLE_HELPER_PATH; packaged builds
 * ship it in `<resources>/apple/echovault-apple-helper`.
 */
export function resolveAppleHelperPath({
  env = process.env,
  resourcesPath = process.resourcesPath,
  appPath = null,
  binaryName = APPLE_HELPER_BINARY,
  exists = fs.existsSync,
} = {}) {
  const override = env.ECHOVAULT_APPLE_HELPER_PATH
  if (override) {
    if (exists(override)) return override
    log.warn(`appleSidecar :: ECHOVAULT_APPLE_HELPER_PATH does not exist: ${override}`)
  }
  const candidates = [
    resourcesPath ? path.join(resourcesPath, "apple", binaryName) : null,
    appPath ? path.join(appPath, "resources", "apple", binaryName) : null,
    appPath ? path.join(appPath, "apple-helper", "dist", binaryName) : null,
    appPath ? path.join(appPath, "apple-helper", "target", "release", binaryName) : null,
  ].filter(Boolean)
  for (const p of candidates) {
    if (exists(p)) return p
  }
  return null
}

/**
 * Build the spawn command + args for either Linux native or Windows WSL2 mode.
 */
export function buildSpawnSpec({ mode, binaryPath, distro = null }) {
  if (mode === "win-wsl2") {
    if (!distro) throw new Error("WSL2 distro is required for win-wsl2 mode")
    return {
      command: "wsl.exe",
      args: ["-d", distro, "--", toWslPath(binaryPath)],
    }
  }
  return {
    command: binaryPath,
    args: [],
  }
}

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
 * Process manager for `echovault-apple-helper` (Linux native or Windows WSL2).
 * Mirrors `engine.js` JSON-lines stdin/stdout supervision.
 */
export function createAppleSidecar({
  mode,
  binaryPath,
  distro = null,
  spawn = nodeSpawn,
  timing = {},
} = {}) {
  const cfg = { ...DEFAULTS, ...timing }
  const emitter = new EventEmitter()

  let state = HELPER_STATES.STOPPED
  let child = null
  let nextId = 1
  const pending = new Map()
  let stopping = false
  let restartTimer = null
  let failures = 0
  let readyAt = 0

  function setState(next, reason) {
    if (state === next) return
    state = next
    emitter.emit("state", { state: next, reason })
  }

  function rejectAllPending(err) {
    for (const [, entry] of pending) {
      clearTimeout(entry.timer)
      entry.reject(err)
    }
    pending.clear()
  }

  function writeLine(obj) {
    if (!child?.stdin?.writable) {
      throw new AppleHelperError("not_running", "Apple helper is not running")
    }
    child.stdin.write(`${JSON.stringify(obj)}\n`)
  }

  function handleMessage(msg) {
    if (msg.event === "ready") {
      if (msg.protocol_version !== APPLE_HELPER_PROTOCOL_VERSION) {
        setState(HELPER_STATES.UNAVAILABLE, "protocol_mismatch")
        stop()
        return
      }
      send("hello", { protocol_version: APPLE_HELPER_PROTOCOL_VERSION })
        .then(() => {
          readyAt = Date.now()
          setState(HELPER_STATES.READY)
        })
        .catch((err) => {
          log.warn("appleSidecar :: hello failed:", err.message)
          setState(HELPER_STATES.FAILED, err.message)
        })
      return
    }

    if (msg.id != null && pending.has(msg.id)) {
      const entry = pending.get(msg.id)
      pending.delete(msg.id)
      clearTimeout(entry.timer)
      if (msg.event === "error") {
        entry.reject(new AppleHelperError(msg.code || "error", msg.message || "helper error"))
      } else {
        entry.resolve(msg)
      }
      return
    }

    emitter.emit("event", msg)
  }

  function scheduleRestart(reason) {
    if (stopping || state === HELPER_STATES.UNAVAILABLE) return
    if (readyAt && Date.now() - readyAt >= cfg.stableAfterMs) {
      failures = 0
    }
    failures += 1
    if (failures > cfg.maxRestarts) {
      setState(HELPER_STATES.FAILED, reason || "max_restarts")
      return
    }
    const delay = cfg.backoffMs[Math.min(failures - 1, cfg.backoffMs.length - 1)]
    setState(HELPER_STATES.RESTARTING, reason)
    restartTimer = setTimeout(() => {
      restartTimer = null
      start()
    }, delay)
  }

  function start() {
    if (child || stopping) return
    if (!binaryPath) {
      setState(HELPER_STATES.UNAVAILABLE, "binary_missing")
      return
    }
    stopping = false
    setState(HELPER_STATES.STARTING)
    const spec = buildSpawnSpec({ mode, binaryPath, distro })
    log.info(`appleSidecar :: spawning (${mode}): ${spec.command} ${spec.args.join(" ")}`)

    let proc
    try {
      proc = spawn(spec.command, spec.args, {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      })
    } catch (err) {
      log.error("appleSidecar :: spawn failed:", err.message)
      scheduleRestart(err.message)
      return
    }

    child = proc
    const startTimer = setTimeout(() => {
      if (state === HELPER_STATES.STARTING) {
        log.warn("appleSidecar :: startup timed out")
        proc.kill()
      }
    }, cfg.startTimeoutMs)

    proc.stdout.on(
      "data",
      lineSplitter((line) => {
        try {
          const msg = JSON.parse(line)
          if (msg.event === "ready") clearTimeout(startTimer)
          handleMessage(msg)
        } catch (err) {
          log.warn("appleSidecar :: invalid JSON from helper:", err.message)
        }
      })
    )

    proc.stderr.on(
      "data",
      lineSplitter((line) => {
        log.info(`apple-helper :: ${line}`)
      })
    )

    proc.on("exit", (code, signal) => {
      clearTimeout(startTimer)
      child = null
      rejectAllPending(new AppleHelperError("exited", `helper exited (${code ?? signal})`))
      if (!stopping) {
        scheduleRestart(`exit_${code ?? signal}`)
      } else {
        setState(HELPER_STATES.STOPPED)
      }
    })
  }

  function send(cmd, payload = {}, timeoutMs = cfg.requestTimeoutMs) {
    return new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new AppleHelperError("timeout", `${cmd} timed out`))
      }, timeoutMs)
      pending.set(id, { resolve, reject, timer })
      try {
        writeLine({ id, cmd, ...payload })
      } catch (err) {
        clearTimeout(timer)
        pending.delete(id)
        reject(err)
      }
    })
  }

  async function stop() {
    stopping = true
    if (restartTimer) {
      clearTimeout(restartTimer)
      restartTimer = null
    }
    const proc = child
    if (!proc) {
      setState(HELPER_STATES.STOPPED)
      return
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try { proc.kill() } catch { /* ignore */ }
        resolve()
      }, cfg.stopGraceMs)
      proc.once("exit", () => {
        clearTimeout(t)
        resolve()
      })
      try {
        writeLine({ cmd: "shutdown" })
        proc.stdin.end()
      } catch {
        // ignore closed pipe
      }
    })
    child = null
    setState(HELPER_STATES.STOPPED)
  }

  return {
    getState: () => state,
    getSpawnInfo: () => ({ mode, binaryPath, distro }),
    on: (event, fn) => emitter.on(event, fn),
    off: (event, fn) => emitter.off(event, fn),
    start,
    send,
    stop,
  }
}
