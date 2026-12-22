import { describe, it, expect, vi, beforeEach } from "vitest"
import { reactive } from "vue"
import { PlaybackBackend } from "./PlaybackBackend.js"
import { EngineBackend, toMediaError } from "./EngineBackend.js"
import { EQ_BANDS } from "../utils/eqPresets.js"

/** window.api.engine, with the requests recorded and events pushed by hand. */
function fakeApi() {
  const api = {
    calls: [],
    handlers: { event: new Set(), state: new Set() },
    replies: {},
    request: vi.fn(async (cmd, fields) => {
      // Electron's IPC structured-clones its arguments; a Vue reactive Proxy throws here.
      fields = structuredClone(fields)
      api.calls.push([cmd, fields])
      const r = api.replies[cmd]
      return typeof r === "function" ? r(fields) : (r ?? { ok: true, reply: { event: "ack" } })
    }),
    onEvent: (fn) => (api.handlers.event.add(fn), () => api.handlers.event.delete(fn)),
    onState: (fn) => (api.handlers.state.add(fn), () => api.handlers.state.delete(fn)),
    emit: (ev) => api.handlers.event.forEach((fn) => fn(ev)),
    state: (change) => api.handlers.state.forEach((fn) => fn(change)),
    names: () => api.calls.map((c) => c[0]),
  }
  return api
}

let api
function create(overrides = {}) {
  return new EngineBackend(api, {
    volume: 0.5,
    eqGainsDb: EQ_BANDS.map(() => 0),
    normalizationEnabled: false,
    outputDeviceId: "",
    ...overrides,
  })
}
const settle = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  api = fakeApi()
  window.api = { warn: vi.fn(), ...window.api }
})

describe("EngineBackend as a PlaybackBackend", () => {
  it("overrides every PlaybackBackend member", () => {
    const names = Object.getOwnPropertyNames(PlaybackBackend.prototype).filter((n) => n !== "constructor")
    for (const name of names) {
      expect(Object.getOwnPropertyNames(EngineBackend.prototype), `missing ${name}`).toContain(name)
    }
  })
})

describe("starting up", () => {
  it("brings the engine to what the UI shows before the first track", async () => {
    create({ volume: 0.8, eqGainsDb: EQ_BANDS.map((_, i) => i), normalizationEnabled: true })
    await settle()
    expect(api.calls).toEqual([
      ["set_volume", { volume: 0.8 }],
      ["set_eq", { gains_db: EQ_BANDS.map((_, i) => i) }],
      ["set_replaygain", { mode: "track", preamp_db: 0 }],
    ])
  })

  it("selects the saved output device", async () => {
    create({ outputDeviceId: "dev-7" })
    await settle()
    expect(api.calls).toContainEqual(["set_device", { device: "dev-7" }])
  })
})

describe("output mode", () => {
  it("opens the saved device in the saved mode with one set_output, not set_device", async () => {
    create({ outputDeviceId: "dev-7", outputMode: "exclusive", bitPerfect: true })
    await settle()
    expect(api.calls).toContainEqual(["set_output", { device: "dev-7", mode: "exclusive", bit_perfect: true }])
    expect(api.names()).not.toContain("set_device")
  })

  it("sends nothing extra for shared mode with the system default", async () => {
    create()
    await settle()
    expect(api.names()).not.toContain("set_output")
  })

  it("keeps the device it was given when the mode changes later", async () => {
    const b = create()
    await b.setOutputDevice("dev-3")
    await b.setOutputMode("exclusive", false)
    expect(api.calls.at(-1)).toEqual(["set_output", { device: "dev-3", mode: "exclusive", bit_perfect: false }])
  })

  it("rejects when the engine refuses the mode", async () => {
    const b = create()
    api.replies.set_output = { ok: false, code: "device_failed", message: "no such device" }
    await expect(b.setOutputMode("exclusive", true)).rejects.toThrow("no such device")
  })

  it("reports how the device was opened from output_info", async () => {
    const b = create()
    const seen = vi.fn()
    b.onOutputInfo(seen)
    expect(b.outputInfo).toBeNull()
    expect(b.outputSampleRate).toBe(0)
    api.emit({
      event: "output_info",
      device: "d",
      device_name: "USB DAC",
      mode: "exclusive",
      sample_rate: 96000,
      bit_depth: 24,
      float: false,
      channels: 2,
      converting: false,
      bit_perfect: true,
    })
    expect(b.outputInfo).toEqual({
      deviceName: "USB DAC",
      mode: "exclusive",
      sampleRate: 96000,
      bitDepth: 24,
      float: false,
      channels: 2,
      converting: false,
      bitPerfect: true,
      fallbackReason: "",
    })
    expect(b.outputSampleRate).toBe(96000)
    expect(seen).toHaveBeenCalledWith(b.outputInfo)
  })

  it("carries the fallback reason and treats an absent bit_perfect as false", () => {
    const b = create()
    api.emit({ event: "output_info", mode: "shared", sample_rate: 48000, bit_depth: 32, float: true, channels: 2, converting: true, fallback_reason: "device busy" })
    expect(b.outputInfo).toMatchObject({ mode: "shared", bitPerfect: false, converting: true, fallbackReason: "device busy" })
  })
})

