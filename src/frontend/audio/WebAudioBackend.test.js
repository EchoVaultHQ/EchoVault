import { audioMocks } from "../store/player.audio-mocks.js"
import { describe, it, expect, vi } from "vitest"
import { PlaybackBackend } from "./PlaybackBackend.js"
import { WebAudioBackend } from "./WebAudioBackend.js"
import { EQ_BANDS } from "../utils/eqPresets.js"

function create(overrides = {}) {
  return new WebAudioBackend({
    volume: 0.5,
    eqGainsDb: EQ_BANDS.map(() => 0),
    normalizationEnabled: false,
    outputDeviceId: "",
    ...overrides,
  })
}

describe("WebAudioBackend", () => {
  it("overrides every PlaybackBackend member, so a new backend can't silently skip one", () => {
    const names = Object.getOwnPropertyNames(PlaybackBackend.prototype).filter(
      (n) => n !== "constructor"
    )
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) {
      expect(
        Object.getOwnPropertyNames(WebAudioBackend.prototype),
        `WebAudioBackend is missing ${name}`
      ).toContain(name)
    }
  })

  it("applies the initial volume with the cubic taper and the initial EQ gains", () => {
    const gainsBefore = audioMocks.gains.length
    const filtersBefore = audioMocks.filters.length
    create({ volume: 0.8, eqGainsDb: EQ_BANDS.map((_, i) => i) })

    expect(audioMocks.gains[gainsBefore].gain.value).toBeCloseTo(0.512)
    expect(audioMocks.filters[filtersBefore + 3].gain.value).toBe(3)
  })

  it("loads a file by pointing the element at the echovault-audio stream URL", () => {
    const backend = create()
    expect(backend.hasSource).toBe(false)
    backend.load("/music/a b.flac")
    expect(backend.hasSource).toBe(true)
    expect(backend.el.src).toBe("echovault-audio://local/" + encodeURIComponent("/music/a b.flac"))
    expect(backend.el.load).toHaveBeenCalled()
  })

  it("reports a media error as a plain { code, message } object, or null", () => {
    const backend = create()
    expect(backend.getError()).toBeNull()
    backend.el.error = { code: 4, message: "boom", extra: "dropped" }
    expect(backend.getError()).toEqual({ code: 4, message: "boom" })
  })

  describe("Apple catalog streams (live, not seekable in the element)", () => {
    it("reports the catalog duration, not the element's Infinity", () => {
      const backend = create()
      backend.load("apple://1234567", { knownDuration: 215 })
      backend.el.duration = Infinity
      expect(backend.duration).toBe(215)
    })

    it("seeks by reopening the stream at an offset and counts time from there", () => {
      vi.useFakeTimers()
      try {
        const backend = create()
        backend.load("apple://1234567", { knownDuration: 215 })
        backend.el.paused = false
        backend.el.play = vi.fn(() => Promise.resolve())
        backend.el.currentTime = 0

        backend.seek(90)
        expect(backend.currentTime).toBe(90) // follows the target while the stream reopens
        vi.advanceTimersByTime(250)

        expect(backend.el.src).toBe("echovault-audio://apple/1234567?start=90000")
        expect(backend.el.play).toHaveBeenCalled() // load() pauses; it was playing, so resume
        backend.el.currentTime = 4
        expect(backend.currentTime).toBe(94)
      } finally {
        vi.useRealTimers()
      }
    })

    it("exposes a promise that settles once the reopened stream is playing", async () => {
      vi.useFakeTimers()
      try {
        const backend = create()
        backend.load("apple://1234567", { knownDuration: 215 })
        backend.el.paused = false
        backend.el.play = vi.fn(() => Promise.resolve())
        expect(backend.seekSettled()).toBeNull()
        backend.seek(60)
        const pending = backend.seekSettled()
        expect(pending).toBeInstanceOf(Promise)
        vi.advanceTimersByTime(250)
        await pending
        expect(backend.seekSettled()).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it("coalesces rapid seeks into one reopen", () => {
      vi.useFakeTimers()
      try {
        const backend = create()
        backend.load("apple://1234567", { knownDuration: 215 })
        backend.el.paused = false
        backend.el.play = vi.fn(() => Promise.resolve())
        backend.seek(10)
        backend.seek(20)
        backend.seek(30)
        vi.advanceTimersByTime(250)
        expect(backend.el.src).toContain("start=30000")
        expect(backend.el.play).toHaveBeenCalledTimes(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it("still seeks library uploads (i.…) and local files through the element", () => {
      const backend = create()
      backend.load("apple://i.AbC123", { knownDuration: 215 })
      backend.seek(50)
      expect(backend.el.currentTime).toBe(50)
    })
  })
})
