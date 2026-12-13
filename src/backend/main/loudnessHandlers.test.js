import { describe, it, expect, vi, beforeEach } from "vitest"

const h = vi.hoisted(() => ({
  handlers: {},
  sent: [],
  engineStatus: vi.fn(),
  leaseEngine: vi.fn(),
  releaseEngine: vi.fn(),
  store: null,
  captured: null,
}))

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn((ch, fn) => (h.handlers[ch] = fn)) } }))
vi.mock("../../logger.js", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("./engine.js", () => ({
  EngineError: class EngineError extends Error {
    constructor(code, message) {
      super(message ?? code)
      this.code = code
    }
  },
}))
vi.mock("./engineLease.js", () => ({ leaseEngine: h.leaseEngine, releaseEngine: h.releaseEngine }))
vi.mock("./engineInstall.js", () => ({
  engineStatus: h.engineStatus,
  installedEnginePath: () => "/data/engine/1/engine",
}))
vi.mock("./engineHandlers.js", () => ({ attachEngineForwarding: vi.fn() }))
vi.mock("./loudnessStore.js", () => ({ createLoudnessStore: () => h.store }))
vi.mock("./loudnessScan.js", async (orig) => {
  const real = await orig()
  return {
    ...real,
    createLoudnessScan: (deps) => {
      h.captured = deps
      return real.createLoudnessScan(deps)
    },
  }
})

import { registerLoudnessHandlers, getLoudnessScan, resetLoudnessForTests } from "./loudnessHandlers.js"
import { attachEngineForwarding } from "./engineHandlers.js"

const win = { isDestroyed: () => false, webContents: { send: (...a) => h.sent.push(a) } }
const call = (ch, ...args) => h.handlers[ch]({}, ...args)

beforeEach(() => {
  vi.clearAllMocks()
  resetLoudnessForTests()
  h.sent.length = 0
  h.engineStatus.mockResolvedValue({ supported: true, installed: true })
  h.store = {
    candidates: vi.fn(() => []),
    counts: vi.fn(() => ({ total: 10, scanned: 4, measured: 3 })),
    saveTrack: vi.fn(),
    saveAlbum: vi.fn(),
    reset: vi.fn(),
    replayGainFor: vi.fn(() => ({ track_gain_db: -3 })),
  }
})

describe("loudness handlers", () => {
  it("registers once and exposes the scan", () => {
    const a = registerLoudnessHandlers(win, {})
    expect(registerLoudnessHandlers(win, {})).toBe(a)
    expect(getLoudnessScan()).toBe(a)
  })

  it("reports how much is measured, the scan's state, and whether the engine is there", async () => {
    registerLoudnessHandlers(win, {})
    expect(await call("loudness:status")).toMatchObject({
      library: { total: 10, scanned: 4, measured: 3 },
      scan: { phase: "idle", total: 0, done: 0 },
      engineSupported: true,
      engineInstalled: true,
    })
    h.engineStatus.mockResolvedValue({ supported: true, installed: false })
    expect((await call("loudness:status")).engineInstalled).toBe(false)
    h.engineStatus.mockRejectedValue(new Error("boom"))
    expect(await call("loudness:status")).toMatchObject({ engineSupported: false, engineInstalled: false })
  })

  it("starts the scan with the engine leased as 'scan', and forwards its events", async () => {
    h.store.candidates.mockReturnValue([{ id: 1, file_path: "/a.flac", title: "A", album: "X", folder_id: 1, loudness_scanned_at: null }])
    const engine = { scan: vi.fn(async (paths, { onFile }) => (onFile({ path: paths[0], loudness: { integrated_lufs: -14, replaygain_gain_db: -4, true_peak: 0.9 } }), { files: [], album: { replaygain_gain_db: -4, peak: 0.9 } })) }
    h.leaseEngine.mockResolvedValue(engine)
    h.releaseEngine.mockResolvedValue(true)
    registerLoudnessHandlers(win, {})
    expect(await call("loudness:start")).toEqual({ ok: true, started: true, total: 1 })
    await getLoudnessScan().whenIdle()
    expect(h.leaseEngine).toHaveBeenCalledWith("scan", { installedPath: "/data/engine/1/engine" })
    expect(attachEngineForwarding).toHaveBeenCalledWith(engine, win)
    expect(h.releaseEngine).toHaveBeenCalledWith("scan")
    expect(h.sent.map(([ch]) => ch)).toContain("loudness:progress")
    expect(h.sent.at(-1)[1]).toMatchObject({ phase: "done", done: 1, total: 1 })
  })

  it("says why it cannot start when the engine is missing or unsupported", async () => {
    h.store.candidates.mockReturnValue([{ id: 1, file_path: "/a.flac", album: "X", folder_id: 1, loudness_scanned_at: null }])
    registerLoudnessHandlers(win, {})
    h.engineStatus.mockResolvedValue({ supported: true, installed: false })
    expect(await call("loudness:start")).toMatchObject({ ok: false, code: "not_installed" })
    h.engineStatus.mockResolvedValue({ supported: false, installed: false })
    expect(await call("loudness:start")).toMatchObject({ ok: false, code: "unsupported" })
    expect(h.leaseEngine).not.toHaveBeenCalled()
  })

  it("cancels and resets through the scan", async () => {
    registerLoudnessHandlers(win, {})
    expect(await call("loudness:cancel")).toEqual({ ok: true, running: false })
    expect(await call("loudness:reset")).toEqual({ ok: true })
    expect(h.store.reset).toHaveBeenCalled()
  })

  it("gives the player the values for a file, and nothing for a bad argument", async () => {
    registerLoudnessHandlers(win, {})
    expect(await call("loudness:replaygain", "/a.flac")).toEqual({ track_gain_db: -3 })
    expect(h.store.replayGainFor).toHaveBeenCalledWith("/a.flac")
    h.store.replayGainFor.mockClear()
    expect(await call("loudness:replaygain", { evil: true })).toBeNull()
    expect(await call("loudness:replaygain", undefined)).toBeNull()
    expect(h.store.replayGainFor).not.toHaveBeenCalled()
  })

  it("does not send to a window that is gone", async () => {
    registerLoudnessHandlers(win, {})
    win.isDestroyed = () => true
    h.captured.emit({ phase: "scanning" })
    win.isDestroyed = () => false
    expect(h.sent).toHaveLength(0)
  })
})
