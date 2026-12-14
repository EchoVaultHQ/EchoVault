import { describe, it, expect, vi, beforeEach, afterAll } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const h = vi.hoisted(() => ({
  handlers: {},
  deps: null,
  queue: null,
  notifications: [],
  notifSupported: true,
  checkReady: vi.fn(),
  enhancerSupport: vi.fn(),
  ensureEnhancerAssets: vi.fn(),
  resolveOutputFolder: vi.fn(),
  peekOutputFolder: vi.fn((req) => req || "/default-out"),
  showMessageBox: vi.fn(),
  showOpenDialog: vi.fn(),
  showItemInFolder: vi.fn(),
  psbStart: vi.fn(() => 7),
  psbStop: vi.fn(),
}))

vi.mock("electron", () => {
  class Notification {
    static isSupported() {
      return h.notifSupported
    }
    constructor(opts) {
      this.opts = opts
      h.notifications.push(opts)
    }
    show() {}
  }
  return {
    app: { getPath: vi.fn(() => "/tmp/x") },
    ipcMain: { handle: vi.fn((ch, fn) => (h.handlers[ch] = fn)), on: vi.fn() },
    dialog: { showMessageBox: h.showMessageBox, showOpenDialog: h.showOpenDialog },
    shell: { showItemInFolder: h.showItemInFolder, openExternal: vi.fn() },
    powerSaveBlocker: { start: h.psbStart, stop: h.psbStop },
    Notification,
  }
})

vi.mock("./enhanceQueue.js", () => ({
  createEnhanceQueue: vi.fn((deps) => {
    h.deps = deps
    h.queue = {
      jobs: [],
      add: vi.fn((c) => {
        const created = c.map((x, i) => ({ ...x, id: `job-${h.queue.jobs.length + i + 1}`, state: "queued" }))
        h.queue.jobs.push(...created)
        return created
      }),
      start: vi.fn(),
      cancel: vi.fn(),
      retry: vi.fn(),
      remove: vi.fn(),
      clearFinished: vi.fn(),
      setConcurrency: vi.fn(),
      snapshot: vi.fn(() => ({ jobs: h.queue.jobs, running: false, concurrency: 1, overallPct: 0, etaSec: null })),
    }
    return h.queue
  }),
}))
vi.mock("./enhance.js", () => ({
  startInference: vi.fn(),
  addEnhancedTrack: vi.fn(),
  uniqueOutputPath: vi.fn(),
  moveFile: vi.fn(),
}))
vi.mock("./enhanceOutput.js", () => ({
  resolveOutputFolder: h.resolveOutputFolder,
  peekOutputFolder: h.peekOutputFolder,
}))
vi.mock("./downloader.js", () => ({
  checkReady: h.checkReady,
  enhancerSupport: h.enhancerSupport,
  ensureEnhancerAssets: h.ensureEnhancerAssets,
}))

import { registerEnhanceQueueHandlers, resetEnhanceQueueForTests, cancelEnhanceQueue } from "./enhanceQueueHandlers.js"

// intake sniffs the first bytes, so MP3 fixtures need a real ID3 header
const ID3 = Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00")
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "enhq-"))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const CHANNELS = [
  "enhance:queue-add",
  "enhance:download-engine",
  "enhance:queue-start",
  "enhance:queue-cancel",
  "enhance:queue-retry",
  "enhance:queue-remove",
  "enhance:queue-clear-finished",
  "enhance:queue-set-concurrency",
  "enhance:queue-state",
  "enhance:pick-files",
  "enhance:pick-folder",
  "enhance:pick-output-folder",
  "enhance:resolve-output-folder",
  "enhance:set-output-pref",
  "enhance:reveal",
  "enhance:track",
]

let win
let db
let trackRows

function setup() {
  win = {
    isDestroyed: vi.fn(() => false),
    isFocused: vi.fn(() => false),
    setProgressBar: vi.fn(),
    webContents: { send: vi.fn() },
  }
  trackRows = {}
  db = {
    prepare: vi.fn(() => ({ get: (id) => (typeof id === "number" ? trackRows[id] : undefined) })),
  }
  return registerEnhanceQueueHandlers(win, db, { persistFile: path.join(tmp, "enhance-queue.json") })
}

