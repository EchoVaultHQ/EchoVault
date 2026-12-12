import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../test-helpers.js"
import { useEnhanceStore } from "../store/enhance.js"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import TrackList from "./TrackList.vue"

function track(overrides = {}) {
  return {
    id: 1,
    title: "Song",
    artist: "Artist",
    album: "Album",
    duration: 200,
    file_path: "/music/song.flac",
    isLiked: false,
    ...overrides,
  }
}

function mountList(propsOverrides = {}) {
  return mountWithPlugins(TrackList, {
    props: {
      tracks: [track()],
      currentTrack: {},
      formatDuration: (s) => `${s}s`,
      playlists: [],
      currentPlaylistId: null,
      ...propsOverrides,
    },
  })
}

describe("TrackList.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("emits select with the track when a row is clicked", async () => {
    const t = track()
    const wrapper = mountList({ tracks: [t] })
    await wrapper.find(".track-row").trigger("click")
    expect(wrapper.emitted("select")[0]).toEqual([t])
  })

  describe("index column / now-playing indicator", () => {
    it("shows the 1-based row number for tracks that aren't playing", () => {
      const wrapper = mountList({
        tracks: [track({ id: 1, file_path: "/a.flac" }), track({ id: 2, file_path: "/b.flac" })],
        currentTrack: {},
      })
      const numbers = wrapper.findAll(".index-number").map((n) => n.text())
      expect(numbers).toEqual(["1", "2"])
    })

    it("shows the playing icon instead of the number for the currently-playing row only", () => {
      const wrapper = mountList({
        tracks: [track({ id: 1, file_path: "/a.flac" }), track({ id: 2, file_path: "/b.flac" })],
        currentTrack: { file_path: "/b.flac" },
      })
      const rows = wrapper.findAll(".track-row")
      expect(rows[0].find(".playing-icon").exists()).toBe(false)
      expect(rows[0].find(".index-number").text()).toBe("1")
      expect(rows[1].find(".playing-icon").exists()).toBe(true)
      expect(rows[1].find(".index-number").exists()).toBe(false)
    })

    it("no longer renders a cover-playing-overlay (replaced by the index-column icon)", () => {
      const wrapper = mountList({
        tracks: [track({ file_path: "/a.flac" })],
        currentTrack: { file_path: "/a.flac" },
      })
      expect(wrapper.find(".cover-playing-overlay").exists()).toBe(false)
    })
  })

  describe("dropdown menu", () => {
    it("opens the menu for a track and closes it on a second click", async () => {
      const wrapper = mountList()
      const moreBtn = wrapper.find(".more-btn")

      await moreBtn.trigger("click")
      expect(wrapper.find(".dropdown-menu").exists()).toBe(true)

      await moreBtn.trigger("click")
      expect(wrapper.find(".dropdown-menu").exists()).toBe(false)
    })

    it("closes the menu when a click happens outside the component (document listener)", async () => {
      const wrapper = mountList()
      await wrapper.find(".more-btn").trigger("click")
      expect(wrapper.find(".dropdown-menu").exists()).toBe(true)

      document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }))
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".dropdown-menu").exists()).toBe(false)
    })

    it("'Add to playlist' in the menu opens the playlist picker for that track (no submenu)", async () => {
      const t = track()
      const wrapper = mountList({ tracks: [t], playlists: [{ id: 1, name: "Chill" }] })
      await wrapper.find(".more-btn").trigger("click")
      expect(wrapper.find(".sub-menu").exists()).toBe(false)
      const item = wrapper.findAll(".dropdown-item").find((n) => n.text() === "Add to playlist")
      await item.trigger("click")
      const picker = usePlaylistPickerStore()
      expect(picker.isOpen).toBe(true)
      expect(picker.track.id).toBe(t.id)
      expect(wrapper.find(".dropdown-menu").exists()).toBe(false)
    })

    it("only shows 'remove from playlist' when currentPlaylistId is set", async () => {
      const withoutPlaylist = mountList({ currentPlaylistId: null })
      await withoutPlaylist.find(".more-btn").trigger("click")
      expect(withoutPlaylist.text()).not.toContain("Remove from this playlist")

      const withPlaylist = mountList({ currentPlaylistId: 5 })
      await withPlaylist.find(".more-btn").trigger("click")
      expect(withPlaylist.text()).toContain("Remove from this playlist")
    })

    it("clicking the like item toggles the like status and closes the menu", async () => {
      const t = track({ isLiked: false })
      const wrapper = mountList({ tracks: [t] })
      await wrapper.find(".more-btn").trigger("click")

      const likeItem = wrapper.findAll(".dropdown-item")[0]
      await likeItem.trigger("click")

      expect(window.api.toggleLike).toHaveBeenCalledWith(1, true)
      expect(window.api.showToast).toHaveBeenCalledWith(
        "Track Song has been added to your liked songs.",
        "success"
      )
      expect(wrapper.find(".dropdown-menu").exists()).toBe(false)
    })

    it("clicking remove-from-playlist emits remove-from-playlist and toasts", async () => {
      const t = track()
      const wrapper = mountList({ tracks: [t], currentPlaylistId: 5 })
      await wrapper.find(".more-btn").trigger("click")
      const removeItem = wrapper.findAll(".dropdown-item").find((n) => n.classes().includes("danger"))
      await removeItem.trigger("click")

      expect(wrapper.emitted("remove-from-playlist")[0]).toEqual([{ track: t, playlistId: 5 }])
      expect(window.api.showToast).toHaveBeenCalledWith(
        '"Song" has been removed from the playlist.',
        "success"
      )
    })
  })

  describe("enhance menu item eligibility", () => {
    async function openEnhanceItem(t) {
      const wrapper = mountList({ tracks: [t] })
      await wrapper.find(".more-btn").trigger("click")
      const item = wrapper.findAll(".dropdown-item").find((n) => n.text() === "Enhance to FLAC (AI)")
      return { wrapper, item }
    }

    it("disables Enhance for a .flac track with the lossless reason and never calls enhance", async () => {
      const enhanceStore = useEnhanceStore()
      const spy = vi.spyOn(enhanceStore, "enhance").mockResolvedValue()
      const { item } = await openEnhanceItem(track({ file_path: "/music/song.flac" }))
      expect(item.classes()).toContain("disabled")
      expect(item.attributes("title")).toBe("Already lossless \u2014 nothing to enhance")
      await item.trigger("click")
      expect(spy).not.toHaveBeenCalled()
    })

    it("enables Enhance for an .mp3 track and calls enhance on click", async () => {
      const enhanceStore = useEnhanceStore()
      const spy = vi.spyOn(enhanceStore, "enhance").mockResolvedValue()
      const t = track({ file_path: "/music/song.mp3" })
      const { item } = await openEnhanceItem(t)
      expect(item.classes()).not.toContain("disabled")
      expect(item.attributes("title")).toBeUndefined()
      await item.trigger("click")
      expect(spy).toHaveBeenCalledWith(t)
    })

    it("disables Enhance for an already-enhanced track", async () => {
      const { item } = await openEnhanceItem(track({ file_path: "/music/song.mp3", isEnhanced: 1 }))
      expect(item.classes()).toContain("disabled")
      expect(item.attributes("title")).toBe("This is already an enhanced track")
    })

    it("disables Enhance with the platform reason when the engine is unsupported", async () => {
      useEnhanceQueueStore().engine.supported = false
      const { item } = await openEnhanceItem(track({ file_path: "/music/song.mp3" }))
      expect(item.classes()).toContain("disabled")
      expect(item.attributes("title")).toBe("Enhancement isn't available on this platform yet")
    })
  })

  describe("enhanceLabel", () => {
    it("shows the download-phase icon with percentage", () => {
      const wrapper = mountList({ tracks: [track({ id: 42 })] })
      const enhanceStore = useEnhanceStore()
      enhanceStore.progress[42] = { phase: "download", pct: 30, message: "" }
      expect(wrapper.vm.enhanceLabel(42)).toBe("⬇ 30%")
    })

    it("shows the default enhance icon without a percentage when pct is null", () => {
      const wrapper = mountList({ tracks: [track({ id: 42 })] })
      const enhanceStore = useEnhanceStore()
      enhanceStore.progress[42] = { phase: "enhance", pct: null, message: "" }
      expect(wrapper.vm.enhanceLabel(42)).toBe("✨")
    })

    it("returns an empty string when there is no progress entry", () => {
      const wrapper = mountList({ tracks: [track({ id: 42 })] })
      expect(wrapper.vm.enhanceLabel(42)).toBe("")
    })
  })

  describe("right-click menu", () => {
    it("right-clicking a row opens the same menu for that track, with Add to playlist", async () => {
      const t1 = track({ id: 1 })
      const t2 = track({ id: 2, title: "Other", file_path: "/o.flac" })
      const wrapper = mountList({ tracks: [t1, t2] })
      await wrapper.findAll(".track-row")[1].trigger("contextmenu", { clientX: 300, clientY: 200 })
      expect(wrapper.find(".dropdown-menu").exists()).toBe(true)
      const item = wrapper.findAll(".dropdown-item").find((n) => n.text() === "Add to playlist")
      await item.trigger("click")
      expect(usePlaylistPickerStore().track.id).toBe(2)
    })

    it("right-clicking another row moves the menu instead of stacking two", async () => {
      const wrapper = mountList({ tracks: [track({ id: 1 }), track({ id: 2, file_path: "/o.flac" })] })
      await wrapper.findAll(".track-row")[0].trigger("contextmenu", { clientX: 10, clientY: 10 })
      await wrapper.findAll(".track-row")[1].trigger("contextmenu", { clientX: 20, clientY: 20 })
      expect(wrapper.findAll(".dropdown-menu")).toHaveLength(1)
    })

    it("has no separate + button (the ... menu and right-click cover it)", () => {
      const wrapper = mountList()
      expect(wrapper.find(".add-btn").exists()).toBe(false)
    })
  })
})
