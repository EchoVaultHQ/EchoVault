import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { usePlayerStore } from "../../store/player.js"
import SettingsAudio from "./SettingsAudio.vue"

describe("SettingsAudio.vue playback engine", () => {
  let player
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    player = usePlayerStore()
    player.playbackEngine = "web"
    player.engineSwitch = { phase: "idle", pct: null, error: "" }
  })

  const options = (wrapper) => wrapper.findAll('[aria-label="Playback engine"] [role="radio"]')

  it("offers the standard player and the native engine, with the current one marked", () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const [web, native] = options(wrapper)
    expect(web.text()).toContain("Standard")
    expect(native.text()).toContain("Native engine")
    expect(native.text()).toContain("Experimental")
    expect(web.attributes("aria-checked")).toBe("true")
    expect(native.attributes("aria-checked")).toBe("false")
  })

  it("asks the store to switch when an option is clicked", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const spy = vi.spyOn(player, "setPlaybackEngine").mockResolvedValue(true)
    await options(wrapper)[1].trigger("click")
    expect(spy).toHaveBeenCalledWith("native")
    await options(wrapper)[0].trigger("click")
    expect(spy).toHaveBeenCalledWith("web")
  })

  it("shows the download progress and disables the options while switching", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    player.engineSwitch = { phase: "installing", pct: 42, error: "" }
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".note[role='status']").text()).toBe("Downloading the engine… 42%")
    expect(options(wrapper).every((o) => o.attributes("disabled") !== undefined)).toBe(true)

    player.engineSwitch = { phase: "starting", pct: null, error: "" }
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".note[role='status']").text()).toBe("Starting the engine…")
  })

  it("disables switching to native engine and explains Chromium-only mode during Apple Music playback", async () => {
    player.currentTrack = { source: "apple", file_path: "apple://12345", streamCodec: "alac", bitDepth: 24, sampleRate: 96000 }
    const wrapper = mountWithPlugins(SettingsAudio)
    const [web, native] = options(wrapper)
    expect(web.attributes("disabled")).toBeUndefined()
    expect(native.attributes("disabled")).toBeDefined()
    expect(wrapper.text()).toContain("Apple Music currently uses Chromium audio only")
    expect(wrapper.text()).toContain("Apple FairPlay → Chromium audio")
  })

  it("shows why the engine could not start", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    player.engineSwitch = { phase: "failed", pct: null, error: "binary missing" }
    await wrapper.vm.$nextTick()
    const status = wrapper.find(".note[role='status']")
    expect(status.text()).toContain("binary missing")
    expect(status.classes()).toContain("error")
    expect(options(wrapper).every((o) => o.attributes("disabled") === undefined)).toBe(true)
  })

  it("says how normalization works for the engine in use", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("measures each track as it starts")
    expect(wrapper.text()).not.toContain("applies ReplayGain tags")
    player.playbackEngine = "native"
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("applies ReplayGain tags")
    expect(options(wrapper)[1].attributes("aria-checked")).toBe("true")
  })

  it("says outright that the standard engine is not a bit-perfect path", () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("not a bit-perfect path")
  })

  it("calls the native path unaltered only when nothing changes the signal, and names what does", async () => {
    player.playbackEngine = "native"
    player.eqEnabled = false
    player.normalizationEnabled = false
    player.volume = 1
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("Unaltered: no equalizer, gain or volume change")
    player.volume = 0.8
    player.normalizationEnabled = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("Altered by loudness normalization, volume at 80%")
    expect(wrapper.text()).not.toContain("Unaltered:")
  })
})