beforeEach(() => {
  for (const k of Object.keys(h.handlers)) delete h.handlers[k]
  h.notifications.length = 0
  h.notifSupported = true
  vi.clearAllMocks()
  resetEnhanceQueueForTests()
  h.checkReady.mockResolvedValue({ supported: true, ready: true, totalBytes: 0, items: [] })
  h.enhancerSupport.mockReturnValue({ supported: true })
  h.resolveOutputFolder.mockResolvedValue({ path: path.join(tmp, "out"), folderId: 3, created: false, fellBack: false })
  h.ensureEnhancerAssets.mockResolvedValue({ binaryPath: "b", modelPath: "m", configPath: "c" })
  setup()
})

describe("registration", () => {
  it("registers every channel", () => {
    for (const ch of CHANNELS) expect(h.handlers[ch], ch).toBeTypeOf("function")
  })

  it("is a singleton", () => {
    const again = registerEnhanceQueueHandlers(win, db, { persistFile: path.join(tmp, "enhance-queue.json") })
    expect(again).toBe(h.queue)
  })
})

describe("enhance:queue-add", () => {
  it("rejects a lossless path with a reason and queues nothing", async () => {
    const flac = path.join(tmp, "a.flac")
    fs.writeFileSync(flac, "x")
    const res = await h.handlers["enhance:queue-add"]({}, { paths: [flac] })
    expect(res.accepted).toEqual([])
    expect(res.rejected).toEqual([{ name: "a.flac", reason: "lossless" }])
    expect(h.queue.add).not.toHaveBeenCalled()
  })

  it("accepts an mp3 and passes existing inputs to dedupe", async () => {
    const mp3 = path.join(tmp, "b.mp3")
    fs.writeFileSync(mp3, ID3)
    const first = await h.handlers["enhance:queue-add"]({}, { paths: [mp3] })
    expect(first.accepted).toHaveLength(1)
    const second = await h.handlers["enhance:queue-add"]({}, { paths: [mp3] })
    expect(second.accepted).toEqual([])
    expect(second.rejected[0].reason).toBe("duplicate")
  })
})

describe("enhance:queue-start", () => {
  it("returns unsupported-platform and never starts the queue", async () => {
    h.checkReady.mockResolvedValue({ supported: false, ready: false })
    const res = await h.handlers["enhance:queue-start"]()
    expect(res).toEqual({ success: false, error: "unsupported-platform" })
    expect(h.queue.start).not.toHaveBeenCalled()
    expect(h.showMessageBox).not.toHaveBeenCalled()
  })

  it("returns canceled when the download prompt is declined", async () => {
    h.checkReady.mockResolvedValue({ supported: true, ready: false, totalBytes: 50e6 })
    h.showMessageBox.mockResolvedValue({ response: 0 })
    const res = await h.handlers["enhance:queue-start"]()
    expect(res).toEqual({ success: false, canceled: true })
    expect(h.queue.start).not.toHaveBeenCalled()
  })

  it("starts after the prompt is accepted", async () => {
    h.checkReady.mockResolvedValue({ supported: true, ready: false, totalBytes: 50e6 })
    h.showMessageBox.mockResolvedValue({ response: 1 })
    const res = await h.handlers["enhance:queue-start"]()
    expect(res).toEqual({ success: true })
    expect(h.queue.start).toHaveBeenCalledTimes(1)
  })

  it("starts without prompting when assets are ready", async () => {
    const res = await h.handlers["enhance:queue-start"]()
    expect(res.success).toBe(true)
    expect(h.showMessageBox).not.toHaveBeenCalled()
    expect(h.queue.start).toHaveBeenCalledTimes(1)
  })
})

describe("simple queue channels", () => {
  it("forward to the queue", async () => {
    await h.handlers["enhance:queue-cancel"]({}, "j1")
    await h.handlers["enhance:queue-retry"]({}, "j1")
    await h.handlers["enhance:queue-remove"]({}, "j1")
    await h.handlers["enhance:queue-clear-finished"]({})
    await h.handlers["enhance:queue-set-concurrency"]({}, 2)
    expect(h.queue.cancel).toHaveBeenCalledWith("j1")
    expect(h.queue.retry).toHaveBeenCalledWith("j1")
    expect(h.queue.remove).toHaveBeenCalledWith("j1")
    expect(h.queue.clearFinished).toHaveBeenCalled()
    expect(h.queue.setConcurrency).toHaveBeenCalledWith(2)
    expect(h.handlers["enhance:queue-state"]()).toMatchObject({ concurrency: 1 })
  })
})

