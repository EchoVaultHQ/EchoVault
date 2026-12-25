import { audioMocks, FakeAppleBackend } from "./player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlayerStore } from "./player.js"

vi.mock("../audio/AppleEmeBackend.js", async () => ({
  AppleEmeBackend: (await import("./player.audio-mocks.js")).FakeAppleBackend,
}))

// The context created when player.js was first imported. audioMocks.context
// always points at the newest one, and tests that re-import the module (to
// exercise startup behavior) create more, so keep a handle on the original.
const playerContext = audioMocks.context
// Likewise the loudness analyser that normalization reads from.
const playerAnalyser = audioMocks.analysers[0]

function track(overrides = {}) {
  return {
    id: 1,
    title: "Song",
    artist: "Artist",
    album: "Album",
    duration: 200,
    file_path: "/music/song.flac",
    ...overrides,
  }
}

describe("usePlayerStore", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()

    const el = audioMocks.audioElements[0]
    el.src = ""
    el.currentTime = 0
    el.duration = NaN
    el.paused = true
    el.onended = null
    el.error = null
    el.play.mockImplementation(() => {
      el.paused = false
      return Promise.resolve()
    })
    playerContext.currentTime = 0
    playerContext.state = "running"
  })

  afterEach(() => {
    // Any test that plays a track starts a real 200ms progress timer on its
    // store. Left running, it keeps firing against the shared audio element
    // (e.g. scrobbling) during later tests that yield to the event loop.
    const store = usePlayerStore()
    if (store.progressTimer) clearInterval(store.progressTimer)
    vi.useRealTimers()
  })

  it("extendQueue appends later pages only to the queue that asked for them", async () => {
    const store = usePlayerStore()
    const t = (n) => track({ file_path: `/music/${n}.flac` })
    await store.playQueue([t(1), t(2)], 0, 7)
    store.toggleShuffle()

    store.extendQueue(8, [t("other")])
    expect(store.queue).toHaveLength(2)

    store.extendQueue(7, [t(3), t(4)])
    expect(store.queue).toHaveLength(4)
    expect(store.shuffleOrder[0]).toBe(0)
    expect([...store.shuffleOrder].sort()).toEqual([0, 1, 2, 3])

    await store.playQueue([t(5)], 0)
    store.extendQueue(7, [t(6)])
    expect(store.queue).toHaveLength(1)
  })

  describe("getters", () => {
    it("hasNext/hasPrevious/queueLength reflect currentIndex and queue length", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" })]
      store.currentIndex = 0
      expect(store.hasNext).toBe(true)
      expect(store.hasPrevious).toBe(false)
      expect(store.queueLength).toBe(2)

      store.currentIndex = 1
      expect(store.hasNext).toBe(false)
      expect(store.hasPrevious).toBe(true)
    })
  })

  describe("setVolume / toggleMute", () => {
    it("clamps volume to [0,1] and applies a cubic taper to the gain node", () => {
      const store = usePlayerStore()
      store.setVolume(1.5)
      expect(store.volume).toBe(1)
      expect(audioMocks.gains[0].gain.value).toBeCloseTo(1)

      store.setVolume(0.5)
      expect(store.volume).toBe(0.5)
      expect(audioMocks.gains[0].gain.value).toBeCloseTo(0.125) // 0.5^3

      store.setVolume(-1)
      expect(store.volume).toBe(0)
      expect(audioMocks.gains[0].gain.value).toBe(0)
    })

    it("toggleMute remembers and restores the previous volume", () => {
      const store = usePlayerStore()
      store.setVolume(0.7)
      store.toggleMute()
      expect(store.volume).toBe(0)
      expect(store.previousVolume).toBe(0.7)

      store.toggleMute()
      expect(store.volume).toBe(0.7)
    })

    it("toggleMute falls back to 0.5 when there is no remembered volume", () => {
      const store = usePlayerStore()
      store.previousVolume = 0
      store.volume = 0
      store.toggleMute()
      expect(store.volume).toBe(0.5)
    })
  })

  describe("volume at startup and across restarts", () => {
    // Volume is read once when player.js is first imported (like the EQ
    // settings), so each case re-imports the module against fresh storage.
    async function freshStore() {
      vi.resetModules()
      const gainsBefore = audioMocks.gains.length
      const { setActivePinia, createPinia } = await import("pinia")
      setActivePinia(createPinia())
      const { usePlayerStore } = await import("./player.js")
      // gainNode (master volume) is the first gain player.js creates.
      return { store: usePlayerStore(), masterGain: audioMocks.gains[gainsBefore] }
    }

    it("applies the default volume to the gain node instead of leaving it at full scale", async () => {
      const { store, masterGain } = await freshStore()

      expect(store.volume).toBe(0.5)
      expect(masterGain.gain.value).toBeCloseTo(0.125) // 0.5^3, same taper as setVolume
    })

    it("restores a persisted volume into both the store and the gain node", async () => {
      localStorage.setItem("volume", "0.8")
      localStorage.setItem("previousVolume", "0.8")

      const { store, masterGain } = await freshStore()

      expect(store.volume).toBe(0.8)
      expect(store.previousVolume).toBe(0.8)
      expect(masterGain.gain.value).toBeCloseTo(0.512) // 0.8^3
    })

    it("persists volume changes, and keeps the pre-mute level so unmute still works after a restart", async () => {
      const { store } = await freshStore()

      store.setVolume(0.7)
      expect(localStorage.getItem("volume")).toBe("0.7")

      store.toggleMute()
      expect(localStorage.getItem("volume")).toBe("0")
      expect(localStorage.getItem("previousVolume")).toBe("0.7")

      const restarted = await freshStore()
      expect(restarted.store.volume).toBe(0)
      expect(restarted.masterGain.gain.value).toBe(0)
      restarted.store.toggleMute()
      expect(restarted.store.volume).toBe(0.7)
    })

    it("falls back to the default for unreadable values and clamps out-of-range ones", async () => {
      localStorage.setItem("volume", "loud")
      expect((await freshStore()).store.volume).toBe(0.5)

      localStorage.setItem("volume", "5")
      const { store, masterGain } = await freshStore()
      expect(store.volume).toBe(1)
      expect(masterGain.gain.value).toBe(1)
    })
  })

  describe("EQ", () => {
    it("setEQBand clamps, marks the preset Custom, persists, and pushes to the live filter when enabled", () => {
      const store = usePlayerStore()
      store.eqEnabled = true
      store.setEQBand(2, 20)
      expect(store.eqBands[2]).toBe(12)
      expect(store.eqPreset).toBe("Custom")
      expect(audioMocks.filters[2].gain.value).toBe(12)
      expect(JSON.parse(localStorage.getItem("eqBands"))[2]).toBe(12)
      expect(localStorage.getItem("eqPreset")).toBe("Custom")
    })

    it("setEQBand does not touch the live filter node when EQ is disabled", () => {
      const store = usePlayerStore()
      store.eqEnabled = false
      audioMocks.filters[3].gain.value = 0
      store.setEQBand(3, 8)
      expect(store.eqBands[3]).toBe(8)
      expect(audioMocks.filters[3].gain.value).toBe(0)
    })

    it("applyEQPreset loads a named preset into state and the live filters", () => {
      const store = usePlayerStore()
      store.eqEnabled = true
      store.applyEQPreset("Rock")
      expect(store.eqBands).toEqual([4, 3, 2, 0, -1, 0, 2, 3, 4, 4])
      expect(store.eqPreset).toBe("Rock")
      expect(audioMocks.filters[0].gain.value).toBe(4)
    })

    it("applyEQPreset is a no-op for an unknown preset name", () => {
      const store = usePlayerStore()
      const before = store.eqBands.slice()
      store.applyEQPreset("Nonexistent")
      expect(store.eqBands).toEqual(before)
      expect(store.eqPreset).not.toBe("Nonexistent")
    })

    it("saves the current curve as a named preset, applies it later, and persists it", () => {
      const store = usePlayerStore()
      store.setEQBand(0, 7)
      expect(store.saveEQPreset("  Late night  ")).toBe("Late night")
      expect(store.eqPreset).toBe("Late night")
      expect(JSON.parse(localStorage.getItem("eqUserPresets"))["Late night"][0]).toBe(7)

      store.applyEQPreset("Rock")
      store.applyEQPreset("Late night")
      expect(store.eqBands[0]).toBe(7)
    })

    it("never overwrites a built-in preset and ignores an empty name", () => {
      const store = usePlayerStore()
      store.setEQBand(1, 5)
      expect(store.saveEQPreset("Rock")).toBe("Rock (mine)")
      expect(store.applyEQPreset("Rock") ?? true).toBe(true)
      expect(store.eqBands).toEqual([4, 3, 2, 0, -1, 0, 2, 3, 4, 4])
      expect(store.saveEQPreset("   ")).toBe("")
    })

    it("keeps at most five saved presets, but still lets you overwrite one", () => {
      const store = usePlayerStore()
      for (let i = 1; i <= 5; i++) {
        store.setEQBand(0, i)
        expect(store.saveEQPreset(`P${i}`)).toBe(`P${i}`)
      }
      store.setEQBand(0, -3)
      expect(store.saveEQPreset("P6")).toBe("")
      expect(Object.keys(store.eqUserPresets)).toHaveLength(5)
      expect(store.saveEQPreset("P2")).toBe("P2")
      expect(store.eqUserPresets.P2[0]).toBe(-3)
    })

    it("deleting the active saved preset keeps the curve and falls back to Custom", () => {
      const store = usePlayerStore()
      store.setEQBand(2, 4)
      store.saveEQPreset("Mine")
      store.deleteEQPreset("Mine")
      expect(store.eqUserPresets).toEqual({})
      expect(store.eqPreset).toBe("Custom")
      expect(store.eqBands[2]).toBe(4)
      expect(JSON.parse(localStorage.getItem("eqUserPresets"))).toEqual({})
    })

    it("setEQEnabled(false) zeroes every live filter, and re-enabling restores the band values", () => {
      const store = usePlayerStore()
      store.eqEnabled = true
      store.applyEQPreset("Rock")
      store.setEQEnabled(false)
      expect(audioMocks.filters[0].gain.value).toBe(0)

      store.setEQEnabled(true)
      expect(audioMocks.filters[0].gain.value).toBe(4)
    })
  })

  describe("normalization", () => {
    it("setNormalizationEnabled(false) pins the normalization gain back to unity", () => {
      const store = usePlayerStore()
      store.setNormalizationEnabled(false)
      expect(audioMocks.gains[1].gain.value).toBe(1.0)
      expect(localStorage.getItem("normalizationEnabled")).toBe("false")
    })

    it("setNormalizationEnabled(true) persists the flag", () => {
      const store = usePlayerStore()
      store.setNormalizationEnabled(true)
      expect(store.normalizationEnabled).toBe(true)
      expect(localStorage.getItem("normalizationEnabled")).toBe("true")
    })
  })

  describe("toggleShuffle", () => {
    it("builds a shuffled order and repositions currentIndex on the current track", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" }), track({ file_path: "c" })]
      store.currentTrack = track({ file_path: "b" })
      store.currentIndex = 1

      store.toggleShuffle()

      expect(store.shuffleEnabled).toBe(true)
      expect(store.originalOrder).toEqual([0, 1, 2])
      expect(store.shuffleOrder).toHaveLength(3)
      expect(new Set(store.shuffleOrder)).toEqual(new Set([0, 1, 2]))
      expect(store.queue[store.shuffleOrder[store.currentIndex]].file_path).toBe("b")
    })

    it("restores original-order positioning when toggled back off", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" }), track({ file_path: "c" })]
      store.currentTrack = track({ file_path: "c" })
      store.currentIndex = 0

      store.toggleShuffle() // on
      store.toggleShuffle() // off

      expect(store.shuffleEnabled).toBe(false)
      expect(store.shuffleOrder).toEqual([])
      expect(store.currentIndex).toBe(2) // "c"'s real index in queue
    })
  })

  describe("shuffle order stays in sync with the queue", () => {
    const tracks = (n, prefix = "t") =>
      Array.from({ length: n }, (_, i) =>
        track({ id: i + 1, title: `${prefix}${i}`, file_path: `/music/${prefix}${i}.flac` })
      )
    const currentPath = (store) => store.queue[store.shuffleOrder[store.currentIndex]]?.file_path

    it("toggleShuffle keeps the current track first so every other track still plays", async () => {
      const store = usePlayerStore()
      store.queue = tracks(6)
      await store.setTrack(store.queue[2], false)

      store.toggleShuffle()

      expect(store.shuffleOrder[0]).toBe(2)
      expect(store.currentIndex).toBe(0)
      expect([...store.shuffleOrder].sort()).toEqual([0, 1, 2, 3, 4, 5])
    })

    it("shuffles uniformly (Fisher-Yates), not with a biased sort comparator", () => {
      const store = usePlayerStore()
      store.queue = tracks(3)
      const counts = {}
      for (let i = 0; i < 6000; i++) {
        store.toggleShuffle() // on: build a fresh order (no current track, so nothing is anchored)
        const key = store.shuffleOrder.join("")
        counts[key] = (counts[key] || 0) + 1
        store.toggleShuffle() // off
      }

      expect(Object.keys(counts)).toHaveLength(6)
      for (const n of Object.values(counts)) {
        expect(n).toBeGreaterThan(750) // expected 1000 each; a biased sort gives 1500+ / 500-
        expect(n).toBeLessThan(1250)
      }
    })

    it("clearQueue also discards the old shuffle order", async () => {
      const store = usePlayerStore()
      store.queue = tracks(4)
      await store.setTrack(store.queue[0], false)
      store.toggleShuffle()
      expect(store.shuffleOrder).toHaveLength(4)

      store.clearQueue()

      expect(store.shuffleOrder).toEqual([])
    })

    it("plays through a replacement queue the way the views set it up, without using the old order", async () => {
      const store = usePlayerStore()
      store.queue = tracks(5, "old")
      await store.setTrack(store.queue[0], false)
      store.toggleShuffle()

      // What AllSongs/Artists/Library/... do when you click a track from another list
      store.clearQueue()
      store.queue = tracks(2, "new")
      store.currentIndex = 0
      await store.setTrack(store.queue[0], false)

      expect(await store.playNext()).toBe(true)
      expect(store.currentTrack.file_path).toBe("/music/new1.flac")
      expect(await store.playNext()).toBe(false)
    })

    it("treats a view's direct currentIndex write as a queue index and keeps shuffle positions consistent", async () => {
      const store = usePlayerStore()
      store.queue = tracks(5)
      await store.setTrack(store.queue[0], false)
      store.toggleShuffle()

      // A view clicks track 3: it writes the QUEUE index into currentIndex
      store.currentIndex = 3
      await store.setTrack(store.queue[3], false)

      expect(currentPath(store)).toBe("/music/t3.flac")
      // ...and Next moves along the shuffle order from there, never repeating the track
      const seen = []
      while (await store.playNext()) seen.push(store.currentTrack.file_path)
      expect(new Set(seen).size).toBe(seen.length)
      expect(seen).not.toContain("/music/t3.flac")
    })

    it("adding a track while shuffling keeps the order valid and lands on the new track", async () => {
      const store = usePlayerStore()
      store.queue = tracks(3)
      await store.setTrack(store.queue[0], false)
      store.toggleShuffle()

      await store.setTrack(track({ id: 99, file_path: "/music/added.flac" })) // addToQueue defaults to true

      expect(store.queue).toHaveLength(4)
      expect([...store.shuffleOrder].sort()).toEqual([0, 1, 2, 3])
      expect(currentPath(store)).toBe("/music/added.flac")
    })

    it("playPrevious steps back through the shuffle order after a replacement queue", async () => {
      const store = usePlayerStore()
      store.queue = tracks(4, "a")
      await store.setTrack(store.queue[0], false)
      store.toggleShuffle()

      store.clearQueue()
      store.queue = tracks(3, "b")
      store.currentIndex = 1
      await store.setTrack(store.queue[1], false)
      await store.playNext()
      const second = store.currentTrack.file_path

      expect(await store.playPrevious()).toBe(true)
      expect(store.currentTrack.file_path).not.toBe(second)
      expect(store.currentTrack.file_path).toBe("/music/b1.flac")
    })
  })

  describe("clearQueue / playFromQueue / removeFromQueue", () => {
    it("clearQueue empties the queue and resets currentIndex", () => {
      const store = usePlayerStore()
      store.queue = [track()]
      store.currentIndex = 0
      store.clearQueue()
      expect(store.queue).toEqual([])
      expect(store.currentIndex).toBe(0)
    })

    it("playFromQueue points currentIndex at the given track (unshuffled)", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" })]
      store.playFromQueue(track({ file_path: "b" }))
      expect(store.currentIndex).toBe(1)
    })

    it("playFromQueue resolves through shuffleOrder when shuffle is enabled", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" })]
      store.shuffleEnabled = true
      store.shuffleOrder = [1, 0]
      store.playFromQueue(track({ file_path: "a" }))
      expect(store.currentIndex).toBe(1) // position of queue-index 0 within shuffleOrder
    })

    it("removeFromQueue drops the track and shifts currentIndex back when needed", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" }), track({ file_path: "c" })]
      store.currentIndex = 2 // "c"
      store.removeFromQueue(track({ file_path: "a" }))
      expect(store.queue.map((t) => t.file_path)).toEqual(["b", "c"])
      expect(store.currentIndex).toBe(1) // still pointing at "c"
    })

    it("removeFromQueue clamps currentIndex when the last track is removed", () => {
      const store = usePlayerStore()
      store.queue = [track({ file_path: "a" }), track({ file_path: "b" })]
      store.currentIndex = 1
      store.removeFromQueue(track({ file_path: "b" }))
      expect(store.currentIndex).toBe(0)
    })
  })

  describe("setTrack / playTrack", () => {
    it("plays a new track: updates state, streams via the audio element, and fires IPC side effects", async () => {
      const store = usePlayerStore()
      audioMocks.audioElements[0].duration = 200
      const t = track()

      await store.setTrack(t)

      expect(store.currentTrack.file_path).toBe(t.file_path)
      expect(store.isPlaying).toBe(true)
      expect(store.queue).toHaveLength(1)
      expect(audioMocks.audioElements[0].src).toBe(
        `echovault-audio://local/${encodeURIComponent(t.file_path)}`
      )
      expect(audioMocks.audioElements[0].play).toHaveBeenCalledOnce()
      expect(window.api.updateTrayNowPlaying).toHaveBeenCalledWith(
        expect.objectContaining({ title: t.title, isPlaying: true })
      )
      expect(window.api.lastfmNowPlaying).toHaveBeenCalledWith(
        expect.objectContaining({ artist: t.artist, title: t.title })
      )
      expect(window.api.incrementPlayCount).toHaveBeenCalledWith(t.id)
    })

    it("reuses the existing queue slot instead of duplicating an already-queued track", async () => {
      const store = usePlayerStore()
      const t = track()
      await store.setTrack(t)
      await store.setTrack(t)
      expect(store.queue).toHaveLength(1)
      expect(store.currentIndex).toBe(0)
    })

    it("on playback failure: toasts an error and auto-advances (or stops if nothing next)", async () => {
      const store = usePlayerStore()
      audioMocks.audioElements[0].play.mockImplementationOnce(() =>
        Promise.reject(new Error("unsupported codec"))
      )

      await store.setTrack(track())

      expect(window.api.showToast).toHaveBeenCalledWith(
        expect.stringContaining("can't be played"),
        "error"
      )
      expect(store.isPlaying).toBe(false)
    })

    it("exposes a loading flag while a track starts, and clears it afterwards", async () => {
      const store = usePlayerStore()
      let release
      audioMocks.audioElements[0].play.mockImplementationOnce(
        () => new Promise((r) => (release = r))
      )
      const pending = store.setTrack(track())
      await vi.waitFor(() => expect(store.isLoading).toBe(true))
      release()
      await pending
      expect(store.isLoading).toBe(false)
    })

    it("keeps a visible playbackError after a failure, and clears it when the next track starts", async () => {
      const store = usePlayerStore()
      audioMocks.audioElements[0].play.mockImplementationOnce(() =>
        Promise.reject(new Error("unsupported codec"))
      )
      await store.setTrack(track())
      expect(store.isLoading).toBe(false)
      expect(store.playbackError).toEqual(expect.objectContaining({ kind: expect.any(String) }))

      await store.setTrack(track({ id: 2, file_path: "/music/other.flac" }))
      expect(store.playbackError).toBe(null)
    })

    describe("play stats for tracks that never started", () => {
      it("does not count a play or send Last.fm now-playing when playback fails", async () => {
        const store = usePlayerStore()
        audioMocks.audioElements[0].play.mockImplementationOnce(() =>
          Promise.reject(new Error("unsupported codec"))
        )

        await store.setTrack(track({ id: 7, title: "Broken" }))

        expect(window.api.incrementPlayCount).not.toHaveBeenCalled()
        expect(window.api.lastfmNowPlaying).not.toHaveBeenCalled()
      })

      it("counts only the track that actually played when a failure auto-advances", async () => {
        const store = usePlayerStore()
        store.queue = [
          track({ id: 1, title: "Broken", file_path: "/music/broken.flac" }),
          track({ id: 2, title: "Works", file_path: "/music/works.flac" }),
        ]
        audioMocks.audioElements[0].play.mockImplementationOnce(() =>
          Promise.reject(new Error("unsupported codec"))
        )

        await store.setTrack(store.queue[0], false)

        expect(store.currentTrack.title).toBe("Works")
        expect(window.api.incrementPlayCount).toHaveBeenCalledTimes(1)
        expect(window.api.incrementPlayCount).toHaveBeenCalledWith(2)
        expect(window.api.lastfmNowPlaying).toHaveBeenCalledTimes(1)
        expect(window.api.lastfmNowPlaying).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Works" })
        )
      })
    })

    describe("failures after playback has started", () => {
      it("toasts and advances when the audio element reports a fatal error mid-track", async () => {
        const store = usePlayerStore()
        await store.playQueue(
          [track({ file_path: "/music/a.flac" }), track({ file_path: "/music/b.flac" })],
          0
        )
        const el = audioMocks.audioElements[0]
        expect(el.onerror).toBeTypeOf("function")

        el.onerror()

        await vi.waitFor(() =>
          expect(store.currentTrack.file_path).toBe("/music/b.flac")
        )
        expect(window.api.showToast).toHaveBeenCalledWith(
          expect.stringContaining("can't be played"),
          "error"
        )
        expect(store.isPlaying).toBe(true)
      })

      it("stops (not silently 'playing') when the failing track was the last one", async () => {
        const store = usePlayerStore()
        await store.playQueue([track({ file_path: "/music/a.flac" })], 0)

        audioMocks.audioElements[0].onerror()

        await vi.waitFor(() => expect(store.isPlaying).toBe(false))
        expect(window.api.showToast).toHaveBeenCalledOnce()
      })

      it("ignores an error event that belongs to a track that has since been replaced", async () => {
        const store = usePlayerStore()
        await store.playQueue(
          [track({ file_path: "/music/a.flac" }), track({ file_path: "/music/b.flac" })],
          0
        )
        const staleOnError = audioMocks.audioElements[0].onerror

        await store.playNext()
        staleOnError()
        await Promise.resolve()

        expect(window.api.showToast).not.toHaveBeenCalled()
        expect(store.currentTrack.file_path).toBe("/music/b.flac")
      })
    })

    describe("explaining and logging a failure", () => {
      const demuxerError = {
        code: 4,
        message: "DEMUXER_ERROR_COULD_NOT_OPEN: FFmpegDemuxer: open context failed",
      }

      it("puts the real media error and the file path in the log, and the specific reason in the toast", async () => {
        const store = usePlayerStore()
        const el = audioMocks.audioElements[0]
        el.play.mockImplementationOnce(() => {
          el.error = demuxerError
          return Promise.reject(new DOMException("no supported source", "NotSupportedError"))
        })

        await store.setTrack(track({ title: "Duende", file_path: "/music/duende.flac" }))

        expect(window.api.showToast).toHaveBeenCalledWith(
          `Track "Duende" can't be played — the file couldn't be opened and may be damaged.`,
          "error"
        )
        const logged = window.api.error.mock.calls.map((c) => c[0]).join("\n")
        expect(logged).toContain("/music/duende.flac")
        expect(logged).toContain("4 (SRC_NOT_SUPPORTED)")
        expect(logged).toContain("DEMUXER_ERROR_COULD_NOT_OPEN")
        expect(logged).toContain("demuxer could not open the file")
        el.error = null
      })

      it("logs the media error and explains it for failures that happen mid-playback too", async () => {
        const store = usePlayerStore()
        await store.playQueue([track({ title: "Solo", file_path: "/music/solo.flac" })], 0)
        const el = audioMocks.audioElements[0]
        el.error = { code: 3, message: "PIPELINE_ERROR_DECODE: audio decode failed" }

        el.onerror()

        await vi.waitFor(() => expect(window.api.showToast).toHaveBeenCalled())
        expect(window.api.showToast).toHaveBeenCalledWith(
          `Track "Solo" can't be played — the audio data is corrupted.`,
          "error"
        )
        const logged = window.api.error.mock.calls.map((c) => c[0]).join("\n")
        expect(logged).toContain("/music/solo.flac")
        expect(logged).toContain("3 (DECODE)")
        el.error = null
      })

      it("logs which file is being played in a single message (the log bridge only forwards one argument)", async () => {
        const store = usePlayerStore()

        await store.setTrack(track({ file_path: "/music/song.flac" }))

        const messages = window.api.info.mock.calls.filter((c) => /player :: playing/.test(c[0]))
        expect(messages).toHaveLength(1)
        expect(messages[0]).toHaveLength(1)
        expect(messages[0][0]).toContain("/music/song.flac")
      })
    })

    describe("telling a missing file from an unplayable one", () => {
      it("says the file is missing when playback fails and the file can no longer be read", async () => {
        const store = usePlayerStore()
        audioMocks.audioElements[0].play.mockImplementationOnce(() =>
          Promise.reject(new DOMException("no supported source", "NotSupportedError"))
        )
        window.api.getFileSize.mockRejectedValueOnce(new Error("ENOENT"))

        await store.setTrack(track({ title: "Gone" }))

        expect(window.api.getFileSize).toHaveBeenCalledWith("/music/song.flac")
        expect(window.api.showToast).toHaveBeenCalledWith(
          expect.stringMatching(/Gone.*missing or was moved/),
          "error"
        )
      })
    })

    describe("interrupted play() calls", () => {
      // First play() stays pending until the test settles it, like a real
      // element mid-load; later play() calls resolve normally.
      function deferFirstPlay() {
        let settle
        const pending = new Promise((resolve, reject) => {
          settle = { resolve, reject }
        })
        audioMocks.audioElements[0].play.mockImplementationOnce(() => pending)
        return settle
      }

      it("does not report a play() aborted by a newer track as a failure", async () => {
        const store = usePlayerStore()
        const first = deferFirstPlay()

        const p1 = store.setTrack(track({ id: 1, file_path: "/music/a.flac" }))
        const p2 = store.setTrack(track({ id: 2, file_path: "/music/b.flac" }))
        first.reject(new DOMException("interrupted by a new load request", "AbortError"))
        await Promise.all([p1, p2])

        expect(window.api.showToast).not.toHaveBeenCalled()
        expect(store.currentTrack.file_path).toBe("/music/b.flac")
        expect(store.isPlaying).toBe(true)
        expect(audioMocks.audioElements[0].play).toHaveBeenCalledTimes(2)
      })

      it("does not count a track that was skipped before it started playing", async () => {
        const store = usePlayerStore()
        const first = deferFirstPlay()

        const p1 = store.setTrack(track({ id: 1, title: "Skipped", file_path: "/music/a.flac" }))
        const p2 = store.setTrack(track({ id: 2, title: "Kept", file_path: "/music/b.flac" }))
        first.reject(new DOMException("interrupted by a new load request", "AbortError"))
        await Promise.all([p1, p2])

        expect(window.api.incrementPlayCount).toHaveBeenCalledTimes(1)
        expect(window.api.incrementPlayCount).toHaveBeenCalledWith(2)
        expect(window.api.lastfmNowPlaying).toHaveBeenCalledTimes(1)
        expect(window.api.lastfmNowPlaying).toHaveBeenCalledWith(
          expect.objectContaining({ title: "Kept" })
        )
      })

      it("ignores any failure from a play() that a newer track has already replaced", async () => {
        const store = usePlayerStore()
        store.queue = [
          track({ file_path: "/music/a.flac" }),
          track({ file_path: "/music/b.flac" }),
          track({ file_path: "/music/c.flac" }),
        ]
        const first = deferFirstPlay()

        const p1 = store.setTrack(store.queue[0], false)
        const p2 = store.setTrack(store.queue[1], false)
        first.reject(new Error("unsupported codec"))
        await Promise.all([p1, p2])

        // The stale failure must not toast or advance the queue past track b.
        expect(window.api.showToast).not.toHaveBeenCalled()
        expect(store.currentTrack.file_path).toBe("/music/b.flac")
        expect(audioMocks.audioElements[0].src).toBe(
          `echovault-audio://local/${encodeURIComponent("/music/b.flac")}`
        )
        expect(audioMocks.audioElements[0].play).toHaveBeenCalledTimes(2)
      })

      it("treats an AbortError for the current track (e.g. paused while loading) as neither an error nor a skip", async () => {
        const store = usePlayerStore()
        store.queue = [
          track({ file_path: "/music/a.flac" }),
          track({ file_path: "/music/b.flac" }),
        ]
        const first = deferFirstPlay()

        const p1 = store.setTrack(store.queue[0], false)
        first.reject(new DOMException("interrupted by a call to pause()", "AbortError"))
        await p1

        expect(window.api.showToast).not.toHaveBeenCalled()
        expect(store.currentTrack.file_path).toBe("/music/a.flac")
        expect(audioMocks.audioElements[0].play).toHaveBeenCalledTimes(1)
      })
    })
  })

  describe("togglePlay", () => {
    it("does nothing without a current track", async () => {
      const store = usePlayerStore()
      await store.togglePlay()
      expect(audioMocks.audioElements[0].play).not.toHaveBeenCalled()
    })

    it("pauses when currently playing", async () => {
      const store = usePlayerStore()
      store.currentTrack = track()
      store.isPlaying = true
      await store.togglePlay()
      expect(audioMocks.audioElements[0].pause).toHaveBeenCalledOnce()
      expect(store.isPlaying).toBe(false)
      expect(window.api.updateTrayNowPlaying).toHaveBeenCalledWith(
        expect.objectContaining({ isPlaying: false })
      )
    })

    it("resumes an already-loaded src without re-invoking playTrack", async () => {
      const store = usePlayerStore()
      store.currentTrack = track()
      store.isPlaying = false
      audioMocks.audioElements[0].src = "echovault-audio://local/x"
      await store.togglePlay()
      expect(audioMocks.audioElements[0].play).toHaveBeenCalledOnce()
      expect(store.isPlaying).toBe(true)
    })
  })

  describe("seekTo", () => {
    it("does nothing without a current track", () => {
      const store = usePlayerStore()
      audioMocks.audioElements[0].duration = 200
      store.seekTo(50)
      expect(audioMocks.audioElements[0].currentTime).toBe(0)
    })

    it("does nothing when the audio element has no finite duration", () => {
      const store = usePlayerStore()
      store.currentTrack = track()
      audioMocks.audioElements[0].duration = NaN
      store.seekTo(50)
      expect(audioMocks.audioElements[0].currentTime).toBe(0)
    })

    it("clamps the target time to [0, duration] and updates progress", () => {
      const store = usePlayerStore()
      store.currentTrack = track()
      audioMocks.audioElements[0].duration = 200

      store.seekTo(-10)
      expect(audioMocks.audioElements[0].currentTime).toBe(0)

      store.seekTo(300)
      expect(audioMocks.audioElements[0].currentTime).toBe(200)
      expect(store.progress).toBe(1)

      store.seekTo(50)
      expect(store.currentTime).toBe(50)
      expect(store.progress).toBeCloseTo(0.25)
    })
  })

  describe("startProgressUpdater / scrobbling", () => {
    it("scrobbles once a track crosses the half-duration threshold, and only once", async () => {
      vi.useFakeTimers()
      const store = usePlayerStore()
      store.currentTrack = track({ duration: 100 })
      store.isPlaying = true
      audioMocks.audioElements[0].duration = 100
      audioMocks.audioElements[0].currentTime = 60 // past the 50s half-duration mark

      store.startProgressUpdater()
      await vi.advanceTimersByTimeAsync(200)

      expect(store.scrobbleSent).toBe(true)
      expect(window.api.lastfmScrobble).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(200)
      expect(window.api.lastfmScrobble).toHaveBeenCalledTimes(1)
    })

    it("does not scrobble tracks under 30 seconds", async () => {
      vi.useFakeTimers()
      const store = usePlayerStore()
      store.currentTrack = track({ duration: 20 })
      store.isPlaying = true
      audioMocks.audioElements[0].duration = 20
      audioMocks.audioElements[0].currentTime = 15

      store.startProgressUpdater()
      await vi.advanceTimersByTimeAsync(200)

      expect(window.api.lastfmScrobble).not.toHaveBeenCalled()
    })
  })

  describe("repeat one", () => {
    const el = () => audioMocks.audioElements[0]

    it("counts each replay as a new play: now-playing, play count, and a fresh scrobble", async () => {
      vi.useFakeTimers()
      const store = usePlayerStore()
      store.repeatMode = "one"
      const t = track({ id: 7, duration: 100 })
      await store.setTrack(t)
      el().duration = 100

      // First play crosses the half-way mark and scrobbles.
      el().currentTime = 60
      await vi.advanceTimersByTimeAsync(200)
      expect(window.api.lastfmScrobble).toHaveBeenCalledTimes(1)

      // It ends and repeats.
      el().currentTime = 100
      await el().onended()

      expect(el().currentTime).toBe(0)
      expect(store.scrobbleSent).toBe(false)
      expect(window.api.lastfmNowPlaying).toHaveBeenCalledTimes(2)
      expect(window.api.incrementPlayCount).toHaveBeenCalledTimes(2)
      expect(window.api.incrementPlayCount).toHaveBeenLastCalledWith(7)

      // The replay scrobbles again once it passes the half-way mark.
      el().currentTime = 60
      await vi.advanceTimersByTimeAsync(200)
      expect(window.api.lastfmScrobble).toHaveBeenCalledTimes(2)
    })

    it("does not report a replay that never started", async () => {
      const store = usePlayerStore()
      store.repeatMode = "one"
      await store.setTrack(track({ id: 7 }))
      window.api.lastfmNowPlaying.mockClear()
      window.api.incrementPlayCount.mockClear()
      el().play.mockRejectedValueOnce(Object.assign(new Error("gone"), { name: "NotAllowedError" }))

      await el().onended()

      expect(window.api.lastfmNowPlaying).not.toHaveBeenCalled()
      expect(window.api.incrementPlayCount).not.toHaveBeenCalled()
    })
  })

  describe("loudness normalization levels", () => {
    const norm = () => audioMocks.gains[1].gain // the pre-EQ normalization gain
    const feed = (sample, peak) =>
      playerAnalyser.getFloatTimeDomainData.mockImplementation((buf) => {
        buf.fill(sample)
        if (peak !== undefined) buf[0] = peak
      })
    const settle = async () => {
      playerContext.currentTime += 2 // past the 1.5 s measuring window
      await vi.advanceTimersByTimeAsync(200)
    }

    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      playerAnalyser.getFloatTimeDomainData.mockImplementation((buf) => buf.fill(0))
    })

    it("never boosts a track past full scale: gain is capped by the measured peak", async () => {
      const store = usePlayerStore()
      store.normalizationEnabled = true
      // Quiet body (RMS 0.05 wants about +8 dB, x2.5) with one near-full-scale peak.
      feed(0.05, 0.9)
      await store.setTrack(track({ file_path: "peaky.flac" }))

      await settle()

      expect(norm().value * 0.9).toBeLessThanOrEqual(1)
      expect(norm().value).toBeGreaterThan(1) // still boosted a little, up to the headroom
    })

    it("still applies the full boost when there is headroom", async () => {
      const store = usePlayerStore()
      store.normalizationEnabled = true
      feed(0.05) // RMS -26 dBFS, peak 0.05: plenty of headroom, +8 dB
      await store.setTrack(track({ file_path: "quiet.flac" }))

      await settle()

      expect(norm().value).toBeCloseTo(Math.pow(10, 8 / 20), 1)
    })

    it("restores a track's level immediately when it is played again, without re-measuring", async () => {
      const store = usePlayerStore()
      store.normalizationEnabled = true

      feed(0.05)
      await store.setTrack(track({ id: 1, file_path: "a.flac" }))
      await settle()
      const levelA = norm().value

      feed(0.2) // a much louder track, which pulls the gain down
      await store.setTrack(track({ id: 2, file_path: "b.flac" }))
      await settle()
      expect(norm().value).toBeLessThan(1)

      // Back to A: its level is applied at once, before any measuring...
      await store.setTrack(track({ id: 1, file_path: "a.flac" }))
      expect(norm().value).toBeCloseTo(levelA, 5)

      // ...and the (now louder-looking) samples don't re-measure it away.
      await settle()
      expect(norm().value).toBeCloseTo(levelA, 5)
    })

    it("a repeat-one replay keeps its level instead of re-measuring", async () => {
      const store = usePlayerStore()
      store.normalizationEnabled = true
      store.repeatMode = "one"
      feed(0.05)
      await store.setTrack(track({ id: 1, file_path: "a.flac" }))
      await settle()
      const level = norm().value

      feed(0.3)
      await audioMocks.audioElements[0].onended()
      await settle()

      expect(norm().value).toBeCloseTo(level, 5)
    })
  })

  describe("audio output loss", () => {
    const ctx = () => playerContext
    const el = () => audioMocks.audioElements[0]
    const devices = (...ids) => ids.map((deviceId) => ({ kind: "audiooutput", deviceId, label: deviceId }))
    const deviceChange = () => navigator.mediaDevices.ondevicechange()

    async function playing() {
      const store = usePlayerStore()
      await store.setTrack(track())
      return store
    }

    describe("when the audio context stops running while we think we're playing", () => {
      it("resumes it and keeps playing if that works", async () => {
        const store = await playing()
        ctx().state = "suspended"

        ctx().onstatechange()

        await vi.waitFor(() => expect(ctx().state).toBe("running"))
        expect(ctx().resume).toHaveBeenCalled()
        expect(store.isPlaying).toBe(true)
        expect(window.api.showToast).not.toHaveBeenCalled()
      })

      it("stops showing 'playing', pauses the element and tells the user when it can't be resumed", async () => {
        const store = await playing()
        ctx().state = "suspended"
        ctx().resume.mockImplementationOnce(() => Promise.resolve()) // resolves, but stays suspended

        ctx().onstatechange()

        await vi.waitFor(() => expect(store.isPlaying).toBe(false))
        expect(el().pause).toHaveBeenCalled()
        expect(window.api.showToast).toHaveBeenCalledWith(
          expect.stringContaining("interrupted"),
          "error"
        )
        expect(window.api.updateTrayNowPlaying).toHaveBeenLastCalledWith(
          expect.objectContaining({ isPlaying: false })
        )
      })

      it("gives up after a timeout if resume() never settles", async () => {
        const store = await playing()
        vi.useFakeTimers()
        ctx().state = "suspended"
        ctx().resume.mockImplementationOnce(() => new Promise(() => {}))

        ctx().onstatechange()
        await vi.advanceTimersByTimeAsync(5000)

        expect(store.isPlaying).toBe(false)
        expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("interrupted"), "error")
      })

      it("does not touch anything when the user had already paused", async () => {
        const store = await playing()
        await store.togglePlay() // pause
        ctx().resume.mockClear()
        ctx().state = "suspended"

        ctx().onstatechange()
        await Promise.resolve()

        expect(ctx().resume).not.toHaveBeenCalled()
        expect(window.api.showToast).not.toHaveBeenCalled()
      })

      it("ignores a state change back to running", async () => {
        await playing()
        ctx().resume.mockClear()

        ctx().onstatechange() // state is "running"
        await Promise.resolve()

        expect(ctx().resume).not.toHaveBeenCalled()
        expect(window.api.showToast).not.toHaveBeenCalled()
      })

      it("stops (without trying to resume) when the context has been closed", async () => {
        const store = await playing()
        ctx().resume.mockClear()
        ctx().state = "closed"

        ctx().onstatechange()

        await vi.waitFor(() => expect(store.isPlaying).toBe(false))
        expect(ctx().resume).not.toHaveBeenCalled()
      })
    })

    describe("when the selected output device goes away", () => {
      it("falls back to the system default, saves that, and says so", async () => {
        const store = await playing()
        store.outputDeviceId = "usb-dac"
        localStorage.setItem("outputDeviceId", "usb-dac")
        navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce(devices("default", "speakers"))

        deviceChange()

        await vi.waitFor(() => expect(ctx().setSinkId).toHaveBeenCalledWith(""))
        await vi.waitFor(() => expect(store.outputDeviceId).toBe(""))
        expect(localStorage.getItem("outputDeviceId")).toBe("")
        expect(window.api.showToast).toHaveBeenCalledWith(
          expect.stringContaining("disconnected"),
          "info"
        )
      })

      it("leaves the selection alone while that device is still present", async () => {
        const store = await playing()
        store.outputDeviceId = "usb-dac"
        navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce(devices("default", "usb-dac"))

        deviceChange()
        await vi.waitFor(() => expect(store.outputDevices).toHaveLength(2))

        expect(ctx().setSinkId).not.toHaveBeenCalled()
        expect(store.outputDeviceId).toBe("usb-dac")
      })

      it("does nothing when already on the system default (the OS handles that)", async () => {
        const store = await playing()
        store.outputDeviceId = ""
        navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce(devices("default"))

        deviceChange()
        await vi.waitFor(() => expect(store.outputDevices).toHaveLength(1))

        expect(ctx().setSinkId).not.toHaveBeenCalled()
        expect(window.api.showToast).not.toHaveBeenCalled()
      })

      it("does not guess when the browser hides device ids", async () => {
        const store = await playing()
        store.outputDeviceId = "usb-dac"
        navigator.mediaDevices.enumerateDevices.mockResolvedValueOnce(devices("", ""))

        deviceChange()
        await vi.waitFor(() => expect(store.outputDevices).toHaveLength(2))

        expect(ctx().setSinkId).not.toHaveBeenCalled()
        expect(store.outputDeviceId).toBe("usb-dac")
      })

      it("falls back to the default when the output reports an error and a device was selected", async () => {
        const store = await playing()
        store.outputDeviceId = "usb-dac"

        ctx().onerror()

        await vi.waitFor(() => expect(ctx().setSinkId).toHaveBeenCalledWith(""))
        expect(store.outputDeviceId).toBe("")
      })

      it("is also armed when playback resumes from pause, not only when a track starts", async () => {
        const store = await playing()
        await store.togglePlay() // pause
        ctx().onstatechange = null
        navigator.mediaDevices.ondevicechange = null

        await store.togglePlay() // resume

        expect(ctx().onstatechange).toBeTypeOf("function")
        expect(navigator.mediaDevices.ondevicechange).toBeTypeOf("function")
      })
    })
  })

  describe("getLyrics", () => {
    it("stores fetched lyrics for the current track", async () => {
      const store = usePlayerStore()
      store.currentTrack = track()
      window.api.getLyrics.mockResolvedValue({ text: "la la la", source: "embedded", synchronized: false })
      await store.getLyrics()
      expect(store.lyrics).toEqual({ text: "la la la", source: "embedded", synchronized: false })
    })

    it("clears lyrics when the lookup fails", async () => {
      const store = usePlayerStore()
      store.currentTrack = track()
      store.lyrics = { text: "stale" }
      window.api.getLyrics.mockRejectedValue(new Error("network error"))
      await store.getLyrics()
      expect(store.lyrics).toBeNull()
    })

    it("uses the catalog id for Apple library songs", async () => {
      const store = usePlayerStore()
      store.currentTrack = track({
        source: "apple",
        apple_id: "i.abc123",
        catalog_id: "1443896502",
        file_path: "apple://1443896502",
      })
      const getAppleLyrics = vi.fn().mockResolvedValue({ text: "hi", source: "apple", synchronized: false })
      window.api.apple = { ...window.api.apple, getLyrics: getAppleLyrics }
      await store.getLyrics()
      expect(getAppleLyrics).toHaveBeenCalledWith("1443896502")
    })

    it("does nothing without a current track", async () => {
      const store = usePlayerStore()
      store.currentTrack = {}
      await store.getLyrics()
      expect(window.api.getLyrics).not.toHaveBeenCalled()
    })
  })
})

