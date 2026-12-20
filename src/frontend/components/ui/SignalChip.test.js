import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { usePlayerStore } from "../../store/player.js"
import SignalChip from "./SignalChip.vue"

const opts = { global: { stubs: { teleport: true } } }

describe("SignalChip", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it("renders nothing without a current track", () => {
    const w = mountWithPlugins(SignalChip, opts)
    expect(w.html()).toBe("<!--v-if-->")
  })

  it("shows the codec and opens the path popover on click", async () => {
    const player = usePlayerStore()
    player.currentTrack = { file_path: "/a.flac", bitDepth: 24, sampleRate: 96000 }
    player.outputDevices = [{ deviceId: "d1", label: "Topping DAC" }]
    player.outputDeviceId = "d1"
    const w = mountWithPlugins(SignalChip, opts)
    const btn = w.find(".signal-chip")
    expect(btn.text()).toContain("FLAC")
    await btn.trigger("click")
    expect(w.text()).toContain("FLAC 24-bit / 96 kHz")
    expect(w.text()).toContain("Topping DAC")
  })

  it("includes the EQ stage only when the equalizer is enabled", async () => {
    const player = usePlayerStore()
    player.currentTrack = { file_path: "/a.flac" }
    player.eqEnabled = true
    const w = mountWithPlugins(SignalChip, opts)
    await w.find(".signal-chip").trigger("click")
    expect(w.text()).toContain("Equalizer")
    player.eqEnabled = false
    await w.vm.$nextTick()
    expect(w.text()).not.toContain("Equalizer")
  })

  it("falls back to the system default for '' or an unknown device id", async () => {
    const player = usePlayerStore()
    player.currentTrack = { file_path: "/a.flac" }
    player.outputDeviceId = ""
    let w = mountWithPlugins(SignalChip, opts)
    await w.find(".signal-chip").trigger("click")
    expect(w.text()).toContain("System default")
    player.outputDeviceId = "gone"
    player.outputDevices = [{ deviceId: "d1", label: "X" }]
    w = mountWithPlugins(SignalChip, opts)
    await w.find(".signal-chip").trigger("click")
    expect(w.text()).toContain("System default")
  })

  it("inline mode toggles the open model and raises no popover of its own", async () => {
    const player = usePlayerStore()
    player.currentTrack = { file_path: "/a.flac" }
    const w = mountWithPlugins(SignalChip, { ...opts, props: { inline: true } })
    await w.find(".signal-chip").trigger("click")
    expect(w.emitted("update:open")?.[0]).toEqual([true])
    expect(w.text()).not.toContain("Source")
  })

  it("shows Apple Music ALAC details and FairPlay -> Chromium engine", async () => {
    const player = usePlayerStore()
    player.playbackEngine = "native"
    player.currentTrack = {
      source: "apple",
      file_path: "apple://1170699706",
      streamCodec: "alac",
      bitDepth: 24,
      sampleRate: 96000,
    }
    const w = mountWithPlugins(SignalChip, opts)
    const btn = w.find(".signal-chip")
    expect(btn.text()).toContain("ALAC 24/96")
    await btn.trigger("click")
    expect(w.text()).toContain("ALAC 24-bit / 96 kHz")
    expect(w.text()).toContain("Apple FairPlay → Chromium audio")
  })
})