describe("SettingsAudio.vue loudness scan", () => {
  let loudness
  beforeEach(async () => {
    localStorage.clear()
    setActivePinia(createPinia())
    const { useLoudnessStore } = await import("../../store/loudness.js")
    loudness = useLoudnessStore()
    window.api.loudness.status.mockReset().mockResolvedValue(null)
    window.api.loudness.onProgress.mockReset().mockReturnValue(() => {})
    loudness.library = { total: 10, scanned: 4, measured: 3 }
    loudness.scan = { phase: "idle", total: 0, done: 0, title: "", error: null }
    loudness.engineSupported = true
    loudness.engineInstalled = true
    loudness.message = ""
    loudness.installing = false
  })

  const card = (wrapper) => wrapper.findAll(".setting-card, .card").find((c) => c.text().includes("Loudness scan"))
  const buttons = (wrapper) => wrapper.findAll(".loudness-actions button")

  it("says how much of the library is measured and offers to scan the rest", () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("4 of 10 songs measured")
    expect(buttons(wrapper)[0].text()).toBe("Scan the rest")
  })

  it("offers a full scan when nothing is measured yet, and says so when everything is", async () => {
    loudness.library = { total: 10, scanned: 0, measured: 0 }
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(buttons(wrapper)[0].text()).toBe("Scan library")
    expect(buttons(wrapper)[1].attributes("disabled")).toBeDefined() // nothing to clear
    loudness.library = { total: 10, scanned: 10, measured: 10 }
    loudness.scan = { phase: "done", total: 0, done: 0, title: "", error: null }
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("All 10 songs measured")
  })

  it("starts the scan from the button", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const spy = vi.spyOn(loudness, "start").mockResolvedValue(true)
    await buttons(wrapper)[0].trigger("click")
    expect(spy).toHaveBeenCalled()
  })

  it("shows the progress with the song being measured, and Stop instead of Scan", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    loudness.scan = { phase: "scanning", total: 8, done: 2, title: "Some Song", error: null }
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("Measured 2 of 8: Some Song")
    expect(wrapper.find('[role="progressbar"]').attributes("aria-valuenow")).toBe("25")
    expect(buttons(wrapper)[0].text()).toBe("Stop")
    const spy = vi.spyOn(loudness, "cancel").mockResolvedValue()
    await buttons(wrapper)[0].trigger("click")
    expect(spy).toHaveBeenCalled()
    // while stopping the button can no longer be pressed again
    loudness.scan = { ...loudness.scan, phase: "stopping" }
    await wrapper.vm.$nextTick()
    expect(buttons(wrapper)[0].attributes("disabled")).toBeDefined()
    expect(buttons(wrapper)[0].text()).toContain("Stopping")
  })

  it("shows the engine download while it installs", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    loudness.installing = true
    loudness.installPct = 60
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("Downloading the native engine… 60%")
    expect(wrapper.find('[role="progressbar"]').attributes("aria-valuenow")).toBe("60")
  })

  it("shows why a scan could not start or stopped", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    loudness.message = "HTTP 404"
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't measure loudness: HTTP 404")
    loudness.message = ""
    loudness.scan = { phase: "error", total: 5, done: 2, title: "", error: { code: "not_running", message: "engine exited" } }
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("engine exited")
  })

  it("asks before clearing the results", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const spy = vi.spyOn(loudness, "reset").mockResolvedValue(true)
    await buttons(wrapper)[1].trigger("click")
    expect(wrapper.text()).toContain("Clear every loudness measurement?")
    expect(spy).not.toHaveBeenCalled()
    // "Keep" backs out without clearing
    await wrapper.findAll(".actions button").find((b) => b.text() === "Keep").trigger("click")
    expect(spy).not.toHaveBeenCalled()
    await buttons(wrapper)[1].trigger("click")
    await wrapper.findAll(".actions button").find((b) => b.text() === "Clear").trigger("click")
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("is not shown on a computer the engine has no build for", async () => {
    loudness.engineSupported = false
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).not.toContain("Loudness scan")
  })

  it("loads the status and listens for progress when it opens, and stops listening when it closes", () => {
    const off = vi.fn()
    window.api.loudness.onProgress.mockReturnValue(off)
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(window.api.loudness.status).toHaveBeenCalled()
    expect(window.api.loudness.onProgress).toHaveBeenCalled()
    wrapper.unmount()
    expect(off).toHaveBeenCalled()
  })
})

