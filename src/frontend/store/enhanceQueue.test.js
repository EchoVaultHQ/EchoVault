import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useEnhanceQueueStore } from "./enhanceQueue.js"
import { useEnhanceStore } from "./enhance.js"
import { usePlaylistsStore } from "./playlists.js"
import en from "../../locales/en.json"
import ja from "../../locales/ja.json"

function flatten(obj, prefix = "") {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

describe("useEnhanceQueueStore", () => {
  let handlers
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
    handlers = {}
    for (const [name, key] of [
      ["onEnhanceJob", "job"],
      ["onEnhanceState", "state"],
      ["onEnhanceBatchDone", "batch"],
      ["onEnhanceDownloadProgress", "download"],
    ]) {
      window.api[name].mockImplementation((cb) => {
        handlers[key] = cb
        return () => {}
      })
    }
    window.api.enhanceQueueState.mockResolvedValue({
      jobs: [{ id: "a", state: "queued", pct: 0 }],
      running: false,
      concurrency: 2,
      overallPct: 0,
      etaSec: null,
    })
    window.api.enhanceCheckReady.mockResolvedValue({ ready: true, supported: true, totalBytes: 5, items: [] })
  })

  it("init wires listeners once and loads state", async () => {
    const store = useEnhanceQueueStore()
    await store.init()
    await store.init()
    expect(window.api.onEnhanceJob).toHaveBeenCalledTimes(1)
    expect(window.api.onEnhanceState).toHaveBeenCalledTimes(1)
    expect(window.api.onEnhanceBatchDone).toHaveBeenCalledTimes(1)
    expect(window.api.onEnhanceDownloadProgress).toHaveBeenCalledTimes(1)
    expect(store.jobs).toHaveLength(1)
    expect(store.concurrency).toBe(2)
  })

  it("addFiles maps paths then adds and stores rejected", async () => {
    window.api.pathForFile.mockImplementation((f) => `/m/${f.name}`)
    window.api.enhanceQueueAdd.mockResolvedValue({
      accepted: [{ id: "x", state: "queued" }],
      rejected: [{ name: "b.flac", reason: "lossless" }],
    })
    const store = useEnhanceQueueStore()
    await store.addFiles([{ name: "a.mp3" }, { name: "b.flac" }])
    expect(window.api.pathForFile).toHaveBeenCalledTimes(2)
    expect(window.api.enhanceQueueAdd).toHaveBeenCalledWith({ paths: ["/m/a.mp3", "/m/b.flac"] })
    expect(store.rejected).toEqual([{ name: "b.flac", reason: "lossless" }])
  })

  it("job events update known jobs and insert unknown ones", async () => {
    const store = useEnhanceQueueStore()
    await store.init()
    handlers.job({ id: "a", state: "running", pct: 40 })
    expect(store.jobs.find((j) => j.id === "a").pct).toBe(40)
    handlers.job({ id: "z", state: "queued", pct: 0 })
    expect(store.jobs.map((j) => j.id)).toEqual(["a", "z"])
  })

  it("done triggers completedCount and addTrack once, only with playlistId", async () => {
    const store = useEnhanceQueueStore()
    const legacy = useEnhanceStore()
    const playlists = usePlaylistsStore()
    const addTrack = vi.spyOn(playlists, "addTrack").mockResolvedValue()
    await store.init()
    handlers.job({ id: "a", state: "done", pct: 100, newTrack: { id: 9 } })
    expect(legacy.completedCount).toBe(1)
    expect(addTrack).not.toHaveBeenCalled()

    store.setPlaylistId(5)
    handlers.job({ id: "b", state: "done", pct: 100, newTrack: { id: 10 } })
    handlers.job({ id: "b", state: "done", pct: 100, newTrack: { id: 10 } })
    expect(legacy.completedCount).toBe(2)
    expect(addTrack).toHaveBeenCalledTimes(1)
    expect(addTrack).toHaveBeenCalledWith(5, { id: 10 })
  })

  it("download progress is surfaced and cleared on batch-done", async () => {
    const store = useEnhanceQueueStore()
    await store.init()
    handlers.download({ phase: "download", pct: 30, message: "m" })
    expect(store.engine.download).toEqual({ pct: 30, message: "m" })
    handlers.batch({ done: 1, failed: 0, canceled: 0 })
    expect(store.engine.download).toBeNull()
  })

  it("ensureOutputFolder stores and persists the resolved path", async () => {
    window.api.resolveEnhanceOutputFolder.mockResolvedValue({ path: "/out", folderId: 1, created: false, fellBack: false })
    const store = useEnhanceQueueStore()
    await store.ensureOutputFolder()
    expect(window.api.resolveEnhanceOutputFolder).toHaveBeenCalledWith(null)
    expect(store.outputDir).toBe("/out")
    expect(localStorage.getItem("enhanceOutputDir")).toBe("/out")
  })

  it("pushes the saved output folder to main on init without resolving it", async () => {
    localStorage.setItem("enhanceOutputDir", "/saved")
    const store = useEnhanceQueueStore()
    await store.init()
    expect(window.api.setEnhanceOutputPref).toHaveBeenCalledWith("/saved")
    expect(window.api.resolveEnhanceOutputFolder).not.toHaveBeenCalled()
  })

  it("marks the engine as checked once the first status check returns, even on failure", async () => {
    window.api.enhanceCheckReady.mockRejectedValueOnce(new Error("boom"))
    const store = useEnhanceQueueStore()
    expect(store.engine.checked).toBe(false)
    await store.refreshEngine()
    expect(store.engine.checked).toBe(true)
  })

  it("refreshes the engine status when a batch finishes", async () => {
    window.api.enhanceCheckReady.mockResolvedValueOnce({ ready: false, supported: true, totalBytes: 9, items: [] })
    const store = useEnhanceQueueStore()
    await store.init()
    expect(store.engine.ready).toBe(false)
    window.api.enhanceCheckReady.mockResolvedValueOnce({ ready: true, supported: true, totalBytes: 9, items: [] })
    handlers.batch({ done: 1, failed: 0, canceled: 0 })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.engine.ready).toBe(true)
  })

  it("keeps the saved folder when main only fell back to another one", async () => {
    localStorage.setItem("enhanceOutputDir", "/saved")
    window.api.resolveEnhanceOutputFolder.mockResolvedValue({ path: "/fallback", folderId: 1, fellBack: true })
    const store = useEnhanceQueueStore()
    await store.ensureOutputFolder()
    expect(store.outputDir).toBe("/saved")
    expect(localStorage.getItem("enhanceOutputDir")).toBe("/saved")
  })

  it("toasts and aborts start when the output folder can't be resolved", async () => {
    window.api.resolveEnhanceOutputFolder.mockResolvedValue({ path: null, error: "No writable output folder" })
    const store = useEnhanceQueueStore()
    const res = await store.start()
    expect(res).toEqual({ success: false, error: "No writable output folder" })
    expect(window.api.showToast).toHaveBeenCalledWith("No writable output folder", "error")
    expect(window.api.enhanceQueueStart).not.toHaveBeenCalled()
  })

  it("toasts when queue-add fails", async () => {
    window.api.enhanceQueueAdd.mockResolvedValue({ success: false, error: "boom", accepted: [], rejected: [] })
    const store = useEnhanceQueueStore()
    await store.addLibraryTracks([1])
    expect(window.api.showToast).toHaveBeenCalledWith("boom", "error")
  })

  it("cancelAll sends no job id and dismissRejected clears rejected", async () => {
    const store = useEnhanceQueueStore()
    await store.cancelAll()
    expect(window.api.enhanceQueueCancel).toHaveBeenCalledWith()
    expect(window.api.enhanceQueueCancel.mock.calls[0]).toHaveLength(0)
    store.rejected = [{ path: "/a", reason: "lossless" }]
    store.dismissRejected()
    expect(store.rejected).toEqual([])
  })

  it("restores persisted settings and null removes the key", () => {
    localStorage.setItem("enhanceOutputDir", "/saved")
    localStorage.setItem("enhancePlaylistId", "7")
    const store = useEnhanceQueueStore()
    expect(store.outputDir).toBe("/saved")
    expect(store.playlistId).toBe(7)
    store.setPlaylistId(null)
    expect(localStorage.getItem("enhancePlaylistId")).toBeNull()
  })
})

