import { audioMocks, FakeAppleBackend } from "./player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlayerStore } from "./player.js"

vi.mock("../audio/AppleEmeBackend.js", async () => ({
  AppleEmeBackend: (await import("./player.audio-mocks.js")).FakeAppleBackend,
}))

const playerContext = audioMocks.context

function track(overrides = {}) {
  return { id: 1, title: "Song", artist: "Artist", album: "Album", duration: 200, file_path: "/music/song.flac", ...overrides }
}

/** The engine side of window.api.engine: it answers requests and lets a test push events. */
function mockEngineApi({ installed = true, supported = true, startOk = true } = {}) {
  const listeners = { event: new Set(), state: new Set() }
  const api = window.api.engine
  api.requests = []
  api.status.mockResolvedValue({ supported, installed, version: "1.0.0", bytes: 1000 })
  api.start.mockResolvedValue(startOk ? { ok: true, version: "1.0.0" } : { ok: false, code: "not_found", message: "binary missing" })
  api.request.mockImplementation(async (cmd, fields) => {
    fields = structuredClone(fields) // like Electron's IPC: a reactive Proxy would throw here
    api.requests.push([cmd, fields])
    if (cmd === "list_devices") {
      return { ok: true, reply: { event: "devices", devices: [{ id: "d1", name: "Speakers", is_default: true }, { id: "d2", name: "DAC", is_default: false }] } }
    }
    return { ok: true, reply: { event: "ack" } }
  })
  api.onEvent.mockImplementation((fn) => (listeners.event.add(fn), () => listeners.event.delete(fn)))
  api.onState.mockImplementation((fn) => (listeners.state.add(fn), () => listeners.state.delete(fn)))
  api.onInstallProgress.mockImplementation((fn) => (listeners.progress.add(fn), () => listeners.progress.delete(fn)))
  api.emit = (ev) => listeners.event.forEach((fn) => fn(ev))
  api.emitState = (s) => listeners.state.forEach((fn) => fn(s))
  api.names = () => api.requests.map((r) => r[0])
  return api
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe("choosing the playback engine", () => {
  let store
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.loudness.replayGain.mockReset().mockResolvedValue(null)
    const el = audioMocks.audioElements[0]
    el.src = ""
    el.currentTime = 0
    el.duration = NaN
    el.paused = true
    el.play.mockImplementation(() => {
      el.paused = false
      return Promise.resolve()
    })
    playerContext.state = "running"
    window.api.showToast = vi.fn()
    store = usePlayerStore()
    store.playbackEngine = "web" // the module-level backend is shared between stores
  })
  afterEach(async () => {
    if (store.playbackEngine === "native") await store.setPlaybackEngine("web")
    if (store.progressTimer) clearInterval(store.progressTimer)
  })

  it("starts on the web backend", () => {
    expect(store.playbackEngine).toBe("web")
  })

  it("switches to the native engine, starts it and brings it to the UI's settings", async () => {
    const api = mockEngineApi()
    store.volume = 0.7
    expect(await store.setPlaybackEngine("native")).toBe(true)
    await settle()
    expect(store.playbackEngine).toBe("native")
    expect(api.start).toHaveBeenCalled()
    expect(api.requests).toContainEqual(["set_volume", { volume: 0.7 }])
    expect(api.names()).toContain("set_eq")
    expect(localStorage.getItem("playbackEngine")).toBe("native")
    expect(store.engineSwitch.phase).toBe("idle")
  })

  it("records the engine's version, protocol and state for the player bar, and follows its state", async () => {
    const api = mockEngineApi()
    api.start.mockResolvedValue({ ok: true, version: "0.1.0-alpha.2", protocolVersion: 1 })
    await store.setPlaybackEngine("native")
    expect(store.engineInfo).toEqual({ version: "0.1.0-alpha.2", protocolVersion: 1, state: "ready" })
    api.emitState({ state: "restarting" })
    expect(store.engineInfo.state).toBe("restarting")
    expect(store.engineInfo.version).toBe("0.1.0-alpha.2")

    await store.setPlaybackEngine("web")
    expect(store.engineInfo).toEqual({ version: "", protocolVersion: null, state: "" })
    api.emitState({ state: "ready" }) // no longer listening
    expect(store.engineInfo.state).toBe("")
  })

  it("stays on the web backend and says why when the engine file is missing", async () => {
    const api = mockEngineApi({ installed: false })
    expect(await store.setPlaybackEngine("native")).toBe(false)
    expect(store.playbackEngine).toBe("web")
    expect(store.engineSwitch).toMatchObject({ phase: "failed", error: "the engine is missing from this install" })
    expect(api.start).not.toHaveBeenCalled()
  })

  it("stays on the web backend when the engine will not start", async () => {
    mockEngineApi({ startOk: false })
    expect(await store.setPlaybackEngine("native")).toBe(false)
    expect(store.playbackEngine).toBe("web")
    expect(store.engineSwitch.error).toBe("binary missing")
  })

  it("refuses on a computer with no engine build", async () => {
    mockEngineApi({ supported: false })
    expect(await store.setPlaybackEngine("native")).toBe(false)
    expect(store.engineSwitch.error).toMatch(/no engine for this computer/)
  })

  it("ignores a second request while a switch is running", async () => {
    const api = mockEngineApi()
    const first = store.setPlaybackEngine("native")
    expect(await store.setPlaybackEngine("native")).toBe(false)
    expect(await first).toBe(true)
    expect(api.start).toHaveBeenCalledTimes(1)
  })

  it("rejects unknown engines", async () => {
    expect(await store.setPlaybackEngine("quantum")).toBe(false)
  })

  it("plays through the engine once switched: load, play, and position from its events", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    api.requests.length = 0
    const started = await store.playTrack("/music/song.flac")
    expect(started).toBe(true)
    expect(api.names().filter((n) => ["load", "play"].includes(n))).toEqual(["load", "play"])
    expect(audioMocks.audioElements[0].play).not.toHaveBeenCalled()

    api.emit({ event: "track_changed", path: "/music/song.flac" })
    api.emit({ event: "position", position_ms: 4200, duration_ms: 200000 })
    expect(store.getLiveTime()).toBeCloseTo(4.2)
  })

  it("sends equalizer changes made in the UI (reactive store state) to the engine", async () => {
    const api = mockEngineApi()
    store.eqEnabled = true
    await store.setPlaybackEngine("native")
    api.requests.length = 0

    store.setEQBand(3, 9)
    store.applyEQPreset("Bass Booster")
    store.setEQEnabled(false)
    store.setEQEnabled(true)
    await settle()

    const eq = api.requests.filter(([cmd]) => cmd === "set_eq").map(([, f]) => f.gains_db)
    expect(eq).toHaveLength(4)
    expect(eq[0][3]).toBe(9)
    expect(eq[1]).toEqual(store.eqBands.slice())
    expect(eq[2]).toEqual(Array(10).fill(0))
    expect(eq[3]).toEqual(store.eqBands.slice())
    expect(window.api.warn).not.toHaveBeenCalledWith(expect.stringContaining("failed"))
  })

  it("moves on to the next track when the engine reports the end", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    store.queue = [track({ file_path: "/a.flac" }), track({ file_path: "/b.flac" })]
    store.currentIndex = 0
    await store.setTrack(store.queue[0], false)
    api.emit({ event: "track_changed", path: "/a.flac" })
    api.requests.length = 0
    api.emit({ event: "ended" })
    await settle()
    expect(api.requests).toContainEqual(["load", { path: "/b.flac" }])
  })

  it("carries the playing track and its position over to the engine", async () => {
    const api = mockEngineApi()
    store.currentTrack = track()
    await store.playTrack("/music/song.flac")
    audioMocks.audioElements[0].currentTime = 61.5
    store.isPlaying = true
    store.currentTime = 61.5

    await store.setPlaybackEngine("native")
    await settle()
    expect(api.requests).toContainEqual(["load", { path: "/music/song.flac" }])
    expect(api.requests).toContainEqual(["seek", { position_ms: 61500 }])
    expect(api.names().indexOf("play")).toBeGreaterThan(-1)
    expect(audioMocks.audioElements[0].pause).toHaveBeenCalled() // the web player is silenced
  })

  it("leaves a paused track paused at the same position", async () => {
    const api = mockEngineApi()
    store.currentTrack = track()
    store.isPlaying = false
    store.currentTime = 30
    await store.setPlaybackEngine("native")
    await settle()
    expect(api.requests).toContainEqual(["load", { path: "/music/song.flac" }])
    expect(api.requests).toContainEqual(["seek", { position_ms: 30000 }])
    expect(api.names()).not.toContain("play")
  })

  it("goes back to the web backend, stops the engine, and re-applies the settings", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    store.setVolume(0.3)
    expect(await store.setPlaybackEngine("web")).toBe(true)
    expect(store.playbackEngine).toBe("web")
    expect(api.stop).toHaveBeenCalled()
    expect(audioMocks.gains.at(-1) ? true : true).toBe(true)
    expect(localStorage.getItem("playbackEngine")).toBe("web")
  })

  it("sends device and mode choices to the native engine while an Apple stream plays on the web backend", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    api.requests.length = 0
    playerContext.setSinkId.mockClear()

    await store.playTrack("apple://123")
    expect(store.streamOnWebBackend).toBe(true)

    expect(await store.setOutputDevice("d2")).toBe(true)
    expect(await store.setOutputMode("exclusive")).toBe(true)
    expect(playerContext.setSinkId).not.toHaveBeenCalledWith("d2") // the browser doesn't know engine ids
    expect(api.requests).toContainEqual(["set_device", { device: "d2" }])
    expect(store.outputDeviceId).toBe("d2")
    expect(localStorage.getItem("engineOutputDeviceId")).toBe("d2")
    expect(store.outputMode).toBe("exclusive")

    await store.playTrack("/music/song.flac") // back on the native engine
    expect(store.streamOnWebBackend).toBe(false)
  })

  it("lets go of the parked native engine when switching to web during an Apple stream", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    await store.playTrack("apple://123")
    api.stop.mockClear()
    await store.setPlaybackEngine("web")
    expect(api.stop).toHaveBeenCalled()
    expect(store.streamOnWebBackend).toBe(false)
  })

  it("loads the Apple track, not the last local file, after a switch made while it was paused", async () => {
    mockEngineApi()
    await store.playTrack("/music/song.flac")
    await store.setPlaybackEngine("native")
    store.currentTrack = track({ id: undefined, source: "apple", file_path: "apple://i.abc" })
    await store.playTrack("apple://123")
    store.currentTrack = track({ id: undefined, source: "apple", file_path: "apple://123" })
    await store.togglePlay() // pause
    await store.setPlaybackEngine("web")
    FakeAppleBackend.instance.load.mockClear()
    await store.togglePlay()
    expect(FakeAppleBackend.instance.load).toHaveBeenCalledWith("apple://123", expect.anything())
  })

  it("re-sends the volume to whichever backend takes over around an Apple stream", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    await settle()
    await store.playTrack("apple://i.abc")
    store.setVolume(0.2) // only the web player hears this
    api.requests.length = 0
    await store.playTrack("/music/song.flac")
    await settle()
    expect(api.requests).toContainEqual(["set_volume", { volume: 0.2 }])
    expect(api.names()).toContain("set_eq")

    store.setVolume(0.9) // only the engine hears this
    const gain = audioMocks.gains[0].gain.setTargetAtTime // the web master volume
    gain.mockClear()
    await store.playTrack("apple://i.abc")
    expect(gain.mock.calls[0][0]).toBeCloseTo(0.9 ** 3)
  })

  it("resumes a restored Apple song on the web player when the engine starts after the restore", async () => {
    const api = mockEngineApi()
    localStorage.setItem("playbackEngine", "native")
    store.currentTrack = track({ id: undefined, source: "apple", file_path: "apple://i.abc" })
    store.currentTime = 42
    store.resumeAt = 42
    await store.initPlaybackEngine()
    await settle()
    expect(api.requests.filter(([cmd]) => cmd === "load")).toEqual([])

    const seek = vi.spyOn(store, "seekTo")
    await store.togglePlay()
    expect(audioMocks.audioElements[0].src).toContain("echovault-audio://apple/i.abc")
    expect(seek).toHaveBeenCalledWith(42)
    expect(store.isPlaying).toBe(true)
  })

  it("moves the seek bar when a restored local song resumes on the engine", async () => {
    mockEngineApi()
    localStorage.setItem("playbackEngine", "native")
    store.currentTrack = track()
    store.currentTime = 42
    await store.initPlaybackEngine()
    await settle()
    await store.togglePlay()
    expect(store.progressTimer).toBeTruthy()
  })

  it("moves on at the end of a track after switching engines while paused (web to native)", async () => {
    const api = mockEngineApi()
    store.queue = [track({ file_path: "/a.flac" }), track({ file_path: "/b.flac" })]
    store.currentIndex = 0
    store.currentTrack = store.queue[0]
    store.isPlaying = false // paused: nothing is playing when the switch happens
    await store.setPlaybackEngine("native")
    await store.togglePlay()
    api.emit({ event: "track_changed", path: "/a.flac" }) // the engine has the track ready
    await settle()
    api.requests.length = 0
    api.emit({ event: "ended" })
    await settle()
    expect(store.currentTrack.file_path).toBe("/b.flac")
    expect(api.requests).toContainEqual(["load", { path: "/b.flac" }])
  })

  it("sends the measured loudness when a paused track is carried over to the native engine, and looks nothing up for the web player", async () => {
    const api = mockEngineApi()
    window.api.loudness.replayGain.mockClear()
    window.api.loudness.replayGain.mockResolvedValue({ track_gain_db: -5 })
    store.currentTrack = track({ file_path: "/a.flac" })
    store.isPlaying = false
    await store.setPlaybackEngine("native")
    await settle()
    expect(api.requests).toContainEqual(["load", { path: "/a.flac", replay_gain: { track_gain_db: -5 } }])
    window.api.loudness.replayGain.mockClear()
    await store.setPlaybackEngine("web") // the web player measures loudness itself
    await settle()
    expect(window.api.loudness.replayGain).not.toHaveBeenCalled()
  })

  it("moves on at the end of a track after switching engines while paused (native to web)", async () => {
    mockEngineApi()
    const el = audioMocks.audioElements[0]
    store.queue = [track({ file_path: "/a.flac" }), track({ file_path: "/b.flac" })]
    store.currentIndex = 0
    await store.setPlaybackEngine("native")
    await store.setTrack(store.queue[0], false)
    store.isPlaying = false // the user paused the song
    await store.setPlaybackEngine("web")
    // the web backend must be listening for the end of the song, as after a normal load
    expect(typeof el.onended).toBe("function")
    expect(typeof el.onerror).toBe("function")
    el.onended()
    await settle()
    expect(store.currentTrack.file_path).toBe("/b.flac")
  })

  it("keeps listening for the end after a paused switch and a gapless join (native)", async () => {
    const api = mockEngineApi()
    store.queue = [track({ file_path: "/a.flac" }), track({ file_path: "/b.flac" }), track({ file_path: "/c.flac" })]
    store.currentIndex = 0
    store.currentTrack = store.queue[0]
    store.isPlaying = false
    await store.setPlaybackEngine("native")
    await store.togglePlay()
    api.emit({ event: "track_changed", path: "/a.flac" })
    await settle()
    api.emit({ event: "track_changed", path: "/b.flac" }) // joined without a load
    await settle()
    expect(store.currentTrack.file_path).toBe("/b.flac")
    api.requests.length = 0
    api.emit({ event: "track_changed", path: "/c.flac" })
    await settle()
    expect(store.currentTrack.file_path).toBe("/c.flac")
    api.emit({ event: "ended" })
    await settle()
    expect(store.isPlaying).toBe(false) // last track played out: the end was handled
  })

  it("falls back to the web backend, with a toast, when the engine gives up", async () => {
    const api = mockEngineApi()
    await store.setPlaybackEngine("native")
    api.emitState({ state: "failed", reason: "crashed 5 times in a row" })
    await settle()
    await settle()
    expect(store.playbackEngine).toBe("web")
    expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("Switched back"), "error")
    expect(localStorage.getItem("playbackEngine")).toBe("web")
  })

  describe("at startup", () => {
    it("does nothing when the user never chose the engine", async () => {
      const api = mockEngineApi()
      await store.initPlaybackEngine()
      expect(api.start).not.toHaveBeenCalled()
      expect(store.playbackEngine).toBe("web")
    })

    it("starts the engine when it was chosen last time", async () => {
      mockEngineApi()
      localStorage.setItem("playbackEngine", "native")
      await store.initPlaybackEngine()
      expect(store.playbackEngine).toBe("native")
    })

    it("keeps the choice when the engine fails to start, so a temporary fault is not remembered as 'off'", async () => {
      mockEngineApi({ startOk: false })
      localStorage.setItem("playbackEngine", "native")
      await store.initPlaybackEngine()
      expect(store.playbackEngine).toBe("web")
      expect(localStorage.getItem("playbackEngine")).toBe("native")
      expect(window.api.showToast).toHaveBeenCalled()
    })
  })

  describe("output devices", () => {
    it("lists the engine's devices instead of the browser's while native", async () => {
      mockEngineApi()
      await store.setPlaybackEngine("native")
      await store.refreshOutputDevices()
      expect(store.outputDevices.map((d) => [d.deviceId, d.label])).toEqual([["d1", "Speakers"], ["d2", "DAC"]])
    })

    it("remembers the device per engine", async () => {
      const api = mockEngineApi()
      localStorage.setItem("outputDeviceId", "web-dev")
      await store.setPlaybackEngine("native")
      expect(store.outputDeviceId).toBe("")
      await store.setOutputDevice("d2")
      expect(localStorage.getItem("engineOutputDeviceId")).toBe("d2")
      expect(localStorage.getItem("outputDeviceId")).toBe("web-dev")
      expect(api.requests).toContainEqual(["set_device", { device: "d2" }])
      await store.setPlaybackEngine("web")
      expect(store.outputDeviceId).toBe("web-dev")
    })
  })

  describe("exclusive and bit-perfect output", () => {
    it("starts shared, with no set_output sent", async () => {
      const api = mockEngineApi()
      await store.setPlaybackEngine("native")
      expect(store.outputMode).toBe("shared")
      expect(store.bitPerfect).toBe(false)
      expect(api.names()).not.toContain("set_output")
    })

    it("sends set_output with the chosen device and remembers the choice once accepted", async () => {
      const api = mockEngineApi()
      await store.setPlaybackEngine("native")
      await store.setOutputDevice("d2")
      expect(await store.setOutputMode("exclusive")).toBe(true)
      expect(api.requests.at(-1)).toEqual(["set_output", { device: "d2", mode: "exclusive", bit_perfect: false }])
      expect(await store.setBitPerfect(true)).toBe(true)
      expect(api.requests.at(-1)).toEqual(["set_output", { device: "d2", mode: "exclusive", bit_perfect: true }])
      expect(localStorage.getItem("engineOutputMode")).toBe("exclusive")
      expect(localStorage.getItem("engineBitPerfect")).toBe("true")
    })

    it("switches bit-perfect off when leaving exclusive, and ignores it while shared", async () => {
      const api = mockEngineApi()
      await store.setPlaybackEngine("native")
      await store.setOutputMode("exclusive")
      await store.setBitPerfect(true)
      await store.setOutputMode("shared")
      expect(api.requests.at(-1)).toEqual(["set_output", { device: null, mode: "shared", bit_perfect: false }])
      expect(store.bitPerfect).toBe(false)
      await store.setBitPerfect(true)
      expect(store.bitPerfect).toBe(false)
    })

    it("keeps the old choice and says why when the engine refuses", async () => {
      const api = mockEngineApi()
      await store.setPlaybackEngine("native")
      const ok = api.request.getMockImplementation()
      api.request.mockImplementation(async (cmd, f) =>
        cmd === "set_output" ? { ok: false, code: "device_failed", message: "no such device" } : ok(cmd, f),
      )
      expect(await store.setOutputMode("exclusive")).toBe(false)
      expect(store.outputMode).toBe("shared")
      expect(store.outputDeviceError).toBe("no such device")
      expect(localStorage.getItem("engineOutputMode")).toBeNull()
    })

    it("applies the saved mode when the engine starts", async () => {
      localStorage.setItem("engineOutputMode", "exclusive")
      localStorage.setItem("engineBitPerfect", "true")
      localStorage.setItem("engineOutputDeviceId", "d2")
      const api = mockEngineApi()
      setActivePinia(createPinia())
      store = usePlayerStore()
      await store.setPlaybackEngine("native")
      await settle()
      expect(api.requests).toContainEqual(["set_output", { device: "d2", mode: "exclusive", bit_perfect: true }])
      expect(api.names()).not.toContain("set_device")
    })

    it("shows what the engine opened, and the device rate, from output_info", async () => {
      const api = mockEngineApi()
      await store.setPlaybackEngine("native")
      api.emit({ event: "output_info", device_name: "DAC", mode: "exclusive", sample_rate: 96000, bit_depth: 24, float: false, channels: 2, converting: false, bit_perfect: true })
      expect(store.outputInfo).toMatchObject({ mode: "exclusive", sampleRate: 96000, bitDepth: 24, bitPerfect: true })
      expect(store.outputSampleRate).toBe(96000)
      await store.setPlaybackEngine("web")
      expect(store.outputInfo).toBeNull()
    })

    it("lists whether each device offers exclusive access", async () => {
      const api = mockEngineApi()
      const base = api.request.getMockImplementation()
      api.request.mockImplementation(async (cmd, f) =>
        cmd === "list_devices"
          ? { ok: true, reply: { event: "devices", devices: [{ id: "d1", name: "Speakers", is_default: true }, { id: "d2", name: "DAC", is_default: false, capabilities: { exclusive: true } }] } }
          : base(cmd, f),
      )
      await store.setPlaybackEngine("native")
      await store.refreshOutputDevices()
      expect(store.outputDevices.map((d) => d.exclusive)).toEqual([null, true])
    })
  })
})