describe("SettingsAudio.vue output device", () => {
  let player
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    player = usePlayerStore()
    player.playbackEngine = "web"
    vi.spyOn(player, "refreshOutputDevices").mockResolvedValue()
    player.outputDevices = [
      { deviceId: "a", label: "Speakers", kind: "audiooutput" },
      { deviceId: "b", label: "USB DAC", kind: "audiooutput", isDefault: true },
    ]
    player.outputDevicesStatus = "ready"
    player.outputDeviceId = ""
  })

  const devices = (wrapper) => wrapper.findAll('[aria-label="Output device"] [role="radio"]')

  it("lists the system default and each device, marking the selected one", () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const rows = devices(wrapper)
    expect(rows.map((r) => r.text())).toEqual(["System default", "Speakers", "USB DAC Default"])
    expect(rows[0].attributes("aria-checked")).toBe("true")
  })

  it("switches the device and only then shows it as selected", async () => {
    const spy = vi.spyOn(player, "setOutputDevice").mockResolvedValue(true)
    const wrapper = mountWithPlugins(SettingsAudio)
    await devices(wrapper)[1].trigger("click")
    expect(spy).toHaveBeenCalledWith("a")
  })

  it("shows why a switch failed instead of silently keeping the old device", async () => {
    player.outputDeviceError = "device busy"
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't switch to that device: device busy")
  })

  it("keeps a saved device that is no longer connected visible as unavailable", () => {
    player.outputDeviceId = "gone"
    const wrapper = mountWithPlugins(SettingsAudio)
    const rows = devices(wrapper)
    expect(rows.at(-1).text()).toContain("not connected")
    expect(wrapper.text()).toContain("saved device isn't connected")
  })

  it("explains the permission prompt and what a refusal means", async () => {
    player.outputDevices = [{ deviceId: "a", label: "", kind: "audiooutput" }]
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("EchoVault never records audio")
    player.deviceLabelsDenied = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("Permission was denied")
  })

  it("offers a retry when the devices cannot be listed", async () => {
    player.outputDevices = []
    player.outputDevicesStatus = "error"
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't list the output devices")
    await wrapper.find('[role="alert"] button').trigger("click")
    expect(player.refreshOutputDevices).toHaveBeenCalled()
  })

  it("shows a loading line while the first listing is in flight", () => {
    player.outputDevices = []
    player.outputDevicesStatus = "loading"
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("Looking for output devices")
  })
})

describe("SettingsAudio.vue equalizer", () => {
  let player
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    player = usePlayerStore()
  })

  it("warns about clipping only when a band is boosted, and resets to flat", async () => {
    player.eqEnabled = true
    player.eqBands = [0, 0, 6, 0, 0, 0, 0, 0, 0, 0]
    player.eqPreset = "Custom"
    const spy = vi.spyOn(player, "applyEQPreset").mockImplementation(() => {})
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).toContain("can clip loud tracks")
    await wrapper.findAll("button").find((b) => b.text().includes("Reset to flat")).trigger("click")
    expect(spy).toHaveBeenCalledWith("Flat")
    player.eqBands = player.eqBands.map(() => -3)
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain("can clip loud tracks")
  })

  it("labels each slider with its frequency and its dB value", () => {
    player.eqEnabled = true
    const wrapper = mountWithPlugins(SettingsAudio)
    const first = wrapper.find(".eq-slider")
    expect(first.attributes("aria-label")).toMatch(/Hz$/)
    expect(first.attributes("aria-valuetext")).toMatch(/dB$/)
  })

  it("labels the switches by their visible text", () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    for (const sw of wrapper.findAll('[role="switch"]')) {
      expect(sw.attributes("aria-labelledby")).toBeTruthy()
    }
  })
})

describe("SettingsAudio.vue DSD and spectrum", () => {
  let player
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    player = usePlayerStore()
    player.playbackEngine = "native"
    player.engineSwitch = { phase: "idle", pct: null, error: "" }
    player.engineFeatures = { phase4: true }
    player.outputMode = "exclusive"
  })

  it("offers DoP in exclusive mode on an engine that has it", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const spy = vi.spyOn(player, "setDop").mockResolvedValue(true)
    await wrapper.find('[aria-labelledby="dop-label"]').trigger("click")
    expect(spy).toHaveBeenCalledWith(true)
    player.engineFeatures = { phase4: false }
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[aria-labelledby="dop-label"]').exists()).toBe(false)
    expect(wrapper.find('[aria-labelledby="spectrum-label"]').exists()).toBe(false)
  })

  it("switches the spectrum and says when DoP is in use", async () => {
    player.outputInfo = { sampleRate: 176400, bitDepth: 24, mode: "exclusive", dop: true, bitPerfect: true }
    const wrapper = mountWithPlugins(SettingsAudio)
    const spy = vi.spyOn(player, "setShowSpectrum").mockImplementation(() => {})
    await wrapper.find('[aria-labelledby="spectrum-label"]').trigger("click")
    expect(spy).toHaveBeenCalledWith(true)
    expect(wrapper.find(".output-line").text()).toContain("DoP")
  })
})
