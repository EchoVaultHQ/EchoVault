import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useLoudnessStore } from "./loudness.js"

const status = (over = {}) => ({
  library: { total: 10, scanned: 4, measured: 3 },
  scan: { phase: "idle", total: 0, done: 0, title: "", error: null },
  engineSupported: true,
  engineInstalled: true,
  ...over,
})

let store
let progress
beforeEach(() => {
  setActivePinia(createPinia())
  store = useLoudnessStore()
  progress = null
  window.api.loudness.status.mockReset().mockResolvedValue(status())
  window.api.loudness.start.mockReset().mockResolvedValue({ ok: true, started: true, total: 6 })
  window.api.loudness.cancel.mockReset().mockResolvedValue({ ok: true, running: true })
  window.api.loudness.reset.mockReset().mockResolvedValue({ ok: true })
  window.api.loudness.onProgress.mockReset().mockImplementation((cb) => {
    progress = cb
    return vi.fn()
  })
  window.api.engine.install = vi.fn().mockResolvedValue({ ok: true })
  window.api.engine.onInstallProgress = vi.fn(() => vi.fn())
})

describe("loudness store", () => {
  it("loads the library counts, scan state and engine flags", async () => {
    await store.refresh()
    expect(store.library).toEqual({ total: 10, scanned: 4, measured: 3 })
    expect(store.engineInstalled).toBe(true)
    expect(store.running).toBe(false)
  })

  it("keeps its old values when the main process has nothing to say", async () => {
    await store.refresh()
    window.api.loudness.status.mockResolvedValue(null)
    await store.refresh()
    expect(store.library.total).toBe(10)
  })

  it("shows progress as it arrives and works out the percentage", async () => {
    store.subscribe()
    progress({ phase: "scanning", total: 8, done: 2, title: "Song", error: null })
    expect(store.running).toBe(true)
    expect(store.busy).toBe(true)
    expect(store.pct).toBe(25)
    expect(store.scan.title).toBe("Song")
  })

  it("never reports more than 100% or divides by zero", () => {
    store.scan = { phase: "scanning", total: 0, done: 0, title: "", error: null }
    expect(store.pct).toBe(0)
    store.scan = { phase: "scanning", total: 4, done: 9, title: "", error: null }
    expect(store.pct).toBe(100)
  })

  it("refreshes the counts when a scan finishes, but not on every file", async () => {
    store.subscribe()
    window.api.loudness.status.mockClear()
    progress({ phase: "scanning", total: 2, done: 1, title: "", error: null })
    expect(window.api.loudness.status).not.toHaveBeenCalled()
    progress({ phase: "done", total: 2, done: 2, title: "", error: null })
    expect(window.api.loudness.status).toHaveBeenCalledTimes(1)
  })

  it("subscribes once and lets go when asked", () => {
    const off = vi.fn()
    window.api.loudness.onProgress.mockReturnValue(off)
    store.subscribe()
    store.subscribe()
    expect(window.api.loudness.onProgress).toHaveBeenCalledTimes(1)
    store.unsubscribe()
    expect(off).toHaveBeenCalledTimes(1)
  })

  describe("start", () => {
    it("starts the scan when the engine is there, and does not download anything", async () => {
      await store.refresh()
      expect(await store.start()).toBe(true)
      expect(window.api.engine.install).not.toHaveBeenCalled()
      expect(window.api.loudness.start).toHaveBeenCalledTimes(1)
    })

    it("downloads the engine first when it is not installed, with its progress", async () => {
      window.api.loudness.status.mockResolvedValue(status({ engineInstalled: false }))
      let report
      window.api.engine.onInstallProgress.mockImplementation((cb) => ((report = cb), vi.fn()))
      let finish
      window.api.engine.install.mockReturnValue(new Promise((r) => (finish = r)))
      await store.refresh()

      const started = store.start()
      await Promise.resolve()
      expect(store.installing).toBe(true)
      report({ pct: 40 })
      expect(store.installPct).toBe(40)
      expect(window.api.loudness.start).not.toHaveBeenCalled()

      window.api.loudness.status.mockResolvedValue(status()) // once downloaded, the main process reports it installed
      finish({ ok: true })
      expect(await started).toBe(true)
      expect(store.installing).toBe(false)
      expect(store.installPct).toBeNull()
      expect(store.engineInstalled).toBe(true)
      expect(window.api.loudness.start).toHaveBeenCalledTimes(1)
    })

    it("says why and does not scan when the download fails", async () => {
      window.api.loudness.status.mockResolvedValue(status({ engineInstalled: false }))
      window.api.engine.install.mockResolvedValue({ ok: false, code: "download_failed", message: "HTTP 404" })
      await store.refresh()
      expect(await store.start()).toBe(false)
      expect(store.message).toBe("HTTP 404")
      expect(store.installing).toBe(false)
      expect(window.api.loudness.start).not.toHaveBeenCalled()
    })

    it("also copes with the download throwing", async () => {
      window.api.loudness.status.mockResolvedValue(status({ engineInstalled: false }))
      window.api.engine.install.mockRejectedValue(new Error("ipc gone"))
      await store.refresh()
      expect(await store.start()).toBe(false)
      expect(store.message).toBe("ipc gone")
      expect(store.installing).toBe(false)
    })

    it("reports a refusal from the main process", async () => {
      window.api.loudness.start.mockResolvedValue({ ok: false, code: "unsupported", message: "no engine build for this computer" })
      await store.refresh()
      expect(await store.start()).toBe(false)
      expect(store.message).toBe("no engine build for this computer")
    })

    it("does not start twice while a scan runs or an install is going", async () => {
      await store.refresh()
      store.scan = { phase: "scanning", total: 3, done: 1, title: "", error: null }
      expect(await store.start()).toBe(false)
      store.scan = { phase: "idle", total: 0, done: 0, title: "", error: null }
      store.installing = true
      expect(await store.start()).toBe(false)
      expect(window.api.loudness.start).not.toHaveBeenCalled()
    })

    it("clears an earlier message when trying again", async () => {
      store.message = "old failure"
      await store.refresh()
      await store.start()
      expect(store.message).toBe("")
    })
  })

  it("cancel asks the main process to stop", async () => {
    await store.cancel()
    expect(window.api.loudness.cancel).toHaveBeenCalledTimes(1)
  })

  describe("reset", () => {
    it("clears the results and reloads the counts", async () => {
      window.api.loudness.status.mockResolvedValue(status({ library: { total: 10, scanned: 0, measured: 0 } }))
      expect(await store.reset()).toBe(true)
      expect(window.api.loudness.reset).toHaveBeenCalledTimes(1)
      expect(store.library.scanned).toBe(0)
    })

    it("does nothing while a scan is running", async () => {
      store.scan = { phase: "scanning", total: 3, done: 1, title: "", error: null }
      expect(await store.reset()).toBe(false)
      expect(window.api.loudness.reset).not.toHaveBeenCalled()
    })

    it("reports a refusal", async () => {
      window.api.loudness.reset.mockResolvedValue({ ok: false, code: "busy" })
      expect(await store.reset()).toBe(false)
      expect(store.message).toBe("busy")
    })
  })
})
