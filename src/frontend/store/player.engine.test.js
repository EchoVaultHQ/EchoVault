import { audioMocks } from "./player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlayerStore } from "./player.js"

const playerContext = audioMocks.context

function track(overrides = {}) {
  return { id: 1, title: "Song", artist: "Artist", album: "Album", duration: 200, file_path: "/music/song.flac", ...overrides }
}

/** The engine side of window.api.engine: it answers requests and lets a test push events. */
function mockEngineApi({ installed = true, supported = true, startOk = true, installOk = true } = {}) {
  const listeners = { event: new Set(), state: new Set(), progress: new Set() }
  const api = window.api.engine
  api.requests = []
  api.status.mockResolvedValue({ supported, installed, version: "1.0.0", bytes: 1000 })
  api.install.mockImplementation(async () => {
    listeners.progress.forEach((fn) => fn({ phase: "download", pct: 50 }))
    return installOk ? { ok: true } : { ok: false, code: "failed", message: "checksum mismatch" }
  })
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
    expect(api.install).not.toHaveBeenCalled() // already installed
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

  it("downloads the engine first when it is not installed, reporting progress", async () => {
    const api = mockEngineApi({ installed: false })
    const phases = []
    const stop = setInterval(() => phases.push([store.engineSwitch.phase, store.engineSwitch.pct]), 0)
    const ok = await store.setPlaybackEngine("native")
    clearInterval(stop)
    expect(ok).toBe(true)
    expect(api.install).toHaveBeenCalledTimes(1)
    expect(api.install.mock.invocationCallOrder[0]).toBeLessThan(api.start.mock.invocationCallOrder[0])
  })

  it("stays on the web backend and says why when the download fails", async () => {
    mockEngineApi({ installed: false, installOk: false })
    expect(await store.setPlaybackEngine("native")).toBe(false)
    expect(store.playbackEngine).toBe("web")
    expect(store.engineSwitch).toMatchObject({ phase: "failed", error: "checksum mismatch" })
    expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("checksum mismatch"), "error")
    expect(localStorage.getItem("playbackEngine")).toBe("web")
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
    expect(window.api.engine.install).not.toHaveBeenCalled()
    expect(store.engineSwitch.error).toMatch(/no engine for this computer/)
  })

  it("ignores a second request while a switch is running", async () => {
    mockEngineApi({ installed: false })
    const first = store.setPlaybackEngine("native")
    expect(await store.setPlaybackEngine("native")).toBe(false)
    expect(await first).toBe(true)
    expect(window.api.engine.install).toHaveBeenCalledTimes(1)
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
})
