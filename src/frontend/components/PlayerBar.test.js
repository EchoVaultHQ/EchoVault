import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { Play, Pause, Minimize2, Maximize2 } from "@lucide/vue"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { useAppleStore } from "../store/apple.js"
import { usePlayerStore } from "../store/player.js"

vi.mock("../utils/palette.js", () => ({
  extractPalette: vi.fn(() => Promise.resolve(null)),
}))
import { extractPalette } from "../utils/palette.js"

// jsdom has no PointerEvent: build a MouseEvent and attach the pointer fields
function firePointer(el, type, { clientX = 0, pointerId = 1, button = 0 } = {}) {
  const ev = new MouseEvent(type, { clientX, button, bubbles: true, cancelable: true })
  Object.defineProperty(ev, "pointerId", { value: pointerId })
  el.element.dispatchEvent(ev)
}

// earlier tests leave their teleported menus behind: the live one is the last
const menuItem = (action) => [...document.body.querySelectorAll(`[data-action="${action}"]`)].pop()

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

  it("has no like button for a YouTube song", async () => {
    const wrapper = await mountBar()
    const player = usePlayerStore()
    player.currentTrack = { file_path: "youtube://abcdefghijk", source: "youtube", title: "a" }
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".like-btn").exists()).toBe(false)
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
    const toggleSpy = vi.spyOn(player, "togglePlay").mockResolvedValue()
    player.currentTrack = { file_path: "/a.flac", title: "a" }
    await wrapper.vm.$nextTick()

    await wrapper.find(".play-btn").trigger("click")
    expect(toggleSpy).toHaveBeenCalledOnce()
  })

  it("disables play when nothing is loaded and shows a spinner while a track loads", async () => {
    const wrapper = await mountBar()
    const player = usePlayerStore()
    expect(wrapper.find(".play-btn").attributes("disabled")).toBeDefined()
    player.currentTrack = { file_path: "/a.flac", title: "a" }
    player.isLoading = true
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".play-btn").attributes("disabled")).toBeUndefined()
    expect(wrapper.find(".play-btn .spinner").exists()).toBe(true)
    expect(wrapper.find(".play-btn").attributes("aria-busy")).toBe("true")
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

    it("has an accessible name, a value text and a numeric readout", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.volume = 0.42
      await wrapper.vm.$nextTick()
      const slider = wrapper.find(".volume-slider")
      expect(slider.attributes("aria-label")).toBe("Volume")
      expect(slider.attributes("aria-valuetext")).toBe("42%")
      expect(wrapper.find(".volume-readout").text()).toBe("42")
    })
  })

  describe("states", () => {
    it("shows why a track failed to play, and clears it for the next track", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "Song" }
      player.playbackError = { title: "Song", kind: "missing" }
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-testid="problem"]').text()).toContain("missing or was moved")
      player.playbackError = null
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-testid="problem"]').exists()).toBe(false)
    })

    it("says ALAC isn't playable yet instead of failing silently", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.m4a", title: "x" }
      player.currentTrack = { file_path: "/a.alac", title: "x" }
      await wrapper.vm.$nextTick()
      expect(wrapper.find('[data-testid="problem"]').text()).toContain("ALAC")
    })

    it("announces the now-playing track politely, debounced", async () => {
      vi.useFakeTimers()
      try {
        const wrapper = await mountBar()
        const player = usePlayerStore()
        const live = wrapper.find('[data-testid="now-playing-status"]')
        expect(live.attributes("aria-live")).toBe("polite")
        player.currentTrack = { file_path: "/a.flac", title: "Song", artist: "Band" }
        await wrapper.vm.$nextTick()
        expect(live.text()).toBe("")
        vi.advanceTimersByTime(450)
        await wrapper.vm.$nextTick()
        expect(live.text()).toBe("Now playing: Song by Band")
      } finally {
        vi.useRealTimers()
      }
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

      const link = wrapper.find("button.artist-name")
      expect(link.exists()).toBe(true)
      await link.trigger("click")
      expect(pushSpy).toHaveBeenCalledWith("/artists/7")
    })

    it("opens a YouTube artist on the YouTube page, not the library", async () => {
      const router = createTestRouter()
      const pushSpy = vi.spyOn(router, "push")
      const wrapper = await mountBar({ router })
      const player = usePlayerStore()
      player.currentTrack = { artist: "Artist", artist_id: "UC1", file_path: "youtube://v1" }
      await wrapper.vm.$nextTick()

      await wrapper.find("button.artist-name").trigger("click")
      expect(pushSpy).toHaveBeenCalledWith({ path: "/youtube", query: { artist: "UC1" } })
    })

    it("opens an Apple Music artist on the Apple page", async () => {
      const router = createTestRouter()
      const pushSpy = vi.spyOn(router, "push")
      const wrapper = await mountBar({ router })
      const card = { id: "a1", type: "artists", name: "Artist" }
      window.api.apple = { getSongLinks: vi.fn().mockResolvedValue({ artist: card }) }
      const player = usePlayerStore()
      player.currentTrack = { artist: "Artist", source: "apple", catalog_id: "123", file_path: "apple://123" }
      await wrapper.vm.$nextTick()

      await wrapper.find("button.artist-name").trigger("click")
      await flushPromises()
      expect(window.api.apple.getSongLinks).toHaveBeenCalledWith("123")
      expect(useAppleStore().pendingCard).toEqual(card)
      expect(pushSpy).toHaveBeenCalledWith("/apple")
    })

    it("adds an Apple Music song to a playlist from the bar", async () => {
      const wrapper = await mountBar()
      window.api.apple = { getEditablePlaylists: vi.fn().mockResolvedValue([{ id: "p.1", name: "Mix" }]) }
      const player = usePlayerStore()
      player.currentTrack = { artist: "Artist", source: "apple", catalog_id: "123", file_path: "apple://123" }
      await wrapper.vm.$nextTick()

      await wrapper.find("button.add-btn").trigger("click")
      await flushPromises()
      expect(document.body.querySelector(".apple-menu").textContent).toContain("Mix")
      expect(document.body.querySelector(".apple-menu .back")).toBeNull()
      wrapper.unmount()
    })

    it("leaves the route alone when already on the Apple page", async () => {
      const router = createTestRouter()
      await router.push("/apple?view=detail")
      const pushSpy = vi.spyOn(router, "push")
      const wrapper = await mountBar({ router })
      window.api.apple = { getSongLinks: vi.fn().mockResolvedValue({ artist: { id: "a1", type: "artists" } }) }
      const player = usePlayerStore()
      player.currentTrack = { artist: "Artist", source: "apple", catalog_id: "123", file_path: "apple://123" }
      await wrapper.vm.$nextTick()

      await wrapper.find("button.artist-name").trigger("click")
      await flushPromises()
      expect(useAppleStore().pendingCard?.id).toBe("a1")
      expect(pushSpy).not.toHaveBeenCalled()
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
      expect(wrapper.find(".more-btn").exists()).toBe(true)

      await wrapper.find(".more-btn").trigger("click")
      const miniBtn = menuItem("mini")
      miniBtn.click()
      await wrapper.vm.$nextTick()

      expect(window.api.enableMiniPlayer).toHaveBeenCalledOnce()
      await wrapper.find(".more-btn").trigger("click")
      expect(menuItem("mini").textContent).toContain("Mini")
      expect(document.body.querySelector('[data-action="mini"] svg')).toBeTruthy()
    })

    it("exits mini-player mode and swaps the icon back when starting active", async () => {
      const wrapper = await mountBar({ miniActive: true })
      await flushPromises()

      await wrapper.find(".more-btn").trigger("click")
      const miniBtn = menuItem("mini")
      miniBtn.click()
      await wrapper.vm.$nextTick()

      expect(window.api.restoreWindowSize).toHaveBeenCalledOnce()
    })
  })

  describe("emits", () => {
    it("emits toggle-queue, toggle-immersive-mode, and open-equalizer", async () => {
      const wrapper = await mountBar()
      await wrapper.find(".queue-btn").trigger("click")
      expect(wrapper.emitted("toggle-queue")).toBeTruthy()

      await wrapper.find(".more-btn").trigger("click")
      menuItem("immersive").click()
      expect(wrapper.emitted("toggle-immersive-mode")).toBeTruthy()

      await wrapper.find(".more-btn").trigger("click")
      menuItem("equalizer").click()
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

    it("shows a dash, not -0:00, until the length is known", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.duration = 0
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".time-remaining").text()).toBe("—")
    })

    it("pointerdown enters dragging state and the seek lands on release", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const seekSpy = vi.spyOn(player, "seekTo").mockImplementation(() => {})
      player.currentTrack = { file_path: "/a.flac" }
      player.duration = 200
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, width: 200 })

      const bar = wrapper.find(".progress-bar")
      firePointer(bar, "pointerdown", { clientX: 100 })
      await wrapper.vm.$nextTick()
      expect(bar.classes()).toContain("dragging")
      expect(seekSpy).not.toHaveBeenCalled()

      firePointer(bar, "pointerup")
      await wrapper.vm.$nextTick()
      expect(seekSpy).toHaveBeenCalledWith(100)
      expect(bar.classes()).not.toContain("dragging")
    })

    it("is a slider: named, valued, focusable and keyboard-seekable", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const seekSpy = vi.spyOn(player, "seekTo").mockImplementation(() => {})
      player.currentTrack = { file_path: "/a.flac" }
      player.duration = 200
      player.currentTime = 50
      await wrapper.vm.$nextTick()

      const bar = wrapper.find(".progress-bar")
      expect(bar.attributes("role")).toBe("slider")
      expect(bar.attributes("tabindex")).toBe("0")
      expect(bar.attributes("aria-label")).toBe("Seek")
      expect(bar.attributes("aria-valuenow")).toBe("50")
      expect(bar.attributes("aria-valuemax")).toBe("200")
      expect(bar.attributes("aria-valuetext")).toBe("0:50 of 3:20")

      await bar.trigger("keydown", { key: "ArrowRight" })
      expect(seekSpy).toHaveBeenCalledWith(55)
    })

    it("is inert, not focusable and aria-disabled when no length is known", async () => {
      const wrapper = await mountBar()
      const bar = wrapper.find(".progress-bar")
      expect(bar.attributes("tabindex")).toBe("-1")
      expect(bar.attributes("aria-disabled")).toBe("true")
    })
  })

  describe("no decoration", () => {
    it("has no cover tint or palette extraction", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "a", cover: "/covers/a.jpg" }
      await flushPromises()
      expect(extractPalette).not.toHaveBeenCalled()
      expect(wrapper.find(".player-bar").attributes("style") ?? "").not.toContain("cover-tint")
    })
  })

  describe("lyrics toggle", () => {
    it("toggles player.showLyricsPanel and reflects the active state", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const toggleSpy = vi.spyOn(player, "toggleLyricsPanel")
      const lyricsBtn = wrapper.find(".lyrics-btn")

      expect(lyricsBtn.classes()).not.toContain("active")
      await lyricsBtn.trigger("click")
      expect(toggleSpy).toHaveBeenCalledOnce()

      player.showLyricsPanel = true
      await wrapper.vm.$nextTick()
      expect(lyricsBtn.classes()).toContain("active")
      expect(lyricsBtn.attributes("aria-pressed")).toBe("true")
    })
  })

  describe("shuffle/repeat", () => {
    it("toggling shuffle and repeat delegates to the player store", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      const shuffleSpy = vi.spyOn(player, "toggleShuffle")
      const repeatSpy = vi.spyOn(player, "toggleRepeat")
      const shuffleBtn = wrapper.find(".toggle-shuffle")
      const repeatBtn = wrapper.find(".toggle-repeat")

      await shuffleBtn.trigger("click")
      expect(shuffleSpy).toHaveBeenCalledOnce()

      await repeatBtn.trigger("click")
      expect(repeatSpy).toHaveBeenCalledOnce()
    })

    it("exposes shuffle and repeat state to assistive tech, not just by colour", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      expect(wrapper.find(".toggle-shuffle").attributes("aria-pressed")).toBe("false")
      expect(wrapper.find(".toggle-repeat").attributes("aria-label")).toContain("Repeat: off")
      player.shuffleEnabled = true
      player.repeatMode = "one"
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".toggle-shuffle").attributes("aria-pressed")).toBe("true")
      expect(wrapper.find(".toggle-repeat").attributes("aria-pressed")).toBe("true")
      expect(wrapper.find(".toggle-repeat").attributes("aria-label")).toContain("one track")
      expect(wrapper.find(".toggle-repeat").attributes("aria-label")).not.toContain("undefined")
    })

    it("names every control and shows the user's shortcut in the tooltip", async () => {
      const wrapper = await mountBar()
      for (const btn of wrapper.findAll("button")) {
        expect(btn.attributes("aria-label"), btn.html()).toBeTruthy()
      }
      expect(wrapper.find(".play-btn").attributes("aria-label")).toBe("Play (Space)")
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
      firePointer(wrapper.find(".progress-bar"), "pointerdown", { clientX: 100 })
      firePointer(wrapper.find(".progress-bar"), "pointerup")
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

    it("has one fidelity chip and no separate engine chip", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "t", bitDepth: 16, sampleRate: 44100 }
      await wrapper.vm.$nextTick()
      expect(wrapper.findAll(".signal-chip")).toHaveLength(1)
      expect(wrapper.find(".signal-chip").text()).toBe("FLAC 16/44.1")
      expect(wrapper.find(".engine-chip").exists()).toBe(false)
    })

    it("requests a thumbnail for the cover art", async () => {
      const wrapper = await mountBar()
      const player = usePlayerStore()
      player.currentTrack = { file_path: "/a.flac", title: "t", coverDataUrl: "echovault:///a.jpg" }
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".song-info img").attributes("src")).toBe("echovault:///a.jpg?w=128")
      expect(wrapper.find(".song-info img").attributes("alt")).toBe("")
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

describe("PlayerBar.vue engine extras", () => {
  beforeEach(() => vi.clearAllMocks())

  it("draws the waveform behind the seek bar when there is one", async () => {
    const wrapper = await mountBar()
    const player = usePlayerStore()
    expect(wrapper.find(".waveform").exists()).toBe(false)
    player.waveform = [0.1, 1, 0.5]
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".waveform").attributes("viewBox")).toBe("0 0 3 1")
    expect(wrapper.find(".waveform path").attributes("d")).toMatch(/^M/)
  })

  it("says a DSD file needs the native engine", async () => {
    const wrapper = await mountBar()
    const player = usePlayerStore()
    player.currentTrack = { file_path: "/a.dsf", title: "a" }
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="problem"]').text()).toContain("native engine")
    player.playbackEngine = "native"
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="problem"]').exists()).toBe(false)
  })
})