describe("dialogs, output folder and reveal", () => {
  it("pick-files uses an mp3 filter, multiSelections and no directory", async () => {
    h.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/a.mp3"] })
    expect(await h.handlers["enhance:pick-files"]()).toEqual(["/a.mp3"])
    const opts = h.showOpenDialog.mock.calls[0][1]
    expect(opts.properties).toEqual(["openFile", "multiSelections"])
    expect(opts.filters[0].extensions).toEqual(["mp3"])
  })

  it("pick-files returns [] when canceled", async () => {
    h.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    expect(await h.handlers["enhance:pick-files"]()).toEqual([])
  })

  it("pick-folder opens a directory dialog and returns the chosen path", async () => {
    h.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/music"] })
    expect(await h.handlers["enhance:pick-folder"]()).toEqual(["/music"])
    expect(h.showOpenDialog.mock.calls[0][1].properties).toEqual(["openDirectory"])
  })

  it("pick-folder returns [] when canceled", async () => {
    h.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    expect(await h.handlers["enhance:pick-folder"]()).toEqual([])
  })

  it("pick-output-folder updates the preference used by the queue", async () => {
    h.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/chosen"] })
    expect(await h.handlers["enhance:pick-output-folder"]()).toBe("/chosen")
    expect(h.showOpenDialog.mock.calls[0][1].properties).toEqual(["openDirectory", "createDirectory"])
    await h.deps.resolveOutput()
    expect(h.resolveOutputFolder).toHaveBeenLastCalledWith(db, "/chosen")
  })

  it("pick-output-folder returns null when canceled and keeps the preference", async () => {
    h.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    expect(await h.handlers["enhance:pick-output-folder"]()).toBeNull()
    await h.deps.resolveOutput()
    expect(h.resolveOutputFolder).toHaveBeenLastCalledWith(db, null)
  })

  it("resolve-output-folder records the requested path", async () => {
    const res = await h.handlers["enhance:resolve-output-folder"]({}, "/req")
    expect(h.resolveOutputFolder).toHaveBeenCalledWith(db, "/req")
    expect(res.folderId).toBe(3)
    await h.deps.resolveOutput()
    expect(h.resolveOutputFolder).toHaveBeenLastCalledWith(db, "/req")
  })

  it("reveal shows the file in its folder", async () => {
    await h.handlers["enhance:reveal"]({}, "/x/y.flac")
    expect(h.showItemInFolder).toHaveBeenCalledWith("/x/y.flac")
    expect(await h.handlers["enhance:reveal"]({}, "")).toEqual({ success: false })
  })
})

describe("OS integration", () => {
  it("power blocker starts once and stops with the id", () => {
    h.deps.power.start()
    h.deps.power.start()
    expect(h.psbStart).toHaveBeenCalledTimes(1)
    expect(h.psbStart).toHaveBeenCalledWith("prevent-app-suspension")
    h.deps.power.stop()
    expect(h.psbStop).toHaveBeenCalledWith(7)
  })

  it("drives the taskbar progress bar from state events", () => {
    h.deps.emit("state", { running: true, overallPct: 40 })
    expect(win.setProgressBar).toHaveBeenLastCalledWith(0.4)
    h.deps.emit("state", { running: false, overallPct: 0 })
    expect(win.setProgressBar).toHaveBeenLastCalledWith(-1)
  })

  it("forwards events to the renderer", () => {
    h.deps.emit("batch-done", { done: 0, failed: 0, canceled: 0 })
    expect(win.webContents.send).toHaveBeenCalledWith("enhance:batch-done", { done: 0, failed: 0, canceled: 0 })
  })

  it("notifies on batch-done only when unfocused and supported", () => {
    win.isFocused.mockReturnValue(true)
    h.deps.emit("batch-done", { done: 2, failed: 0, canceled: 0 })
    expect(h.notifications).toHaveLength(0)

    win.isFocused.mockReturnValue(false)
    h.notifSupported = false
    h.deps.emit("batch-done", { done: 2, failed: 0, canceled: 0 })
    expect(h.notifications).toHaveLength(0)

    h.notifSupported = true
    h.deps.emit("batch-done", { done: 2, failed: 1, canceled: 0 })
    expect(h.notifications).toHaveLength(1)
    expect(h.notifications[0].body).toBe("2 enhanced, 1 failed")
  })

  it("emits legacy per-track events for jobs with a trackId only", () => {
    h.deps.emit("job", { id: "j", trackId: 5, state: "running", pct: 30 })
    h.deps.emit("job", { id: "j", trackId: 5, state: "done", newTrack: { id: 9 } })
    h.deps.emit("job", { id: "j", trackId: 5, state: "error", error: "boom" })
    h.deps.emit("job", { id: "k", trackId: null, state: "done", newTrack: { id: 1 } })
    const sent = win.webContents.send.mock.calls
    expect(sent).toContainEqual(["enhance:progress", { trackId: 5, phase: "enhance", pct: 30, message: "Enhancing…" }])
    expect(sent).toContainEqual(["enhance:done", { trackId: 5, newTrack: { id: 9 } }])
    expect(sent).toContainEqual(["enhance:error", { trackId: 5, error: "boom" }])
    expect(sent.filter((c) => c[0] === "enhance:done")).toHaveLength(1)
  })
})

