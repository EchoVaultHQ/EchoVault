import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../../test-helpers.js"
import Select from "../ui/Select.vue"
import { usePlayerStore } from "../../store/player.js"
import SettingsPlayback from "./SettingsPlayback.vue"

async function mountView(view) {
  const router = createTestRouter()
  router.push(`/settings?view=${view}`)
  await router.isReady()
  return mountWithPlugins(SettingsPlayback, { router })
}

describe("SettingsPlayback.vue playback engine", () => {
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
    const wrapper = mountWithPlugins(SettingsPlayback)
    const [web, native] = options(wrapper)
    expect(web.text()).toContain("Standard")
    expect(native.text()).toContain("Native engine")
    expect(native.text()).toContain("Experimental")
    expect(web.attributes("aria-checked")).toBe("true")
    expect(native.attributes("aria-checked")).toBe("false")
  })

  it("asks the store to switch when an option is clicked", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    const spy = vi.spyOn(player, "setPlaybackEngine").mockResolvedValue(true)
    await options(wrapper)[1].trigger("click")
    expect(spy).toHaveBeenCalledWith("native")
    await options(wrapper)[0].trigger("click")
    expect(spy).toHaveBeenCalledWith("web")
  })

  it("disables switching to native engine and explains Chromium-only mode during Apple Music playback", async () => {
    player.currentTrack = { source: "apple", file_path: "apple://12345" }
    player.appleEncrypted = true
    const wrapper = mountWithPlugins(SettingsPlayback)
    const [web, native] = options(wrapper)
    expect(web.attributes("disabled")).toBeUndefined()
    expect(native.attributes("disabled")).toBeDefined()
    expect(wrapper.text()).toContain("Apple Music currently uses Chromium audio only")
    expect((await mountView("signal-path")).text()).toContain("Widevine → Chromium audio")
    expect((await mountView("equalizer")).text()).toContain("not applied to Apple Music")
  })

  it("says a server song plays through Chromium, even with the native engine chosen", async () => {
    player.playbackEngine = "native"
    player.currentTrack = { file_path: "server://1/x", title: "S", container: "flac" }
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(options(wrapper)[1].attributes("disabled")).toBeDefined()
    expect(wrapper.text()).toContain("Server songs play through Chromium audio")
    expect((await mountView("signal-path")).text()).not.toContain("echovault-engine")
  })

  it("shows Standard while Apple Music plays, without forgetting a native choice", async () => {
    player.playbackEngine = "native"
    player.currentTrack = { source: "apple", file_path: "apple://12345" }
    const wrapper = mountWithPlugins(SettingsPlayback)
    const spy = vi.spyOn(player, "setPlaybackEngine").mockResolvedValue(true)
    const [web, native] = options(wrapper)
    expect(web.attributes("aria-checked")).toBe("true")
    expect(native.attributes("aria-checked")).toBe("false")
    await web.trigger("click")
    expect(spy).not.toHaveBeenCalled()
    // the native engine's own rows go with it
    expect(wrapper.find('[aria-label="Output mode"]').exists()).toBe(false)

    player.currentTrack = { file_path: "/music/a.flac" }
    await wrapper.vm.$nextTick()
    expect(options(wrapper)[1].attributes("aria-checked")).toBe("true")
  })

  it("shows why the engine could not start", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    player.engineSwitch = { phase: "failed", pct: null, error: "binary missing" }
    await wrapper.vm.$nextTick()
    const status = wrapper.findAll(".note[role='status']").find((n) => n.text().includes("binary missing"))
    expect(status.text()).toContain("binary missing")
    expect(status.classes()).toContain("error")
    expect(options(wrapper).every((o) => o.attributes("disabled") === undefined)).toBe(true)
  })

  it("says how normalization works for the engine in use", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.text()).toContain("measures each track as it starts")
    expect(wrapper.text()).not.toContain("applies ReplayGain tags")
    player.playbackEngine = "native"
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("applies ReplayGain tags")
    expect(options(wrapper)[1].attributes("aria-checked")).toBe("true")
  })

  it("says outright that the standard engine is not a bit-perfect path", async () => {
    const wrapper = await mountView("signal-path")
    expect(wrapper.text()).toContain("not a bit-perfect path")
  })

  it("calls the native path unaltered only when nothing changes the signal, and names what does", async () => {
    player.playbackEngine = "native"
    player.eqEnabled = false
    player.normalizationEnabled = false
    player.volume = 1
    const wrapper = await mountView("signal-path")
    expect(wrapper.text()).toContain("Unaltered: no equalizer, gain or volume change")
    player.volume = 0.8
    player.normalizationEnabled = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("Altered by loudness normalization, volume at 80%")
    expect(wrapper.text()).not.toContain("Unaltered:")
  })
})