describe("transport", () => {
  it("runs load, play and seek in the order they were asked for", async () => {
    const b = create()
    await settle()
    api.calls.length = 0
    let releaseLoad
    api.replies.load = () => new Promise((r) => (releaseLoad = () => r({ ok: true, reply: {} })))
    b.load("/m/a.flac")
    const playing = b.play()
    b.seek(12.5)
    await settle()
    expect(api.names()).toEqual(["load"]) // play waits for the load
    releaseLoad()
    await playing
    await settle()
    expect(api.calls).toEqual([
      ["load", { path: "/m/a.flac" }],
      ["play", undefined],
      ["seek", { position_ms: 12500 }],
    ])
  })

  it("play() rejects when the load failed, and getError() says why in MediaError terms", async () => {
    const b = create()
    api.replies.load = { ok: false, code: "unsupported_format", message: "no decoder" }
    b.load("/m/x.dsf")
    await expect(b.play()).rejects.toThrow("no decoder")
    expect(b.getError()).toEqual({ code: 4, message: "DECODER_ERROR_NOT_SUPPORTED: no decoder" })
    expect(api.names()).not.toContain("play")
  })

  it("play() rejects when the engine refuses to play", async () => {
    const b = create()
    api.replies.play = { ok: false, code: "device_failed", message: "no device" }
    b.load("/m/a.flac")
    await expect(b.play()).rejects.toThrow("no device")
  })

  it("pause and stop-style calls reach the engine", async () => {
    const b = create()
    await settle()
    api.calls.length = 0
    b.pause()
    await settle()
    expect(api.names()).toEqual(["pause"])
  })

  it("knows whether something was loaded", () => {
    const b = create()
    expect(b.hasSource).toBe(false)
    b.load("/m/a.flac")
    expect(b.hasSource).toBe(true)
  })

  it("clears the previous error on a new load", async () => {
    const b = create()
    api.replies.load = { ok: false, code: "decode_failed", message: "bad" }
    b.load("/m/a.flac")
    await b.play().catch(() => {})
    expect(b.getError()).not.toBeNull()
    api.replies.load = { ok: true, reply: {} }
    b.load("/m/b.flac")
    expect(b.getError()).toBeNull()
  })
})

describe("position and end of track", () => {
  async function loaded(b) {
    b.load("/m/a.flac")
    await settle()
    api.emit({ event: "track_changed", path: "/m/a.flac" })
  }

  it("reports position and duration in seconds from the engine's events", async () => {
    const b = create()
    await loaded(b)
    api.emit({ event: "position", position_ms: 1500, duration_ms: 240000 })
    expect(b.poll()).toEqual({ currentTime: 1.5, duration: 240 })
    expect(b.currentTime).toBe(1.5)
    expect(b.duration).toBe(240)
  })

  it("has no duration until the engine reports one", async () => {
    const b = create()
    await loaded(b)
    api.emit({ event: "position", position_ms: 100, duration_ms: 0 })
    expect(Number.isNaN(b.duration)).toBe(true)
  })

  it("ignores the last track's position and end while a new load is in flight", async () => {
    const b = create()
    await loaded(b)
    api.emit({ event: "position", position_ms: 9000, duration_ms: 10000 })
    const onEnded = vi.fn()
    b.onEnded(onEnded)

    b.load("/m/b.flac")
    api.emit({ event: "position", position_ms: 9100, duration_ms: 10000 }) // still the old track
    api.emit({ event: "ended" })
    expect(b.currentTime).toBe(0)
    expect(onEnded).not.toHaveBeenCalled()

    api.emit({ event: "track_changed", path: "/m/b.flac" })
    api.emit({ event: "position", position_ms: 100, duration_ms: 5000 })
    expect(b.currentTime).toBe(0.1)
    api.emit({ event: "ended" })
    expect(onEnded).toHaveBeenCalledTimes(1)
  })

  it("does not get stuck waiting for a track_changed that a failed load never sends", async () => {
    const b = create()
    await loaded(b)
    api.replies.load = { ok: false, code: "file_not_found", message: "gone" }
    b.load("/m/missing.flac")
    await settle()
    api.replies.load = { ok: true, reply: {} }
    b.load("/m/ok.flac")
    await settle()
    api.emit({ event: "track_changed" })
    api.emit({ event: "position", position_ms: 200, duration_ms: 1000 })
    expect(b.currentTime).toBe(0.2)
  })

  it("moves the reported position at once on a seek", async () => {
    const b = create()
    await loaded(b)
    b.seek(30)
    expect(b.currentTime).toBe(30)
  })

  it("clears the handler when asked", async () => {
    const b = create()
    await loaded(b)
    const onEnded = vi.fn()
    b.onEnded(onEnded)
    b.onEnded(null)
    api.emit({ event: "ended" })
    expect(onEnded).not.toHaveBeenCalled()
  })
})