describe("legacy enhance:track", () => {
  const mp3 = path.join(tmp, "legacy.mp3")
  beforeEach(() => fs.writeFileSync(mp3, ID3))

  it("reports unknown track", async () => {
    expect(await h.handlers["enhance:track"]({}, 99)).toEqual({ success: false, error: "Track not found." })
  })

  it("guards unsupported platforms", async () => {
    trackRows[1] = { id: 1, file_path: mp3 }
    h.enhancerSupport.mockReturnValue({ supported: false })
    expect(await h.handlers["enhance:track"]({}, 1)).toEqual({
      success: false,
      error: "AI enhancement is not available on this platform",
    })
  })

  it("rejects lossless tracks", async () => {
    trackRows[2] = { id: 2, file_path: path.join(tmp, "x.flac") }
    expect(await h.handlers["enhance:track"]({}, 2)).toEqual({
      success: false,
      error: "Can't enhance a lossless file",
    })
  })

  it("enqueues by track id and starts the queue", async () => {
    trackRows[3] = { id: 3, file_path: mp3, title: "T", artist: "A" }
    const res = await h.handlers["enhance:track"]({}, 3)
    expect(res).toEqual({ success: true, queued: true })
    expect(h.queue.add.mock.calls[0][0][0]).toMatchObject({ trackId: 3, title: "T" })
    expect(h.queue.start).toHaveBeenCalled()
  })

  it("removes the queued job when the download is declined", async () => {
    trackRows[4] = { id: 4, file_path: mp3, title: "T", artist: "A" }
    h.checkReady.mockResolvedValue({ supported: true, ready: false })
    h.showMessageBox.mockResolvedValue({ response: 0 })
    const res = await h.handlers["enhance:track"]({}, 4)
    expect(res).toEqual({ success: false, canceled: true })
    expect(h.queue.remove).toHaveBeenCalled()
  })

  it("wraps addEnhancedTrack with the source track row", async () => {
    const { addEnhancedTrack } = await import("./enhance.js")
    addEnhancedTrack.mockResolvedValue({ id: 50 })
    trackRows[6] = { id: 6, title: "S" }
    const out = await h.deps.addEnhancedTrack({ flacPath: "/o.flac", folderId: 3, sourceTitle: "S", sourceArtist: "A", trackId: 6 })
    expect(out).toEqual({ id: 50 })
    expect(addEnhancedTrack).toHaveBeenCalledWith(db, {
      flacPath: "/o.flac",
      folderId: 3,
      sourceTrack: { id: 6, title: "S" },
      sourceTitle: "S",
      sourceArtist: "A",
    })
  })
})

