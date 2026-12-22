import { describe, it, expect, vi, beforeEach } from "vitest"
import { EventEmitter } from "node:events"

const h = vi.hoisted(() => ({
  handlers: {},
  sent: [],
  startEngine: vi.fn(),
  stopEngine: vi.fn(),
  getEngine: vi.fn(),
  engineStatus: vi.fn(),
  installEngine: vi.fn(),
}))

vi.mock("electron", () => ({
  app: { getPath: () => `${process.env.TMPDIR || process.env.TEMP || "/tmp"}/echovault-handlers-test` },
  ipcMain: { handle: vi.fn((ch, fn) => (h.handlers[ch] = fn)) },
}))
vi.mock("./engine.js", () => ({
  startEngine: h.startEngine,
  stopEngine: h.stopEngine,
  getEngine: h.getEngine,
  PROTOCOL_VERSION: 1,
  EngineError: class EngineError extends Error {
    constructor(code, message) {
      super(message ?? code)
      this.code = code
    }
  },
}))
vi.mock("./engineInstall.js", () => ({
  engineStatus: h.engineStatus,
  installEngine: h.installEngine,
  installedEnginePath: () => "/data/engine/1/engine",
}))

import { registerEngineHandlers } from "./engineHandlers.js"
import { leaseEngine, releaseEngine } from "./engineLease.js"
import { EngineError } from "./engine.js"

const win = { isDestroyed: () => false, webContents: { send: (...a) => h.sent.push(a) } }

function fakeEngine() {
  const e = new EventEmitter()
  e.request = vi.fn(async () => ({ event: "ack" }))
  e.engineVersion = "1.2.3"
  e.state = "ready"
  return e
}
const call = (ch, ...args) => h.handlers[ch]({}, ...args)

beforeEach(() => {
  vi.clearAllMocks()
  h.sent.length = 0
  h.getEngine.mockReturnValue(null)
  registerEngineHandlers(win)
})

describe("engine features", () => {
  it("reports no Phase 4 features for an engine that does not know the commands", async () => {
    const engine = fakeEngine()
    engine.request.mockRejectedValue(new EngineError("bad_request", "unknown command"))
    h.startEngine.mockResolvedValue(engine)
    expect((await call("engine:start")).features).toEqual({ phase4: false })
  })

  it("gives an analysis longer than an ordinary request", async () => {
    const engine = fakeEngine()
    h.getEngine.mockReturnValue(engine)
    await call("engine:request", "analyze", { path: "x" })
    expect(engine.request).toHaveBeenCalledWith("analyze", { path: "x" }, { reply: "analysis", timeoutMs: 120000 })
  })
})

describe("engine:request", () => {
  it("refuses a command that is not part of the playback surface", async () => {
    const engine = fakeEngine()
    h.getEngine.mockReturnValue(engine)
    for (const cmd of ["shutdown", "hello", "ping", "rm -rf", "scan", undefined]) {
      const r = await call("engine:request", cmd, {})
      expect(r).toMatchObject({ ok: false, code: "bad_request" })
    }
    expect(engine.request).not.toHaveBeenCalled()
  })

  it("passes allowed commands and their fields through", async () => {
    const engine = fakeEngine()
    h.getEngine.mockReturnValue(engine)
    const r = await call("engine:request", "seek", { position_ms: 1500 })
    expect(r).toEqual({ ok: true, reply: { event: "ack" } })
    expect(engine.request).toHaveBeenCalledWith("seek", { position_ms: 1500 }, undefined)
  })

  it("waits for `devices` rather than `ack` on list_devices", async () => {
    const engine = fakeEngine()
    h.getEngine.mockReturnValue(engine)
    await call("engine:request", "list_devices", {})
    expect(engine.request).toHaveBeenCalledWith("list_devices", {}, { reply: "devices" })
  })

  it("says so when the engine is not running", async () => {
    expect(await call("engine:request", "play", {})).toMatchObject({ ok: false, code: "not_running" })
  })

  it("turns the engine's error into a plain result with its code", async () => {
    const engine = fakeEngine()
    engine.request.mockRejectedValue(new EngineError("file_not_found", "no such file"))
    h.getEngine.mockReturnValue(engine)
    expect(await call("engine:request", "load", { path: "x" })).toEqual({
      ok: false,
      code: "file_not_found",
      message: "no such file",
    })
  })
})

