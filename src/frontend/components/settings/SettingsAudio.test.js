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