describe("output preference and queue-add", () => {
  const mp3 = path.join(tmp, "pref.mp3")
  beforeEach(() => fs.writeFileSync(mp3, ID3))

  it("set-output-pref reaches the queue and the add pre-check without creating anything", async () => {
    await h.handlers["enhance:set-output-pref"]({}, "/saved")
    const res = await h.handlers["enhance:queue-add"]({}, { paths: [mp3] })
    expect(res.accepted).toHaveLength(1)
    expect(h.peekOutputFolder).toHaveBeenLastCalledWith("/saved")
    expect(h.resolveOutputFolder).not.toHaveBeenCalled()
    await h.deps.resolveOutput()
    expect(h.resolveOutputFolder).toHaveBeenLastCalledWith(db, "/saved")
  })

  it("set-output-pref ignores non-string values", async () => {
    await h.handlers["enhance:set-output-pref"]({}, "/saved")
    await h.handlers["enhance:set-output-pref"]({}, null)
    await h.deps.resolveOutput()
    expect(h.resolveOutputFolder).toHaveBeenLastCalledWith(db, null)
  })

  it("the menu path honours the saved preference when starting", async () => {
    trackRows[3] = { id: 3, file_path: mp3, title: "T", artist: "A" }
    await h.handlers["enhance:set-output-pref"]({}, "/saved")
    await h.handlers["enhance:track"]({}, 3)
    expect(h.peekOutputFolder).toHaveBeenCalledWith("/saved")
    await h.deps.resolveOutput()
    expect(h.resolveOutputFolder).toHaveBeenLastCalledWith(db, "/saved")
  })

  it("queue-add returns an error result instead of throwing", async () => {
    h.peekOutputFolder.mockImplementationOnce(() => {
      throw new Error("nope")
    })
    const res = await h.handlers["enhance:queue-add"]({}, { paths: [mp3] })
    expect(res).toMatchObject({ success: false, error: "nope", accepted: [] })
  })

  it("resolve-output-folder reports failure as a result", async () => {
    h.resolveOutputFolder.mockRejectedValueOnce(new Error("No writable output folder"))
    const res = await h.handlers["enhance:resolve-output-folder"]({}, "/x")
    expect(res).toEqual({ path: null, error: "No writable output folder" })
  })

  it("passes reserved paths to uniqueOutputPath", async () => {
    const { uniqueOutputPath } = await import("./enhance.js")
    h.deps.uniqueOutputPath("/o", "/i/a.mp3", (p) => p === "/o/a_reconstructed.flac")
    const exists = uniqueOutputPath.mock.calls.at(-1)[2]
    expect(exists("/o/a_reconstructed.flac")).toBe(true)
  })
})

describe("legacy cancel handling", () => {
  it("tells the legacy store a canceled job is over", () => {
    h.deps.emit("job", { id: "j", trackId: 5, state: "canceled" })
    expect(win.webContents.send).toHaveBeenCalledWith("enhance:error", { trackId: 5, canceled: true })
  })

  it("removing a queued job with a trackId clears its legacy state", async () => {
    h.queue.jobs.push({ id: "job-9", trackId: 8, state: "queued" })
    await h.handlers["enhance:queue-remove"]({}, "job-9")
    expect(win.webContents.send).toHaveBeenCalledWith("enhance:error", { trackId: 8, canceled: true })
  })

  it("cancelEnhanceQueue cancels everything (quit hook)", () => {
    cancelEnhanceQueue()
    expect(h.queue.cancel).toHaveBeenCalledWith()
  })
})

describe("start robustness", () => {
  const mp3 = path.join(tmp, "start.mp3")
  beforeEach(() => fs.writeFileSync(mp3, ID3))

  it("shares one start (and one prompt) between concurrent callers", async () => {
    h.checkReady.mockResolvedValue({ supported: true, ready: false, totalBytes: 1e6 })
    let release
    h.showMessageBox.mockReturnValue(new Promise((r) => (release = r)))
    const a = h.handlers["enhance:queue-start"]()
    const b = h.handlers["enhance:queue-start"]()
    release({ response: 1 })
    await Promise.all([a, b])
    expect(h.showMessageBox).toHaveBeenCalledTimes(1)
    expect(h.queue.start).toHaveBeenCalledTimes(1)
  })

  it("skips the prompt when the queue is already running", async () => {
    h.checkReady.mockResolvedValue({ supported: true, ready: false, totalBytes: 1e6 })
    h.queue.snapshot.mockReturnValue({ jobs: [], running: true, concurrency: 1, overallPct: 0, etaSec: null })
    const res = await h.handlers["enhance:queue-start"]()
    expect(res).toEqual({ success: true })
    expect(h.showMessageBox).not.toHaveBeenCalled()
  })

  it("enhance:track removes its job when starting throws", async () => {
    trackRows[4] = { id: 4, file_path: mp3, title: "T", artist: "A" }
    h.checkReady.mockRejectedValue(new Error("disk"))
    const res = await h.handlers["enhance:track"]({}, 4)
    expect(res).toEqual({ success: false, error: "disk" })
    expect(h.queue.remove).toHaveBeenCalled()
  })
})