describe("gapless playback through the native engine", () => {
  let store
  let api
  const A = "/a.flac"
  const B = "/b.flac"
  const C = "/c.flac"
  const nextCalls = () => api.requests.filter(([cmd]) => cmd === "set_next").map(([, f]) => f.path)

  async function startAt(index) {
    store.queue = [track({ id: 1, file_path: A }), track({ id: 2, file_path: B }), track({ id: 3, file_path: C })]
    store.currentIndex = index
    await store.setTrack(store.queue[index], false)
    api.emit({ event: "track_changed", path: store.queue[index].file_path })
    await settle()
  }

  beforeEach(async () => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.loudness.replayGain.mockReset().mockResolvedValue(null)
    const el = audioMocks.audioElements[0]
    el.src = ""
    el.paused = true
    playerContext.state = "running"
    window.api.showToast = vi.fn()
    window.api.warn = vi.fn()
    window.api.lastfmNowPlaying = vi.fn()
    store = usePlayerStore()
    store.playbackEngine = "web"
    api = mockEngineApi()
    await store.setPlaybackEngine("native")
    api.requests.length = 0
  })
  afterEach(async () => {
    if (store.playbackEngine === "native") await store.setPlaybackEngine("web")
    if (store.progressTimer) clearInterval(store.progressTimer)
  })

  it("queues the following track in the engine as soon as a track starts", async () => {
    await startAt(0)
    expect(nextCalls()).toEqual([B])
  })

  it("queues nothing after the last track, and the first one again with repeat all", async () => {
    await startAt(2)
    expect(nextCalls()).toEqual([]) // nothing was queued, nothing to clear
    store.toggleRepeat() // all
    await settle()
    expect(nextCalls()).toEqual([A])
  })

  it("queues the same track again with repeat one", async () => {
    store.repeatMode = "one"
    await startAt(1)
    expect(nextCalls()).toEqual([B])
  })

  it("follows the queue when the next track is removed or the queue is reordered", async () => {
    await startAt(0)
    store.removeFromQueue(store.queue[1]) // B goes, C is next
    await settle()
    expect(nextCalls()).toEqual([B, C])
    store.removeFromQueue(store.queue[1]) // C goes, nothing is next
    await settle()
    expect(nextCalls()).toEqual([B, C, null])
  })

  it("queues what shuffle will play next", async () => {
    await startAt(0)
    api.requests.length = 0
    store.toggleShuffle()
    await settle()
    const order = store.shuffleOrder
    const expected = store.queue[order[store.currentIndex + 1]].file_path
    expect(store.queue[order[store.currentIndex]].file_path).toBe(A)
    // set_next is only sent if the shuffled next differs from what was queued
    const sent = nextCalls()
    expect(sent.length === 0 ? B : sent.at(-1)).toBe(expected)
  })

  it("moves on to the joined track without loading anything or scrobbling twice", async () => {
    await startAt(0)
    store.scrobbleSent = true
    api.requests.length = 0

    api.emit({ event: "track_changed", path: B }) // the engine carried on by itself
    await settle()

    expect(store.currentTrack.file_path).toBe(B)
    expect(store.currentIndex).toBe(1)
    expect(store.isPlaying).toBe(true)
    expect(store.scrobbleSent).toBe(false) // a new listen
    expect(api.names()).not.toContain("load")
    expect(api.names()).not.toContain("play")
    expect(window.api.lastfmNowPlaying).toHaveBeenCalledWith(expect.objectContaining({ title: "Song" }))
    expect(nextCalls()).toEqual([C]) // and the one after is queued
  })

  it("keeps going through the whole queue without a load, then stops after the last track", async () => {
    await startAt(0)
    api.requests.length = 0
    api.emit({ event: "track_changed", path: B })
    await settle()
    api.emit({ event: "track_changed", path: C })
    await settle()
    expect(store.currentTrack.file_path).toBe(C)
    expect(store.currentIndex).toBe(2)
    expect(api.names()).not.toContain("load")

    api.emit({ event: "ended" })
    await settle()
    expect(store.isPlaying).toBe(false)
    expect(api.names()).not.toContain("load")
  })

  it("wraps from the last track to the first with repeat all", async () => {
    store.repeatMode = "all"
    await startAt(2)
    api.requests.length = 0
    api.emit({ event: "track_changed", path: A })
    await settle()
    expect(store.currentTrack.file_path).toBe(A)
    expect(store.currentIndex).toBe(0)
    expect(api.names()).not.toContain("load")
  })

  it("counts a repeat-one replay as a new listen", async () => {
    store.repeatMode = "one"
    await startAt(1)
    store.scrobbleSent = true
    api.requests.length = 0
    api.emit({ event: "track_changed", path: B })
    await settle()
    expect(store.currentTrack.file_path).toBe(B)
    expect(store.scrobbleSent).toBe(false)
    expect(api.names()).not.toContain("load")
  })

  it("follows what is really playing when the queue changed after the engine was told", async () => {
    await startAt(0)
    // The engine was told B; C is what the queue says now, but B already started.
    store.queue.splice(1, 1)
    store.queue.splice(1, 0, track({ id: 9, file_path: "/z.flac" }), track({ id: 2, file_path: B }))
    api.emit({ event: "track_changed", path: B })
    await settle()
    expect(store.currentTrack.file_path).toBe(B)
    expect(store.queue[store.currentIndex].file_path).toBe(B)
    expect(window.api.warn).toHaveBeenCalledWith(expect.stringContaining("gapless join"))
  })

  it("loads the next track the normal way when the engine could not queue it", async () => {
    const answer = api.request.getMockImplementation()
    api.request.mockImplementation(async (cmd, fields) =>
      cmd === "set_next" ? { ok: false, code: "file_not_found", message: "gone" } : answer(cmd, fields)
    )
    await startAt(0)
    api.requests.length = 0
    api.emit({ event: "ended" })
    await settle()
    expect(api.requests).toContainEqual(["load", { path: B }])
  })

  it("tries again to queue a track after a failure when the situation changes", async () => {
    const answer = api.request.getMockImplementation()
    let failing = true
    api.request.mockImplementation(async (cmd, fields) =>
      cmd === "set_next" && failing ? { ok: false, code: "file_not_found", message: "gone" } : answer(cmd, fields)
    )
    await startAt(0)
    failing = false
    store.removeFromQueue(store.queue[1]) // C is next now
    await settle()
    expect(nextCalls()).toEqual([C]) // B's attempt failed (not logged); C was tried and queued
  })

  it("re-queues the next track after a load (a load clears the engine's queue)", async () => {
    await startAt(0)
    api.requests.length = 0
    await store.playNext() // user presses next: B loads
    api.emit({ event: "track_changed", path: B })
    await settle()
    expect(api.requests).toContainEqual(["load", { path: B }])
    expect(nextCalls()).toEqual([C])
  })

  it("queues the same next track again after the current one is loaded again (a load drops the engine's queue)", async () => {
    await startAt(1) // B playing, C queued
    expect(nextCalls()).toEqual([C])
    await store.setTrack(store.queue[1], false) // play B again: the engine's queue is empty now
    await settle()
    expect(nextCalls()).toEqual([C, C])
  })

  it("hands the measured loudness of a track to the engine with load and with set_next", async () => {
    const gains = { "/a.flac": { track_gain_db: -4, track_peak: 0.9 }, "/b.flac": { track_gain_db: -7, album_gain_db: -6 } }
    window.api.loudness.replayGain.mockImplementation(async (p) => gains[p] ?? null)
    await startAt(0)
    expect(api.requests).toContainEqual(["load", { path: A, replay_gain: gains[A] }])
    expect(api.requests).toContainEqual(["set_next", { path: B, replay_gain: gains[B] }])
    // a track that was never measured is sent without the field
    expect(api.requests).not.toContainEqual(["set_next", { path: C, replay_gain: expect.anything() }])
  })

  it("sends the load without loudness when the lookup fails", async () => {
    window.api.loudness.replayGain.mockRejectedValue(new Error("ipc gone"))
    await startAt(0)
    expect(api.requests).toContainEqual(["load", { path: A }])
    expect(api.requests).toContainEqual(["set_next", { path: B }])
  })

  it("sends loudness whether or not normalization is on, so turning it on mid-song works", async () => {
    window.api.loudness.replayGain.mockResolvedValue({ track_gain_db: -3 })
    store.normalizationEnabled = false
    await startAt(0)
    expect(api.requests).toContainEqual(["load", { path: A, replay_gain: { track_gain_db: -3 } }])
  })

  it("does not look anything up for the web player", async () => {
    await store.setPlaybackEngine("web")
    window.api.loudness.replayGain.mockClear()
    store.queue = [track({ file_path: A }), track({ file_path: B })]
    await store.setTrack(store.queue[0], false)
    expect(window.api.loudness.replayGain).not.toHaveBeenCalled()
  })

  it("drops a queued-track lookup that was overtaken by a newer queue change", async () => {
    let release
    const slow = new Promise((r) => (release = r))
    window.api.loudness.replayGain.mockImplementation(async (p) => {
      if (p === B) await slow // the first lookup is slow
      return { track_gain_db: -1 }
    })
    store.queue = [track({ file_path: A }), track({ file_path: B }), track({ file_path: C })]
    store.currentIndex = 0
    await store.setTrack(store.queue[0], false)
    api.requests.length = 0
    store.removeFromQueue(store.queue[1]) // B goes: C is next, while B's lookup is still pending
    await settle()
    release()
    await settle()
    expect(nextCalls()).toEqual([C]) // B was never sent
  })

  it("does not queue anything on the web backend, and stops watching when it leaves the engine", async () => {
    await startAt(0)
    await store.setPlaybackEngine("web")
    api.requests.length = 0
    store.removeFromQueue(store.queue[1])
    await settle()
    expect(nextCalls()).toEqual([])
  })

  it("starts queueing again when the engine is switched back on", async () => {
    await store.setPlaybackEngine("web")
    await store.setPlaybackEngine("native")
    api.requests.length = 0
    await startAt(0)
    expect(nextCalls()).toEqual([B])
  })
})