describe("SettingsPlayback.vue loudness scan", () => {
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
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.text()).toContain("4 of 10 songs measured")
    expect(buttons(wrapper)[0].text()).toBe("Scan the rest")
  })

  it("offers a full scan when nothing is measured yet, and says so when everything is", async () => {
    loudness.library = { total: 10, scanned: 0, measured: 0 }
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(buttons(wrapper)[0].text()).toBe("Scan library")
    expect(buttons(wrapper)[1].attributes("disabled")).toBeDefined() // nothing to clear
    loudness.library = { total: 10, scanned: 10, measured: 10 }
    loudness.scan = { phase: "done", total: 0, done: 0, title: "", error: null }
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("All 10 songs measured")
  })

  it("starts the scan from the button", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    const spy = vi.spyOn(loudness, "start").mockResolvedValue(true)
    await buttons(wrapper)[0].trigger("click")
    expect(spy).toHaveBeenCalled()
  })

  it("shows the progress with the song being measured, and Stop instead of Scan", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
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

  it("shows why a scan could not start or stopped", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    loudness.message = "HTTP 404"
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't measure loudness: HTTP 404")
    loudness.message = ""
    loudness.scan = { phase: "error", total: 5, done: 2, title: "", error: { code: "not_running", message: "engine exited" } }
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("engine exited")
  })

  it("asks before clearing the results", async () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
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
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.text()).not.toContain("Loudness scan")
  })

  it("loads the status and listens for progress when it opens, and stops listening when it closes", () => {
    const off = vi.fn()
    window.api.loudness.onProgress.mockReturnValue(off)
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(window.api.loudness.status).toHaveBeenCalled()
    expect(window.api.loudness.onProgress).toHaveBeenCalled()
    wrapper.unmount()
    expect(off).toHaveBeenCalled()
  })
})

describe("SettingsPlayback.vue output device", () => {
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

  const select = (wrapper) => wrapper.findComponent(Select)

  it("lists the system default and each device, showing the selected one", () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(select(wrapper).props("options").map((o) => o.label)).toEqual(["System default", "Speakers", "USB DAC (Default)"])
    expect(select(wrapper).find('[aria-label="Output device"]').text()).toBe("System default")
  })

  it("switches to the chosen device", async () => {
    const spy = vi.spyOn(player, "setOutputDevice").mockResolvedValue(true)
    const wrapper = mountWithPlugins(SettingsPlayback)
    select(wrapper).vm.$emit("update:modelValue", "a")
    expect(spy).toHaveBeenCalledWith("a")
  })

  it("shows why a switch failed instead of silently keeping the old device", async () => {
    player.outputDeviceError = "device busy"
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't switch to that device: device busy")
  })

  it("keeps a saved device that is no longer connected visible as unavailable", () => {
    player.outputDeviceId = "gone"
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(select(wrapper).props("options").at(-1).label).toContain("not connected")
    expect(wrapper.text()).toContain("saved device isn't connected")
  })

  it("explains the permission prompt and what a refusal means", async () => {
    player.outputDevices = [{ deviceId: "a", label: "", kind: "audiooutput" }]
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.text()).toContain("EchoVault never records audio")
    player.deviceLabelsDenied = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("Permission was denied")
  })

  it("offers a retry when the devices cannot be listed", async () => {
    player.outputDevices = []
    player.outputDevicesStatus = "error"
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't list the output devices")
    await wrapper.find('[role="alert"] button').trigger("click")
    expect(player.refreshOutputDevices).toHaveBeenCalled()
  })

  it("shows a loading line while the first listing is in flight", () => {
    player.outputDevices = []
    player.outputDevicesStatus = "loading"
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.text()).toContain("Looking for output devices")
  })
})

describe("SettingsPlayback.vue equalizer", () => {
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
    const wrapper = await mountView("equalizer")
    expect(wrapper.text()).toContain("can clip loud tracks")
    await wrapper.findAll("button").find((b) => b.text().includes("Reset to flat")).trigger("click")
    expect(spy).toHaveBeenCalledWith("Flat")
    player.eqBands = player.eqBands.map(() => -3)
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain("can clip loud tracks")
  })

  it("labels each slider with its frequency and its dB value", async () => {
    player.eqEnabled = true
    const wrapper = await mountView("equalizer")
    const first = wrapper.find(".eq-slider")
    expect(first.attributes("aria-label")).toMatch(/Hz$/)
    expect(first.attributes("aria-valuetext")).toMatch(/dB$/)
  })

  it("opens the equalizer from its row, which says when it is off", async () => {
    player.eqEnabled = false
    const router = createTestRouter()
    router.push("/settings")
    await router.isReady()
    const wrapper = mountWithPlugins(SettingsPlayback, { router })
    const row = wrapper.find('[data-view="equalizer"]')
    expect(row.text()).toContain("Off")
    await row.trigger("click")
    await flushPromises()
    expect(wrapper.find("#setting-equalizer").exists()).toBe(true)
  })

  it("labels the switches by their visible text", () => {
    const wrapper = mountWithPlugins(SettingsPlayback)
    for (const sw of wrapper.findAll('[role="switch"]')) {
      expect(sw.attributes("aria-labelledby")).toBeTruthy()
    }
  })
})

describe("SettingsPlayback.vue DSD", () => {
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
    const wrapper = mountWithPlugins(SettingsPlayback)
    const spy = vi.spyOn(player, "setDop").mockResolvedValue(true)
    await wrapper.find('[aria-labelledby="dop-label"]').trigger("click")
    expect(spy).toHaveBeenCalledWith(true)
    player.engineFeatures = { phase4: false }
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[aria-labelledby="dop-label"]').exists()).toBe(false)
  })

  it("says when DoP is in use", async () => {
    player.outputInfo = { sampleRate: 176400, bitDepth: 24, mode: "exclusive", dop: true, bitPerfect: true }
    const wrapper = mountWithPlugins(SettingsPlayback)
    expect(wrapper.find(".output-line").text()).toContain("DoP")
  })
})