describe("engine:start", () => {
  it("starts from the installed copy and forwards events and state to the window", async () => {
    const engine = fakeEngine()
    h.startEngine.mockResolvedValue(engine)
    expect(await call("engine:start")).toEqual({ ok: true, version: "1.2.3", protocolVersion: 1, features: { phase4: true } })
    expect(h.startEngine).toHaveBeenCalledWith({ installedPath: "/data/engine/1/engine" })
    engine.emit("event", { event: "position", position_ms: 100 })
    engine.emit("state", { state: "restarting" })
    expect(h.sent).toEqual([
      ["engine:event", { event: "position", position_ms: 100 }],
      ["engine:state", { state: "restarting" }],
    ])
  })

  it("does not forward twice when started again while it runs", async () => {
    const engine = fakeEngine()
    h.startEngine.mockResolvedValue(engine)
    await call("engine:start")
    h.getEngine.mockReturnValue(engine)
    await call("engine:start")
    engine.emit("event", { event: "ended" })
    expect(h.sent).toHaveLength(1)
  })

  it("reports a failed start as a result, so the caller can fall back", async () => {
    h.startEngine.mockRejectedValue(new EngineError("not_found", "engine binary not found"))
    expect(await call("engine:start")).toEqual({ ok: false, code: "not_found", message: "engine binary not found" })
  })

  it("does not send to a window that is gone", async () => {
    const engine = fakeEngine()
    h.startEngine.mockResolvedValue(engine)
    await call("engine:start")
    win.isDestroyed = () => true
    engine.emit("event", { event: "ended" })
    win.isDestroyed = () => false
    expect(h.sent).toHaveLength(0)
  })
})

describe("engine:install and engine:status", () => {
  it("shares one download between simultaneous callers and relays progress", async () => {
    let finish
    h.installEngine.mockImplementation(
      (onProgress) =>
        new Promise((resolve) => {
          onProgress({ phase: "download", pct: 40 })
          finish = resolve
        })
    )
    const a = call("engine:install")
    const b = call("engine:install")
    finish()
    expect(await a).toEqual({ ok: true })
    expect(await b).toEqual({ ok: true })
    expect(h.installEngine).toHaveBeenCalledTimes(1)
    expect(h.sent).toEqual([["engine:install-progress", { phase: "download", pct: 40 }]])
  })

  it("allows a retry after a failure", async () => {
    h.installEngine.mockRejectedValueOnce(new Error("checksum mismatch")).mockResolvedValueOnce("/p")
    expect(await call("engine:install")).toMatchObject({ ok: false, message: "checksum mismatch" })
    expect(await call("engine:install")).toEqual({ ok: true })
  })

  it("adds the process state to the status", async () => {
    h.engineStatus.mockResolvedValue({ supported: true, installed: true })
    h.getEngine.mockReturnValue(fakeEngine())
    expect(await call("engine:status")).toEqual({ supported: true, installed: true, state: "ready" })
  })
})

describe("engine:stop", () => {
  it("stops the engine", async () => {
    expect(await call("engine:stop")).toEqual({ ok: true })
    expect(h.stopEngine).toHaveBeenCalled()
  })

  it("leaves the engine running for a loudness scan that still holds it, but silences it", async () => {
    const engine = fakeEngine()
    h.startEngine.mockResolvedValue(engine)
    h.getEngine.mockReturnValue(engine)
    await leaseEngine("scan") // the scan got there first
    await call("engine:start")
    h.stopEngine.mockClear()
    expect(await call("engine:stop")).toEqual({ ok: true })
    expect(h.stopEngine).not.toHaveBeenCalled()
    expect(engine.request).toHaveBeenCalledWith("stop")
    await releaseEngine("scan") // the scan finishes: now it ends
    expect(h.stopEngine).toHaveBeenCalledTimes(1)
  })
})

describe("engine started by the loudness scan first", () => {
  it("still forwards events once playback starts it", async () => {
    const engine = fakeEngine()
    h.startEngine.mockResolvedValue(engine)
    h.getEngine.mockReturnValue(engine) // already running when playback asks
    await leaseEngine("scan")
    await call("engine:start")
    engine.emit("event", { event: "position", position_ms: 5 })
    expect(h.sent).toEqual([["engine:event", { event: "position", position_ms: 5 }]])
    await releaseEngine("scan")
    await call("engine:stop")
  })

  it("does not send playback-only commands for scan", async () => {
    const engine = fakeEngine()
    h.getEngine.mockReturnValue(engine)
    expect(await call("engine:request", "scan", { paths: ["/a.flac"] })).toMatchObject({ ok: false, code: "bad_request" })
  })
})