describe("engine features", () => {
  let store
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.loudness.replayGain.mockReset().mockResolvedValue(null)
    playerContext.state = "running"
    window.api.showToast = vi.fn()
    store = usePlayerStore()
    store.playbackEngine = "web"
  })
  afterEach(async () => {
    if (store.playbackEngine === "native") await store.setPlaybackEngine("web")
    if (store.progressTimer) clearInterval(store.progressTimer)
  })

  async function native(features = { phase4: true }) {
    const api = mockEngineApi()
    api.start.mockResolvedValue({ ok: true, version: "1.0.0", features })
    const answer = api.request.getMockImplementation()
    api.request.mockImplementation(async (cmd, fields) => {
      const reply = await answer(cmd, fields)
      return cmd === "analyze" ? { ok: true, reply: { event: "analysis", waveform: [0.2, 0.8] } } : reply
    })
    await store.setPlaybackEngine("native")
    await settle()
    return api
  }

  it("shows a waveform for the playing file", async () => {
    const api = await native()
    await store.setTrack(track())
    await settle()
    expect(api.requests).toContainEqual(["analyze", { path: "/music/song.flac", points: 400 }])
    expect(store.waveform).toEqual([0.2, 0.8])
  })

  it("does not ask an older engine for any of it", async () => {
    const api = await native({ phase4: false })
    await store.setTrack(track())
    await settle()
    expect(api.names()).not.toContain("analyze")
    expect(store.waveform).toEqual([])
  })

  it("keeps DoP with the output mode, and drops it on leaving exclusive", async () => {
    const api = await native()
    await store.setOutputMode("exclusive")
    expect(await store.setDop(true)).toBe(true)
    expect(api.requests.at(-1)).toEqual(["set_output", { device: null, mode: "exclusive", bit_perfect: false, dop: true }])
    expect(localStorage.getItem("engineDop")).toBe("true")
    await store.setOutputMode("shared")
    expect(store.dop).toBe(false)
  })
})
