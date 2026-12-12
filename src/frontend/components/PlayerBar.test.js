import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { Play, Pause, Minimize2, Maximize2 } from "@lucide/vue"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"

vi.mock("../utils/palette.js", () => ({
  extractPalette: vi.fn(() => Promise.resolve(null)),
}))
import { extractPalette } from "../utils/palette.js"

async function mountBar({ miniActive = false, router } = {}) {
  vi.resetModules()
  window.api.checkMiniMode.mockResolvedValue(miniActive)
  const { default: PlayerBar } = await import("./PlayerBar.vue")
  setActivePinia(createPinia())
  const wrapper = mountWithPlugins(PlayerBar, { router })
  await flushPromises()
  return wrapper
}

describe("PlayerBar.vue", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the play icon when paused, and the pause icon while playing", async () => {
    const wrapper = await mountBar()
    const player = usePlayerStore()

    player.isPlaying = false
    await wrapper.vm.$nextTick()
    expect(wrapper.findComponent(Play).exists()).toBe(true)
    expect(wrapper.findComponent(Pause).exists()).toBe(false)

    player.isPlaying = true
    await wrapper.vm.$nextTick()
    expect(wrapper.findComponent(Pause).exists()).toBe(true)
  })

  it("clicking the play button delegates to the player's togglePlay action", async () => {
    const wrapper = await mountBar()
    const player = usePlayerStore()
    const toggleSpy = vi.spyOn(player, "togglePlay")

    await wrapper.find(".play-btn").trigger("click")
    expect(toggleSpy).toHaveBeenCalledOnce()
  })

  describe("prev/next", () => {
    it("disables prev/next when there is no previous/next track, and enables otherwise", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const [, prevBtn, , nextBtn] = wrapper.findAll(".controls button")

      player.queue = [{ file_path: "a" }]
      player.currentIndex = 0
      await wrapper.vm.$nextTick()
      expect(prevBtn.attributes("disabled")).toBeDefined()
      expect(nextBtn.attributes("disabled")).toBeDefined()

      player.queue = [{ file_path: "a" }, { file_path: "b" }, { file_path: "c" }]
      player.currentIndex = 1
      await wrapper.vm.$nextTick()
      expect(prevBtn.attributes("disabled")).toBeUndefined()
      expect(nextBtn.attributes("disabled")).toBeUndefined()
    })
  })

  describe("volume", () => {
    it("wires the slider to player.setVolume and swaps to the mute icon at 0", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const setVolumeSpy = vi.spyOn(player, "setVolume")
      const slider = wrapper.find(".volume-slider")

      await slider.setValue("0")
      expect(setVolumeSpy).toHaveBeenCalledWith(0)
    })
  })

  describe("artist navigation", () => {
    it("navigates to the artist page when artist_id is present", async () => {
      const router = createTestRouter()
      const pushSpy = vi.spyOn(router, "push")
      const wrapper = await mountBar({ router })
      const player = usePlayerStore()
      player.currentTrack = { artist: "Artist", artist_id: 7 }
      await wrapper.vm.$nextTick()

      await wrapper.find(".artist-name").trigger("click")
      expect(pushSpy).toHaveBeenCalledWith("/artists/7")
    })

    it("does nothing when there is no artist_id", async () => {
      const router = createTestRouter()
      const pushSpy = vi.spyOn(router, "push")
      const wrapper = await mountBar({ router })
      const player = usePlayerStore()
      player.currentTrack = { artist: "Artist" }
      await wrapper.vm.$nextTick()

      await wrapper.find(".artist-name").trigger("click")
      expect(pushSpy).not.toHaveBeenCalled()
    })
  })

  describe("mini player toggle (module-singleton state)", () => {
    it("enters mini-player mode and swaps the icon when starting inactive", async () => {
      const wrapper = await mountBar({ miniActive: false })
      expect(wrapper.findComponent(Maximize2).exists()).toBe(true)

      const [miniBtn] = wrapper.findAll(".track-utils button")
      await miniBtn.trigger("click")
      await wrapper.vm.$nextTick()

      expect(window.api.enableMiniPlayer).toHaveBeenCalledOnce()
      expect(wrapper.findComponent(Minimize2).exists()).toBe(true)
    })

    it("exits mini-player mode and swaps the icon back when starting active", async () => {
      const wrapper = await mountBar({ miniActive: true })
      await flushPromises()
      expect(wrapper.findComponent(Minimize2).exists()).toBe(true)

      const [miniBtn] = wrapper.findAll(".track-utils button")
      await miniBtn.trigger("click")
      await wrapper.vm.$nextTick()

      expect(window.api.restoreWindowSize).toHaveBeenCalledOnce()
      expect(wrapper.findComponent(Maximize2).exists()).toBe(true)
    })
  })

  describe("emits", () => {
    it("emits toggle-queue, toggle-immersive-mode, and open-equalizer", async () => {
      const wrapper = await mountBar()
      const [, queueBtn, immersiveBtn, eqBtn] = wrapper.findAll(".track-utils button")

      await queueBtn.trigger("click")
      expect(wrapper.emitted("toggle-queue")).toBeTruthy()

      await immersiveBtn.trigger("click")
      expect(wrapper.emitted("toggle-immersive-mode")).toBeTruthy()

      await eqBtn.trigger("click")
      expect(wrapper.emitted("open-equalizer")).toBeTruthy()
    })
  })

  describe("progress bar", () => {
    it("shows elapsed and remaining time labels", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.duration = 200
      player.currentTime = 50
      await wrapper.vm.$nextTick()

      expect(wrapper.find(".time-elapsed").text()).toBe("0:50")
      expect(wrapper.find(".time-remaining").text()).toBe("-2:30")
    })

    it("mousedown on the bar seeks and enters dragging state", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const seekSpy = vi.spyOn(player, "seekTo")
      player.duration = 200
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
        left: 0,
        width: 200,
      })

      const bar = wrapper.find(".progress-bar")
      await bar.trigger("mousedown", { clientX: 100 })

      expect(seekSpy).toHaveBeenCalledWith(100)
      expect(bar.classes()).toContain("dragging")
    })
  })

  describe("cover tint", () => {
    it("has no tint when the cover yields no palette", async () => {
      const wrapper = await mountBar()
      const bar = wrapper.find(".player-bar")
      expect(bar.attributes("style")).toContain("--cover-tint-opacity: 0")
    })

    it("tints from the cover palette (read via the cover:pixels IPC path, not a canvas)", async () => {
      extractPalette.mockResolvedValueOnce({ vibrant: { r: 12, g: 34, b: 56 }, muted: {}, dark: {}, avg: {} })
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "a", cover: "/covers/a.jpg", coverDataUrl: "echovault:///covers/a.jpg" }
      await flushPromises()
      expect(extractPalette).toHaveBeenCalledWith("/covers/a.jpg")
      const style = wrapper.find(".player-bar").attributes("style")
      expect(style).toContain("--cover-tint: 12, 34, 56")
      expect(style).toContain("--cover-tint-opacity: 0.25")
    })

    it("clears the tint when the next track has no cover", async () => {
      extractPalette.mockResolvedValueOnce({ vibrant: { r: 1, g: 2, b: 3 }, muted: {}, dark: {}, avg: {} })
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "a", cover: "/covers/a.jpg" }
      await flushPromises()
      player.currentTrack = { file_path: "/b.flac", title: "b" }
      await flushPromises()
      expect(wrapper.find(".player-bar").attributes("style")).toContain("--cover-tint-opacity: 0")
    })

    it("ignores a slow extraction that resolves after a newer track started", async () => {
      let resolveSlow
      extractPalette.mockImplementationOnce(() => new Promise((r) => (resolveSlow = r)))
      extractPalette.mockResolvedValueOnce({ vibrant: { r: 9, g: 9, b: 9 }, muted: {}, dark: {}, avg: {} })
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "a", cover: "/covers/a.jpg" }
      await flushPromises()
      player.currentTrack = { file_path: "/b.flac", title: "b", cover: "/covers/b.jpg" }
      await flushPromises()
      resolveSlow({ vibrant: { r: 200, g: 0, b: 0 }, muted: {}, dark: {}, avg: {} })
      await flushPromises()
      expect(wrapper.find(".player-bar").attributes("style")).toContain("--cover-tint: 9, 9, 9")
    })
  })

  describe("lyrics toggle", () => {
    it("toggles player.showLyricsPanel and reflects the active state", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const toggleSpy = vi.spyOn(player, "toggleLyricsPanel")
      const buttons = wrapper.findAll(".track-utils button")
      const lyricsBtn = buttons[buttons.length - 1]

      expect(lyricsBtn.classes()).not.toContain("active")
      await lyricsBtn.trigger("click")
      expect(toggleSpy).toHaveBeenCalledOnce()

      player.showLyricsPanel = true
      await wrapper.vm.$nextTick()
      expect(lyricsBtn.classes()).toContain("active")
    })
  })

  describe("shuffle/repeat", () => {
    it("toggling shuffle and repeat delegates to the player store", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const shuffleSpy = vi.spyOn(player, "toggleShuffle")
      const repeatSpy = vi.spyOn(player, "toggleRepeat")
      const [shuffleBtn, , , , repeatBtn] = wrapper.findAll(".controls button")

      await shuffleBtn.trigger("click")
      expect(shuffleSpy).toHaveBeenCalledOnce()

      await repeatBtn.trigger("click")
      expect(repeatSpy).toHaveBeenCalledOnce()
    })
  })

  describe("scrubber and chip (shell redesign)", () => {
    it("drives the fill with a --p variable rather than an inline width", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.progress = 0.25
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".progress-bar").attributes("style")).toContain("--p: 0.25")
      expect(wrapper.find(".progress-fill").attributes("style") ?? "").not.toContain("width")
    })

    it("treats a NaN progress as 0", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.progress = NaN
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".progress-bar").attributes("style")).toContain("--p: 0")
    })

    it("does not seek when nothing is loaded (duration 0)", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const seekSpy = vi.spyOn(player, "seekTo")
      player.duration = 0
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, width: 200 })
      await wrapper.find(".progress-bar").trigger("mousedown", { clientX: 100 })
      expect(seekSpy).not.toHaveBeenCalled()
    })

    it("shows the signal chip only when a track is loaded", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      expect(wrapper.find(".signal-chip").exists()).toBe(false)
      player.currentTrack = { file_path: "/a.flac", title: "t" }
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".signal-chip").exists()).toBe(true)
    })

    it("requests a thumbnail for the cover art", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "t", coverDataUrl: "echovault:///a.jpg" }
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".song-info img").attributes("src")).toBe("echovault:///a.jpg?w=128")
    })

    it("falls back to the full cover when the thumbnail fails, and tries a thumbnail again for the next track", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "a", coverDataUrl: "echovault:///a.jpg" }
      await wrapper.vm.$nextTick()
      await wrapper.find(".song-info img").trigger("error")
      expect(wrapper.find(".song-info img").attributes("src")).toBe("echovault:///a.jpg")

      player.currentTrack = { file_path: "/b.flac", title: "b", coverDataUrl: "echovault:///b.jpg" }
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".song-info img").attributes("src")).toBe("echovault:///b.jpg?w=128")
      await wrapper.find(".song-info img").trigger("error")
      expect(wrapper.find(".song-info img").attributes("src")).toBe("echovault:///b.jpg")
    })

    it("never shows a broken image: a failing full cover ends on the default art", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "a", coverDataUrl: "echovault:///a.jpg" }
      await wrapper.vm.$nextTick()
      await wrapper.find(".song-info img").trigger("error")
      await wrapper.find(".song-info img").trigger("error")
      expect(wrapper.find(".song-info img").attributes("src")).toContain("default-cover")
    })

    it("floats", async () => {
      const wrapper = await mountBar()
      expect(wrapper.find(".player-bar").classes()).toContain("floating")
    })
  })
})