describe("locale parity", () => {
  it("enhanceStudio, enhance.disabled and nav.enhance keys match", () => {
    expect(flatten(ja.enhanceStudio).sort()).toEqual(flatten(en.enhanceStudio).sort())
    expect(flatten(ja.enhance.disabled).sort()).toEqual(flatten(en.enhance.disabled).sort())
    expect(flatten(en.enhance.disabled)).toHaveLength(5)
    expect(typeof en.nav.enhance).toBe("string")
    expect(typeof ja.nav.enhance).toBe("string")
  })
})

describe("useEnhanceQueueStore engine errors and bulk actions", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
    window.api.enhanceCheckReady.mockResolvedValue({ ready: false, supported: true, totalBytes: 5 })
  })

  it("downloadEngine records a failure and clears it on the next attempt", async () => {
    const store = useEnhanceQueueStore()
    window.api.downloadEnhanceEngine.mockResolvedValueOnce({ success: false, error: "getaddrinfo ENOTFOUND github.com" })
    await store.downloadEngine()
    expect(store.engine.error).toContain("ENOTFOUND")
    expect(store.engine.download).toBeNull()
    window.api.downloadEnhanceEngine.mockResolvedValueOnce({ success: true })
    window.api.enhanceCheckReady.mockResolvedValue({ ready: true, supported: true, totalBytes: 5 })
    await store.downloadEngine()
    expect(store.engine.error).toBeNull()
    expect(store.engine.ready).toBe(true)
  })

  it("a job failing with a fetch/verify error marks the engine as failed, other errors do not", async () => {
    const handlers = {}
    window.api.onEnhanceJob.mockImplementation((cb) => ((handlers.job = cb), () => {}))
    window.api.enhanceQueueState.mockResolvedValue({ jobs: [], running: false })
    const store = useEnhanceQueueStore()
    await store.init()
    handlers.job({ id: "a", state: "error", error: "ENOSPC: no space left on device" })
    expect(store.engine.error).toBeNull()
    handlers.job({ id: "b", state: "error", error: "download failed: HTTP 404 for https://x" })
    expect(store.engine.error).toContain("HTTP 404")
  })

  it("cancelAll returns the ids that were active so the caller can offer Undo", async () => {
    const store = useEnhanceQueueStore()
    store.jobs = [
      { id: "a", state: "queued" },
      { id: "b", state: "running" },
      { id: "c", state: "done" },
    ]
    expect(await store.cancelAll()).toEqual(["a", "b"])
    expect(window.api.enhanceQueueCancel).toHaveBeenCalledWith()
  })

  it("retryFailed retries only errored jobs and reports how many", async () => {
    const store = useEnhanceQueueStore()
    store.jobs = [
      { id: "a", state: "error" },
      { id: "b", state: "canceled" },
      { id: "c", state: "error" },
    ]
    expect(await store.retryFailed()).toBe(2)
    expect(window.api.enhanceQueueRetry).toHaveBeenCalledWith("a")
    expect(window.api.enhanceQueueRetry).toHaveBeenCalledWith("c")
    expect(window.api.enhanceQueueRetry).not.toHaveBeenCalledWith("b")
  })

  it("keeps earlier skipped files when more are added", async () => {
    const store = useEnhanceQueueStore()
    window.api.enhanceQueueAdd.mockResolvedValueOnce({ accepted: [], rejected: [{ name: "a.flac", reason: "lossless" }] })
    window.api.enhanceQueueAdd.mockResolvedValueOnce({ accepted: [], rejected: [{ name: "b.wav", reason: "lossless" }] })
    await store.addLibraryTracks([1])
    await store.addLibraryTracks([2])
    expect(store.rejected.map((r) => r.name)).toEqual(["b.wav", "a.flac"])
  })
})
