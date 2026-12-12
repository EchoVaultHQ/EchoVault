import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useEnhanceStore } from "./enhance.js"

describe("useEnhanceStore", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.onEnhanceProgress.mockImplementation(() => () => {})
  })

  it("starts with no progress and a zero completed count", () => {
    const store = useEnhanceStore()
    expect(store.progress).toEqual({})
    expect(store.completedCount).toBe(0)
  })

  describe("isEnhancing", () => {
    it("is false for a track with no in-flight progress", () => {
      const store = useEnhanceStore()
      expect(store.isEnhancing(1)).toBe(false)
    })
  })

  describe("enhance", () => {
    it("does nothing for an ineligible (lossless) track: no IPC call and no toast", async () => {
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.flac" })
      expect(window.api.enhanceTrack).not.toHaveBeenCalled()
      expect(window.api.showToast).not.toHaveBeenCalled()
      expect(store.progress[1]).toBeUndefined()
    })

    it("when queued: keeps progress and does not toast or count until the done event", async () => {
      const cbs = {}
      window.api.onEnhanceDone.mockImplementation((cb) => ((cbs.done = cb), () => {}))
      window.api.enhanceTrack.mockResolvedValue({ success: true, queued: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(store.isEnhancing(1)).toBe(true)
      expect(store.completedCount).toBe(0)
      expect(window.api.showToast).not.toHaveBeenCalled()

      cbs.done({ trackId: 1, newTrack: { id: 2 } })
      expect(store.isEnhancing(1)).toBe(false)
      expect(store.completedCount).toBe(0) // the queue store owns this counter
      expect(window.api.showToast).toHaveBeenCalledWith('"Song" enhanced.', "success")
    })

    it("ignores progress and done events for tracks not started via enhance()", async () => {
      const cbs = {}
      window.api.onEnhanceProgress.mockImplementation((cb) => ((cbs.progress = cb), () => {}))
      window.api.onEnhanceDone.mockImplementation((cb) => ((cbs.done = cb), () => {}))
      window.api.enhanceTrack.mockResolvedValue({ success: true, queued: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      cbs.progress({ trackId: 7, phase: "enhance", pct: 10, message: "" })
      expect(store.progress[7]).toBeUndefined()
      expect(store.isEnhancing(7)).toBe(false)
      cbs.done({ trackId: 7, newTrack: { id: 8 } })
      expect(window.api.showToast).not.toHaveBeenCalled()
      expect(store.completedCount).toBe(0)
    })

    it("menu flow end to end: progress updates, one toast on done, and the track can be enhanced again", async () => {
      const cbs = {}
      window.api.onEnhanceProgress.mockImplementation((cb) => ((cbs.progress = cb), () => {}))
      window.api.onEnhanceDone.mockImplementation((cb) => ((cbs.done = cb), () => {}))
      window.api.enhanceTrack.mockResolvedValue({ success: true, queued: true })
      const store = useEnhanceStore()
      const t = { id: 1, title: "Song", file_path: "/a.mp3" }
      await store.enhance(t)
      cbs.progress({ trackId: 1, phase: "enhance", pct: 55, message: "m" })
      expect(store.progress[1].pct).toBe(55)
      cbs.done({ trackId: 1, newTrack: { id: 2 } })
      expect(store.isEnhancing(1)).toBe(false)
      expect(window.api.showToast).toHaveBeenCalledTimes(1)
      await store.enhance(t)
      expect(window.api.enhanceTrack).toHaveBeenCalledTimes(2)
      expect(store.isEnhancing(1)).toBe(true)
    })

    it("ignores legacy done/error events for tracks without a progress entry", async () => {
      const cbs = {}
      window.api.onEnhanceDone.mockImplementation((cb) => ((cbs.done = cb), () => {}))
      window.api.onEnhanceError.mockImplementation((cb) => ((cbs.error = cb), () => {}))
      window.api.enhanceTrack.mockResolvedValue({ success: true, queued: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(() => {
        cbs.done({ trackId: 99, newTrack: { id: 100 } })
        cbs.error({ trackId: 99, error: "Studio failure" })
      }).not.toThrow()
      expect(window.api.showToast).not.toHaveBeenCalled()
      expect(store.completedCount).toBe(0)
      expect(store.isEnhancing(1)).toBe(true)
    })

    it("when queued: the error event clears progress and toasts the message", async () => {
      const cbs = {}
      window.api.onEnhanceError.mockImplementation((cb) => ((cbs.error = cb), () => {}))
      window.api.enhanceTrack.mockResolvedValue({ success: true, queued: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      cbs.error({ trackId: 1, error: "Inference crashed" })
      expect(store.isEnhancing(1)).toBe(false)
      expect(store.completedCount).toBe(0)
      expect(window.api.showToast).toHaveBeenCalledWith("Inference crashed", "error")
    })

    it("when queued: a canceled event clears progress silently", async () => {
      const cbs = {}
      window.api.onEnhanceError.mockImplementation((cb) => ((cbs.error = cb), () => {}))
      window.api.enhanceTrack.mockResolvedValue({ success: true, queued: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      cbs.error({ trackId: 1, canceled: true })
      expect(store.isEnhancing(1)).toBe(false)
      expect(window.api.showToast).not.toHaveBeenCalled()
    })

    it("wires the progress listener and applies incoming events to state", async () => {
      let progressCallback
      window.api.onEnhanceProgress.mockImplementation((cb) => {
        progressCallback = cb
        return () => {}
      })
      window.api.enhanceTrack.mockImplementation(
        () => new Promise(() => {}) // never resolves, so we can inspect mid-flight state
      )
      const store = useEnhanceStore()
      store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      progressCallback({ trackId: 1, phase: "download", pct: 42, message: "Downloading" })
      expect(store.progress[1]).toEqual({ phase: "download", pct: 42, message: "Downloading" })
      expect(store.isEnhancing(1)).toBe(true)
    })

    it("does not start a second run for a track already enhancing", async () => {
      window.api.enhanceTrack.mockImplementation(() => new Promise(() => {}))
      const store = useEnhanceStore()
      store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(window.api.enhanceTrack).toHaveBeenCalledOnce()
    })

    it("on success: increments completedCount, toasts, and clears progress", async () => {
      window.api.enhanceTrack.mockResolvedValue({ success: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(store.completedCount).toBe(1)
      expect(store.progress[1]).toBeUndefined()
      expect(window.api.showToast).toHaveBeenCalledWith('"Song" enhanced.', "success")
    })

    it("on cancel: stays silent and clears progress without incrementing completedCount", async () => {
      window.api.enhanceTrack.mockResolvedValue({ canceled: true })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(store.completedCount).toBe(0)
      expect(store.progress[1]).toBeUndefined()
      expect(window.api.showToast).not.toHaveBeenCalled()
    })

    it("on error result: toasts the error message and clears progress", async () => {
      window.api.enhanceTrack.mockResolvedValue({ success: false, error: "Model missing" })
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(window.api.showToast).toHaveBeenCalledWith("Model missing", "error")
      expect(store.progress[1]).toBeUndefined()
    })

    it("on thrown error: toasts a generic failure, logs it, and clears progress", async () => {
      window.api.enhanceTrack.mockRejectedValue(new Error("subprocess crashed"))
      const store = useEnhanceStore()
      await store.enhance({ id: 1, title: "Song", file_path: "/a.mp3" })
      expect(window.api.showToast).toHaveBeenCalledWith(
        "Enhancement failed to start.",
        "error"
      )
      expect(window.api.error).toHaveBeenCalledWith(
        "enhance store :: subprocess crashed"
      )
      expect(store.progress[1]).toBeUndefined()
    })
  })
})
