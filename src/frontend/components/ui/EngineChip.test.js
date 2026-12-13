import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { usePlayerStore } from "../../store/player.js"
import EngineChip from "./EngineChip.vue"

const opts = { global: { stubs: { teleport: true } } }

describe("EngineChip", () => {
  let player
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    player = usePlayerStore()
    player.playbackEngine = "web"
    player.engineSwitch = { phase: "idle", pct: null, error: "" }
    player.engineInfo = { version: "", protocolVersion: null, state: "" }
  })

  const open = async (w) => {
    await w.find(".engine-chip").trigger("click")
    return w
  }

  it("names the active engine on the chip", async () => {
    const w = mountWithPlugins(EngineChip, opts)
    expect(w.find(".engine-chip").text()).toBe("Web")
    expect(w.find(".engine-chip").classes()).not.toContain("native")
    player.playbackEngine = "native"
    await w.vm.$nextTick()
    expect(w.find(".engine-chip").text()).toBe("Native")
    expect(w.find(".engine-chip").classes()).toContain("native")
  })

  it("lists both engines, marks the active one, and says Standard is the default", async () => {
    const w = await open(mountWithPlugins(EngineChip, opts))
    const [web, native] = w.findAll(".engine-option")
    expect(web.text()).toContain("Standard")
    expect(web.text()).toContain("default")
    expect(native.text()).toContain("Native engine")
    expect(web.attributes("aria-checked")).toBe("true")
    expect(native.attributes("aria-checked")).toBe("false")
    expect(w.text()).toMatch(/Default\s*Standard/)
  })

  it("shows the browser audio as the version while on the web path", async () => {
    const w = await open(mountWithPlugins(EngineChip, opts))
    expect(w.text()).toContain("Chromium audio")
    expect(w.text()).not.toContain("Protocol")
  })

  it("shows the engine's version, protocol and state while native", async () => {
    player.playbackEngine = "native"
    player.engineInfo = { version: "0.1.0-alpha.2", protocolVersion: 1, state: "ready" }
    const w = await open(mountWithPlugins(EngineChip, opts))
    expect(w.text()).toContain("echovault-engine 0.1.0-alpha.2")
    expect(w.text()).toContain("v1")
    expect(w.text()).toContain("Running")
  })

  it("follows the engine's state, for example while it restarts", async () => {
    player.playbackEngine = "native"
    player.engineInfo = { version: "0.1.0-alpha.2", protocolVersion: 1, state: "ready" }
    const w = await open(mountWithPlugins(EngineChip, opts))
    player.engineInfo = { ...player.engineInfo, state: "restarting" }
    await w.vm.$nextTick()
    expect(w.text()).toContain("Restarting")
  })

  it("does not break on a state it has no name for", async () => {
    player.playbackEngine = "native"
    player.engineInfo = { version: "1", protocolVersion: 1, state: "warming-up" }
    const w = await open(mountWithPlugins(EngineChip, opts))
    expect(w.text()).toContain("warming-up")
  })

  it("switches engine when the other option is clicked, and not for the active one", async () => {
    const spy = vi.spyOn(player, "setPlaybackEngine").mockResolvedValue(true)
    const w = await open(mountWithPlugins(EngineChip, opts))
    const [web, native] = w.findAll(".engine-option")
    await web.trigger("click")
    expect(spy).not.toHaveBeenCalled()
    await native.trigger("click")
    expect(spy).toHaveBeenCalledWith("native")
  })

  it("shows progress and disables the options while the engine downloads or starts", async () => {
    const w = await open(mountWithPlugins(EngineChip, opts))
    player.engineSwitch = { phase: "installing", pct: 30, error: "" }
    await w.vm.$nextTick()
    expect(w.find(".engine-status").text()).toBe("Downloading the engine… 30%")
    expect(w.findAll(".engine-option").every((o) => o.attributes("disabled") !== undefined)).toBe(true)
    expect(w.find(".engine-chip").classes()).toContain("busy")
  })

  it("shows why the engine failed", async () => {
    const w = await open(mountWithPlugins(EngineChip, opts))
    player.engineSwitch = { phase: "failed", pct: null, error: "download failed: HTTP 404" }
    await w.vm.$nextTick()
    expect(w.find(".engine-status").text()).toContain("HTTP 404")
    expect(w.find(".engine-status").classes()).toContain("error")
  })

  it("keeps a long error message inside the fixed-width panel, so it cannot stretch the popover", async () => {
    const w = await open(mountWithPlugins(EngineChip, opts))
    player.engineSwitch = { phase: "failed", pct: null, error: "download failed: HTTP 404 for https://example.test/" + "x".repeat(300) }
    await w.vm.$nextTick()
    expect(w.find(".engine-panel .engine-status").exists()).toBe(true)
  })

  it("names the output device", async () => {
    player.outputDevices = [{ deviceId: "d1", label: "Topping DAC" }]
    player.outputDeviceId = "d1"
    const w = await open(mountWithPlugins(EngineChip, opts))
    expect(w.text()).toContain("Topping DAC")
  })
})