describe("gapless", () => {
  async function playing(b) {
    b.load("/m/a.flac")
    await settle()
    api.emit({ event: "track_changed", path: "/m/a.flac" })
  }

  it("says it can join tracks", () => {
    expect(create().supportsGapless).toBe(true)
  })

  it("queues the next track with set_next, and clears it with null", async () => {
    const b = create()
    await playing(b)
    api.calls.length = 0
    expect(await b.setNext("/m/b.flac")).toBe(true)
    expect(await b.setNext(null)).toBe(false)
    expect(api.calls).toEqual([
      ["set_next", { path: "/m/b.flac" }],
      ["set_next", { path: null }],
    ])
  })

  it("reports the join when the engine carries on with the queued track, with no ended", async () => {
    const b = create()
    await playing(b)
    const onChanged = vi.fn()
    const onEnded = vi.fn()
    b.onTrackChanged(onChanged)
    b.onEnded(onEnded)
    api.emit({ event: "position", position_ms: 9900, duration_ms: 10000 })
    await b.setNext("/m/b.flac")

    api.emit({ event: "track_changed", path: "/m/b.flac" })
    expect(onChanged).toHaveBeenCalledWith("/m/b.flac")
    expect(onEnded).not.toHaveBeenCalled()
    // position restarts for the new track, its length is not known yet
    expect(b.currentTime).toBe(0)
    expect(Number.isNaN(b.duration)).toBe(true)
    api.emit({ event: "position", position_ms: 100, duration_ms: 5000 })
    expect(b.poll()).toEqual({ currentTime: 0.1, duration: 5 })
    // and `ended` still comes once, after the last track
    api.emit({ event: "ended" })
    expect(onEnded).toHaveBeenCalledTimes(1)
  })

  it("reports a join only once per queued track", async () => {
    const b = create()
    await playing(b)
    const onChanged = vi.fn()
    b.onTrackChanged(onChanged)
    await b.setNext("/m/b.flac")
    api.emit({ event: "track_changed", path: "/m/b.flac" })
    api.emit({ event: "track_changed", path: "/m/b.flac" })
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it("does not mistake the answer to a load for a join", async () => {
    const b = create()
    await playing(b)
    const onChanged = vi.fn()
    b.onTrackChanged(onChanged)
    await b.setNext("/m/b.flac")
    b.load("/m/c.flac") // clears the engine's queue
    await settle()
    api.emit({ event: "track_changed", path: "/m/c.flac" })
    expect(onChanged).not.toHaveBeenCalled()
    // the old queue is gone: a later stray event is not a join either
    api.emit({ event: "track_changed", path: "/m/b.flac" })
    expect(onChanged).not.toHaveBeenCalled()
  })

  it("ignores a track_changed when nothing is queued", async () => {
    const b = create()
    await playing(b)
    const onChanged = vi.fn()
    b.onTrackChanged(onChanged)
    api.emit({ event: "track_changed", path: "/m/x.flac" })
    expect(onChanged).not.toHaveBeenCalled()
  })

  it("reports false and forgets the queue when the engine cannot queue the file", async () => {
    const b = create()
    await playing(b)
    const onChanged = vi.fn()
    b.onTrackChanged(onChanged)
    api.replies.set_next = { ok: false, code: "file_not_found", message: "gone" }
    expect(await b.setNext("/m/missing.flac")).toBe(false)
    expect(window.api.warn).toHaveBeenCalledWith(expect.stringContaining("set_next failed"))
    api.emit({ event: "track_changed", path: "/m/missing.flac" })
    expect(onChanged).not.toHaveBeenCalled()
  })

  it("forgets the queue when the engine restarts", async () => {
    const b = create()
    await playing(b)
    const onChanged = vi.fn()
    b.onTrackChanged(onChanged)
    await b.setNext("/m/b.flac")
    api.state({ state: "restarting" })
    api.state({ state: "ready" })
    api.emit({ event: "track_changed", path: "/m/b.flac" })
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe("measured loudness", () => {
  const rg = { track_gain_db: -4.5, track_peak: 0.93, album_gain_db: -5, album_peak: 0.97 }

  it("sends what the scan measured with a load, and nothing extra without it", async () => {
    const b = create()
    await settle() // the startup commands (volume, EQ, ReplayGain mode) land first
    api.calls.length = 0
    b.load("/m/a.flac", { replayGain: rg })
    b.load("/m/b.flac")
    b.load("/m/c.flac", { replayGain: undefined })
    await settle()
    expect(api.calls).toEqual([
      ["load", { path: "/m/a.flac", replay_gain: rg }],
      ["load", { path: "/m/b.flac" }],
      ["load", { path: "/m/c.flac" }],
    ])
  })

  it("sends it with set_next too, but never for a null (clearing) set_next", async () => {
    const b = create()
    b.load("/m/a.flac")
    await settle()
    api.calls.length = 0
    await b.setNext("/m/b.flac", { replayGain: rg })
    await b.setNext("/m/c.flac")
    await b.setNext(null, { replayGain: rg })
    expect(api.calls).toEqual([
      ["set_next", { path: "/m/b.flac", replay_gain: rg }],
      ["set_next", { path: "/m/c.flac" }],
      ["set_next", { path: null }],
    ])
  })
})

describe("errors", () => {
  it("passes an unsolicited decode error to onError", async () => {
    const b = create()
    const onError = vi.fn()
    b.onError(onError)
    api.emit({ event: "error", code: "decode_failed", message: "bad frame", id: null })
    expect(onError).toHaveBeenCalled()
    expect(b.getError()).toEqual({ code: 3, message: "bad frame" })
  })

  it("treats a lost output device as an output error, not a track error", () => {
    const b = create()
    const onError = vi.fn()
    const onOutputError = vi.fn()
    b.onError(onError)
    b.onOutputError(onOutputError)
    api.emit({ event: "error", code: "device_failed", message: "gone" })
    expect(onOutputError).toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it("ignores events it does not know", () => {
    const b = create()
    expect(() => api.emit({ event: "something_new" })).not.toThrow()
    expect(() => api.emit(null)).not.toThrow()
  })

  it("maps engine codes to the MediaError shape the store understands", () => {
    expect(toMediaError("file_not_found", "x").code).toBe(2)
    expect(toMediaError("decode_failed").code).toBe(3)
    expect(toMediaError("unsupported_format", "x").code).toBe(4)
    expect(toMediaError("something_else", "m")).toEqual({ code: 0, message: "something_else: m" })
  })
})

describe("engine process state", () => {
  it("reports the output as interrupted while the engine restarts, and gone once restarted", async () => {
    const b = create()
    const onState = vi.fn()
    b.onOutputStateChange(onState)
    b.load("/m/a.flac")
    expect(b.outputState).toBe("running")

    api.state({ state: "restarting", reason: "attempt 1" })
    expect(b.outputState).toBe("suspended")
    expect(onState).toHaveBeenCalledTimes(1)

    api.state({ state: "ready" })
    expect(b.outputState).toBe("running")
    expect(b.hasSource).toBe(false) // the engine came back empty
    expect(onState).toHaveBeenCalledTimes(2)
  })

  it("tells the store when the engine has failed for good", () => {
    const b = create()
    const onUnavailable = vi.fn()
    b.onUnavailable(onUnavailable)
    api.state({ state: "failed", reason: "crashed 5 times in a row" })
    expect(onUnavailable).toHaveBeenCalledWith("crashed 5 times in a row")
    api.state({ state: "unavailable", reason: "protocol" })
    expect(onUnavailable).toHaveBeenCalledTimes(2)
  })
})

describe("sound shaping and output", () => {
  it("sends volume linearly (the engine applies the taper) and EQ gains in dB", async () => {
    const b = create()
    await settle()
    api.calls.length = 0
    b.setVolume(0.25)
    b.setEq([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    await settle()
    expect(api.calls).toEqual([
      ["set_volume", { volume: 0.25 }],
      ["set_eq", { gains_db: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }],
    ])
  })

  it("sends gains that come from reactive store state (IPC cannot clone a Vue Proxy)", async () => {
    const b = create()
    await settle()
    api.calls.length = 0
    const state = reactive({ eqBands: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] })
    b.setEq(state.eqBands) // what the store does in setEQBand / applyEQPreset
    await settle()
    expect(api.calls).toEqual([["set_eq", { gains_db: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }]])
  })

  it("reports a request that fails instead of dropping it silently", async () => {
    const b = create()
    await settle()
    api.request.mockRejectedValueOnce(new Error("An object could not be cloned."))
    b.pause()
    await settle()
    expect(window.api.warn).toHaveBeenCalledWith(expect.stringContaining("could not be cloned"))
  })

  it("maps normalization to ReplayGain track mode", async () => {
    const b = create()
    await settle()
    api.calls.length = 0
    b.setNormalization(true)
    b.setNormalization(false)
    await settle()
    expect(api.calls).toEqual([
      ["set_replaygain", { mode: "track", preamp_db: 0 }],
      ["set_replaygain", { mode: "off", preamp_db: 0 }],
    ])
  })

  it("selects the system default with null, and rejects when the engine cannot switch", async () => {
    const b = create()
    await settle()
    api.calls.length = 0
    await b.setOutputDevice("")
    expect(api.calls).toEqual([["set_device", { device: null }]])
    api.replies.set_device = { ok: false, code: "device_failed", message: "no such device" }
    await expect(b.setOutputDevice("nope")).rejects.toThrow("no such device")
  })
})

describe("dispose", () => {
  it("stops listening, and sends no command (the process is stopped by its owner)", async () => {
    const b = create()
    const onEnded = vi.fn()
    b.onEnded(onEnded)
    b.dispose()
    await settle()
    expect(api.handlers.event.size).toBe(0)
    expect(api.handlers.state.size).toBe(0)
    expect(api.names()).not.toContain("stop")
    api.emit({ event: "ended" })
    expect(onEnded).not.toHaveBeenCalled()
  })
})

describe("DSD, waveform and spectrum", () => {
  it("asks for DoP only when it is wanted", async () => {
    const b = create()
    await b.setOutputMode("exclusive", false, true)
    expect(api.calls.at(-1)).toEqual(["set_output", { device: null, mode: "exclusive", bit_perfect: false, dop: true }])
    await b.setOutputMode("exclusive", false, false)
    expect(api.calls.at(-1)).toEqual(["set_output", { device: null, mode: "exclusive", bit_perfect: false }])
  })

  it("opens with DoP when it was saved", async () => {
    create({ outputMode: "exclusive", dop: true })
    await settle()
    expect(api.calls).toContainEqual(["set_output", { device: null, mode: "exclusive", bit_perfect: false, dop: true }])
  })

  it("reports DoP from output_info", () => {
    const b = create()
    api.emit({ event: "output_info", mode: "exclusive", sample_rate: 176400, bit_depth: 24, dop: true, bit_perfect: true })
    expect(b.outputInfo.dop).toBe(true)
  })

  it("gets a waveform without holding up the other commands", async () => {
    const b = create()
    let answer
    api.replies.analyze = () => new Promise((r) => (answer = r))
    const wave = b.waveform("/a.flac", 200)
    b.pause()
    await settle()
    expect(api.names()).toContain("pause")
    expect(api.calls).toContainEqual(["analyze", { path: "/a.flac", points: 200 }])
    answer({ ok: true, reply: { event: "analysis", waveform: [0.1, 0.9] } })
    expect(await wave).toEqual([0.1, 0.9])
  })

  it("has no waveform when the analysis fails", async () => {
    const b = create()
    api.replies.analyze = { ok: false, code: "bad_request", message: "unknown command" }
    expect(await b.waveform("/a.flac", 200)).toEqual([])
    api.replies.analyze = { ok: true, reply: { event: "analysis", waveform: [], error: "decode failed" } }
    expect(await b.waveform("/a.flac", 200)).toEqual([])
  })

  it("turns the spectrum on and passes its bands along", async () => {
    const b = create()
    const seen = vi.fn()
    b.onSpectrum(seen)
    b.setSpectrum(32)
    await settle()
    expect(api.calls).toContainEqual(["set_spectrum", { bands: 32 }])
    api.emit({ event: "spectrum", bands: [-6, -40] })
    expect(seen).toHaveBeenCalledWith([-6, -40])
  })
})
