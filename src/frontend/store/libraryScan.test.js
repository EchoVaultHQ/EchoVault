import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useLibraryScanStore } from "./libraryScan.js"

describe("useLibraryScanStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.onLibraryScanProgress.mockImplementation(() => () => {})
  })

  it("starts idle", () => {
    const store = useLibraryScanStore()
    expect(store.progress).toBeNull()
    expect(store.isScanning).toBe(false)
  })

  describe("start", () => {
    it("wires the progress listener and enters a zeroed preparing state", () => {
      const store = useLibraryScanStore()
      store.start("add")
      expect(store.isScanning).toBe(true)
      expect(store.progress).toEqual({
        phase: "add",
        current: 0,
        total: 0,
        pct: 0,
        message: null,
        folderPath: null,
      })
      expect(window.api.onLibraryScanProgress).toHaveBeenCalledOnce()
    })

    it("applies incoming progress events to state", () => {
      let progressCallback
      window.api.onLibraryScanProgress.mockImplementation((cb) => {
        progressCallback = cb
        return () => {}
      })
      const store = useLibraryScanStore()
      store.start("add")
      progressCallback({ phase: "add", current: 3, total: 10, pct: 30, message: "song.flac", folderPath: "/music/a" })

      expect(store.progress).toEqual({
        phase: "add",
        current: 3,
        total: 10,
        pct: 30,
        message: "song.flac",
        folderPath: "/music/a",
      })
      expect(store.isFolderScanning("/music/a")).toBe(true)
      expect(store.isFolderScanning("/music/b")).toBe(false)
    })
  })

  describe("clear", () => {
    it("resets to idle", () => {
      const store = useLibraryScanStore()
      store.start("rescan")
      store.clear()
      expect(store.progress).toBeNull()
      expect(store.isScanning).toBe(false)
    })
  })

  it("keeps the scan result and folder warnings from main until dismissed, and clears them on the next scan", async () => {
    const cbs = {}
    window.api.onLibraryScanProgress.mockImplementation((cb) => ((cbs.progress = cb), () => {}))
    window.api.onLibraryScanResult.mockImplementation((cb) => ((cbs.result = cb), () => {}))
    window.api.onLibraryFolderWarnings.mockImplementation((cb) => ((cbs.warn = cb), () => {}))
    const store = useLibraryScanStore()
    store.start("add")
    cbs.warn([{ path: "/a", kind: "duplicate", other: "/a" }])
    cbs.result({ checked: 5, added: 2, canceled: false, unreachable: [] })
    expect(store.result.added).toBe(2)
    expect(store.warnings).toHaveLength(1)
    store.dismissResult()
    expect(store.result).toBeNull()
    expect(store.warnings).toEqual([])
    cbs.result({ checked: 1, added: 0, canceled: true, unreachable: [] })
    store.start("rescan")
    expect(store.result).toBeNull()
  })

  it("cancel asks main to stop the scan and never throws", async () => {
    const store = useLibraryScanStore()
    await store.cancel()
    expect(window.api.cancelLibraryScan).toHaveBeenCalled()
    window.api.cancelLibraryScan.mockRejectedValueOnce(new Error("x"))
    await expect(store.cancel()).resolves.toBeUndefined()
  })
})