describe("Apple Music routing", () => {
  const catalog = () => track({ id: undefined, source: "apple", file_path: "apple://123" })
  const local = () => track()
  let store

  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    store = usePlayerStore()
    if (FakeAppleBackend.instance) FakeAppleBackend.instance.failure = null
  })
  afterEach(() => store.progressTimer && clearInterval(store.progressTimer))

  const webSrc = () => audioMocks.audioElements[0].src

  it("plays a catalog track on the Widevine backend", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://123")
    expect(FakeAppleBackend.instance.loaded.at(-1)).toBe("apple://123")
    expect(store.appleEncrypted).toBe(true)
  })

  it("keeps a library upload on the web backend", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://i.abc")
    expect(webSrc()).toContain("echovault-audio://apple/i.abc")
    expect(store.appleEncrypted).toBe(false)
  })

  it("streams a server song on the web backend, with no gapless join or waveform", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://123")
    store.currentTrack = { file_path: "server://1/x", container: "m4a", bitDepth: 16, duration: 90 }
    await store.playTrack("server://1/x")
    expect(webSrc()).toContain("echovault-audio://server/1/x")
    expect(store.appleEncrypted).toBe(false)
    // converted by the server, so the length comes from the song record
    expect(store.duration).toBe(90)
    expect(store.waveform).toEqual([])
  })

  it("streams a YouTube song on the web backend", async () => {
    store.playbackEngine = "native"
    store.currentTrack = { file_path: "youtube://abcdefghijk", source: "youtube", duration: 90 }
    await store.playTrack("youtube://abcdefghijk")
    expect(webSrc()).toContain("echovault-audio://youtube/abcdefghijk")
    expect(store.duration).toBe(90)
    expect(store.waveform).toEqual([])
  })

  it("asks for a YouTube song's lyrics by name, not by path", async () => {
    window.api.youtube = { lyrics: vi.fn().mockResolvedValue({ text: "la", synchronized: false, source: "online" }) }
    store.currentTrack = { file_path: "youtube://abcdefghijk", source: "youtube", title: "T", artist: "A", album: "Al", duration: 90 }
    await store.getLyrics()
    expect(window.api.youtube.lyrics).toHaveBeenCalledWith({ title: "T", artist: "A", album: "Al", duration: 90 }, expect.anything())
    expect(store.lyrics.text).toBe("la")
  })

  it("goes back to the web backend for a local file and releases the Apple one", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://123")
    FakeAppleBackend.instance.dispose.mockClear()
    store.currentTrack = local()
    await store.playTrack("/music/song.flac")
    expect(webSrc()).toContain("echovault-audio://local/")
    expect(FakeAppleBackend.instance.dispose).toHaveBeenCalled()
    expect(store.appleEncrypted).toBe(false)
  })

  it("sends volume and output device to the Apple backend", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://123")
    store.setVolume(0.3)
    expect(FakeAppleBackend.instance.setVolume).toHaveBeenLastCalledWith(0.3)
    await store.setOutputDevice("dac")
    expect(FakeAppleBackend.instance.setOutputDevice).toHaveBeenLastCalledWith("dac")
  })

  it("still moves on at the end of a track that was paused while loading", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://123")
    FakeAppleBackend.instance.play.mockRejectedValueOnce(new DOMException("paused", "AbortError"))
    FakeAppleBackend.instance.onEnded.mockClear()
    await store.playTrack("apple://123")
    expect(FakeAppleBackend.instance.onEnded).toHaveBeenCalledWith(expect.any(Function))
  })

  it("leaves the loading state and says why when Apple refuses the license", async () => {
    store.currentTrack = catalog()
    await store.playTrack("apple://123")
    FakeAppleBackend.instance.failure = { code: "LICENSE_REFUSED", message: "no subscription" }
    expect(await store.playTrack("apple://123")).toBe(false)
    expect(store.isLoading).toBe(false)
    expect(store.playbackError).toMatchObject({ kind: "refused" })
  })
})
