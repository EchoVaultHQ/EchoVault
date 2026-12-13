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

  const options = (wrapper) => wrapper.findAll(".device-option")

  it("offers the standard player and the native engine, with the current one marked", () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    const [web, native] = options(wrapper)
    expect(web.text()).toContain("Standard")
    expect(native.text()).toContain("Native engine")
    expect(native.text()).toContain("Experimental")
    expect(web.classes()).toContain("active")
    expect(native.classes()).not.toContain("active")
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
    expect(wrapper.find(".engine-status").text()).toBe("Downloading the engine… 42%")
    expect(options(wrapper).every((o) => o.attributes("disabled") !== undefined)).toBe(true)

    player.engineSwitch = { phase: "starting", pct: null, error: "" }
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".engine-status").text()).toBe("Starting the engine…")
  })

  it("shows why the engine could not start", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    player.engineSwitch = { phase: "failed", pct: null, error: "binary missing" }
    await wrapper.vm.$nextTick()
    const status = wrapper.find(".engine-status")
    expect(status.text()).toContain("binary missing")
    expect(status.classes()).toContain("error")
    expect(options(wrapper).every((o) => o.attributes("disabled") === undefined)).toBe(true)
  })

  it("explains that normalization follows the tags, only while native", async () => {
    const wrapper = mountWithPlugins(SettingsAudio)
    expect(wrapper.text()).not.toContain("ReplayGain tags in your files")
    player.playbackEngine = "native"
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("ReplayGain tags in your files")
    expect(options(wrapper)[1].classes()).toContain("active")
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
    expect(wrapper.text()).toContain("Measured 2 of 8 — Some Song")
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
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false)
    await buttons(wrapper)[1].trigger("click")
    expect(confirm).toHaveBeenCalled()
    expect(spy).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    await buttons(wrapper)[1].trigger("click")
    expect(spy).toHaveBeenCalledTimes(1)
    confirm.mockRestore()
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
