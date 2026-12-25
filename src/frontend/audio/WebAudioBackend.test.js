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

  describe("Apple library uploads", () => {
    it("seeks them through the element, like a local file", () => {
      const backend = create()
      backend.load("apple://i.AbC123")
      backend.seek(50)
      expect(backend.el.currentTime).toBe(50)
    })
  })
})

describe("WebAudioBackend server streams", () => {
  it("streams a server path through the proxy and seeks a raw one on the element", () => {
    const backend = create()
    backend.load("server://2/a b")
    expect(backend.el.src).toBe("echovault-audio://server/2/a%20b")
    backend.seek(42)
    expect(backend.el.currentTime).toBe(42)
  })

  it("restarts a converted stream at the seek position", () => {
    const backend = create()
    backend.load("server://2/x", { converted: true, knownDuration: 200 })
    expect(backend.duration).toBe(200)
    backend.seek(60.7)
    expect(backend.el.src).toBe("echovault-audio://server/2/x?t=60")
    backend.el.currentTime = 5
    expect(backend.currentTime).toBe(65)
    backend.load("/music/a.flac")
    backend.el.currentTime = 5
    expect(backend.currentTime).toBe(5)
  })

  it("keeps asking for conversion when seeking a force-converted stream", () => {
    const backend = create()
    backend.load("server://2/x", { converted: true, forceConvert: true, knownDuration: 200 })
    expect(backend.el.src).toBe("echovault-audio://server/2/x?convert=1")
    backend.seek(30)
    expect(backend.el.src).toBe("echovault-audio://server/2/x?convert=1&t=30")
  })
})
