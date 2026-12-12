import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { isMiniPlayerActive } from "../utils/miniPlayerState.js"
import MiniPlayer from "./MiniPlayer.vue"

async function mountMini() {
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1))
  vi.stubGlobal("cancelAnimationFrame", vi.fn())
  isMiniPlayerActive.value = true
  const wrapper = mountWithPlugins(MiniPlayer)
  await flushPromises()
  return wrapper
}

describe("MiniPlayer.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("renders nothing when mini mode is off", () => {
    isMiniPlayerActive.value = false
    const wrapper = mountWithPlugins(MiniPlayer)
    expect(wrapper.find(".mini-player-overlay").exists()).toBe(false)
  })

  it("shows the track title and artist (no format badge in the mini player)", async () => {
    const player = usePlayerStore()
    player.currentTrack = { id: 1, title: "Hymn", artist: "Coldplay", album: "Ghost Stories", file_path: "/a.flac" }
    const wrapper = await mountMini()
    expect(wrapper.find(".track-title").text()).toBe("Hymn")
    expect(wrapper.find(".track-subtitle").text()).toContain("Coldplay")
    expect(wrapper.find(".format-badge").exists()).toBe(false)
  })

  it("drives the progress fill from --p (transform) and clamps NaN to 0", async () => {
    const wrapper = await mountMini()
    const player = usePlayerStore()
    player.progress = 0.4
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".progress-bar").attributes("style")).toContain("--p: 0.4")
    expect(wrapper.find(".progress-fill").attributes("style") || "").not.toContain("width")
    player.progress = NaN
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".progress-bar").attributes("style")).toContain("--p: 0")
  })

  it("the queue and lyrics buttons swap the top region and toggle back to art", async () => {
    const wrapper = await mountMini()
    expect(wrapper.find(".queue-view").exists()).toBe(false)
    await wrapper.find("button.view-queue").trigger("click")
    expect(wrapper.find(".queue-view").exists()).toBe(true)
    await wrapper.find("button.view-queue").trigger("click")
    expect(wrapper.find(".queue-view").exists()).toBe(false)
    await wrapper.find("button.view-lyrics").trigger("click")
    expect(wrapper.find(".lyrics-view").exists()).toBe(true)
  })

  it("play/pause delegates to the player and the expand button leaves mini mode", async () => {
    const wrapper = await mountMini()
    const player = usePlayerStore()
    const spy = vi.spyOn(player, "togglePlay").mockImplementation(() => {})
    await wrapper.find(".play-btn").trigger("click")
    expect(spy).toHaveBeenCalled()
    await wrapper.find(".expand-btn").trigger("click")
    expect(isMiniPlayerActive.value).toBe(false)
  })

  it("shows only the essential controls (no volume, more, shuffle or repeat)", async () => {
    const wrapper = await mountMini()
    expect(wrapper.find(".volume-wrap").exists()).toBe(false)
    expect(wrapper.find(".more-wrap").exists()).toBe(false)
    expect(wrapper.findAll(".bottom-controls .control-btn")).toHaveLength(5)
  })

  it("the heart button toggles the like", async () => {
    const wrapper = await mountMini()
    const player = usePlayerStore()
    player.currentTrack = { id: 7, title: "x", artist: "y", file_path: "/a.flac", isLiked: false }
    await wrapper.find(".like-btn").trigger("click")
    await flushPromises()
    expect(window.api.toggleLike).toHaveBeenCalledWith(7, true)
  })
})
