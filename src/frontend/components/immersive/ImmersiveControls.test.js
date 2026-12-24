import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { usePlayerStore } from "../../store/player.js"
import ImmersiveControls from "./ImmersiveControls.vue"

describe("ImmersiveControls.vue", () => {
  let player
  beforeEach(() => {
    setActivePinia(createPinia())
    player = usePlayerStore()
    player.queue = [{ file_path: "/a" }, { file_path: "/b" }, { file_path: "/c" }]
    player.currentIndex = 1
  })
  const mount = (props) => mountWithPlugins(ImmersiveControls, { props })
  const button = (w, name) => w.find(`[data-action="${name}"]`)

  it("drives the player", async () => {
    const spies = ["togglePlay", "playPrevious", "playNext", "toggleShuffle", "toggleRepeat"].map((name) =>
      vi.spyOn(player, name).mockImplementation(() => {})
    )
    const w = mount()
    for (const name of ["play", "previous", "next", "shuffle", "repeat"]) {
      expect(button(w, name).attributes("aria-label")).toBeTruthy()
      await button(w, name).trigger("click")
    }
    spies.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1))
  })

  it("disables previous and next at the ends of the queue", async () => {
    player.currentIndex = 0
    const w = mount()
    expect(button(w, "previous").attributes("disabled")).toBeDefined()
    expect(button(w, "next").attributes("disabled")).toBeUndefined()
    player.currentIndex = 2
    await w.vm.$nextTick()
    expect(button(w, "next").attributes("disabled")).toBeDefined()
  })

  it("has a clamped, keyboard-seekable progress slider", async () => {
    const seek = vi.spyOn(player, "seekTo").mockImplementation(() => {})
    const w = mount()
    const bar = w.find(".immersive-mode-progress")
    expect(bar.attributes("role")).toBe("slider")
    player.progress = 0.25
    await w.vm.$nextTick()
    expect(bar.attributes("style")).toContain("--p: 0.25")
    player.progress = NaN
    await w.vm.$nextTick()
    expect(bar.attributes("style")).toContain("--p: 0")
    player.duration = 100
    player.currentTime = 10
    await bar.trigger("keydown", { key: "ArrowRight" })
    expect(seek).toHaveBeenCalledWith(15)
  })

  it("toggles the queue and reports whether it is open", async () => {
    const w = mount({ queueOpen: true })
    expect(button(w, "queue").attributes("aria-pressed")).toBe("true")
    await button(w, "queue").trigger("click")
    expect(w.emitted("toggle-queue")).toHaveLength(1)
  })

  it("compact keeps transport and queue, drops the rest, and fills the left cell from the slot", () => {
    const w = mountWithPlugins(ImmersiveControls, { props: { compact: true }, slots: { default: '<i class="slotted" />' } })
    for (const name of ["previous", "play", "next", "queue"]) expect(button(w, name).exists()).toBe(true)
    for (const name of ["shuffle", "repeat", "mute"]) expect(button(w, name).exists()).toBe(false)
    expect(w.find("input[type=range]").exists()).toBe(false)
    expect(w.find(".lead .slotted").exists()).toBe(true)
  })
})
