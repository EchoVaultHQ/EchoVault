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

  describe("enhancePct", () => {
    it("shows the percentage while a download or enhance is running", () => {
      const wrapper = mountList({ tracks: [track({ id: 42 })] })
      useEnhanceStore().progress[42] = { phase: "download", pct: 30, message: "" }
      expect(wrapper.vm.enhancePct(42)).toBe("30%")
    })

    it("is empty when pct is null or there is no progress entry", () => {
      const wrapper = mountList({ tracks: [track({ id: 42 })] })
      useEnhanceStore().progress[42] = { phase: "enhance", pct: null, message: "" }
      expect(wrapper.vm.enhancePct(42)).toBe("")
      expect(wrapper.vm.enhancePct(7)).toBe("")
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

  describe("columns and fallbacks", () => {
    it("falls back to the file name and localized placeholders for missing tags", () => {
      const wrapper = mountList({ tracks: [track({ title: "", artist: "", album: null, file_path: "/m/Some Song.flac" })] })
      expect(wrapper.find(".track-title").text()).toBe("Some Song")
      expect(wrapper.find(".artist-col[title]").text()).toBe("Unknown Artist")
      expect(wrapper.find(".album-col[title]").text()).toBe("Unknown Album")
    })

    it("gives truncated cells a tooltip and decorative covers an empty alt", () => {
      const wrapper = mountList({ tracks: [track({ title: "A very long title" })] })
      expect(wrapper.find(".track-title").attributes("title")).toBe("A very long title")
      expect(wrapper.find(".track-cover").attributes("alt")).toBe("")
      expect(wrapper.find(".track-cover").attributes("loading")).toBe("lazy")
    })

    it("shows a codec column only when asked, with the format badge", () => {
      expect(mountList().find(".format-col").exists()).toBe(false)
      const wrapper = mountList({ showFormat: true, tracks: [track({ file_path: "/m/a.flac" })] })
      expect(wrapper.find("td.format-col").text()).toContain("FLAC")
    })

    it("flags ALAC rows as not playable yet", () => {
      const wrapper = mountList({ tracks: [track({ file_path: "/m/a.m4a" }), track({ id: 2, file_path: "/m/b.alac" })] })
      const rows = wrapper.findAll(".track-row")
      expect(rows[1].classes()).toContain("unsupported")
      expect(rows[1].find(".unsupported-icon").attributes("aria-label")).toBe("Not playable yet")
    })

    it("names the more-actions button and exposes it as a menu button", () => {
      const btn = mountList().find(".more-btn")
      expect(btn.attributes("aria-label")).toBe("More actions")
      expect(btn.attributes("aria-haspopup")).toBe("menu")
    })
  })

  describe("sortable headers", () => {
    it("renders header buttons with aria-sort and emits the sort key", async () => {
      const wrapper = mountList({ sortable: true, sortField: "artist", sortDirection: "desc" })
      const artistTh = wrapper.find("th.artist-col")
      expect(artistTh.attributes("aria-sort")).toBe("descending")
      expect(wrapper.find("th.album-col").attributes("aria-sort")).toBe("none")
      await artistTh.find("button").trigger("click")
      await wrapper.find("th.title-col button").trigger("click")
      expect(wrapper.emitted("sort")).toEqual([["artist"], ["name"]])
    })

    it("has no sort buttons or aria-sort when not sortable", () => {
      const wrapper = mountList()
      expect(wrapper.find(".th-sort").exists()).toBe(false)
      expect(wrapper.find("th.title-col").attributes("aria-sort")).toBeUndefined()
    })
  })

  describe("keyboard and selection", () => {
    const three = () => [
      track({ id: 1, file_path: "/1.flac" }),
      track({ id: 2, file_path: "/2.flac" }),
      track({ id: 3, file_path: "/3.flac" }),
    ]

    it("rows are focusable with a roving tabindex and arrow keys move it", async () => {
      const wrapper = mountList({ tracks: three() })
      let rows = wrapper.findAll(".track-row")
      expect(rows.map((r) => r.attributes("tabindex"))).toEqual(["0", "-1", "-1"])
      await rows[0].trigger("keydown", { key: "ArrowDown" })
      await wrapper.vm.$nextTick()
      rows = wrapper.findAll(".track-row")
      expect(rows.map((r) => r.attributes("tabindex"))).toEqual(["-1", "0", "-1"])
      await rows[1].trigger("keydown", { key: "End" })
      await wrapper.vm.$nextTick()
      expect(wrapper.findAll(".track-row")[2].attributes("tabindex")).toBe("0")
    })

    it("Enter plays the focused row", async () => {
      const tracks = three()
      const wrapper = mountList({ tracks })
      await wrapper.findAll(".track-row")[1].trigger("keydown", { key: "Enter" })
      expect(wrapper.emitted("select")[0]).toEqual([tracks[1]])
    })

    it("Ctrl-click and Shift-click select rows without playing them", async () => {
      const wrapper = mountList({ tracks: three(), selectable: true })
      const rows = () => wrapper.findAll(".track-row")
      await rows()[0].trigger("click", { ctrlKey: true })
      expect(wrapper.emitted("update:selected").at(-1)).toEqual([[1]])
      await wrapper.setProps({ selected: [1] })
      await rows()[2].trigger("click", { shiftKey: true })
      expect(wrapper.emitted("update:selected").at(-1)).toEqual([[1, 2, 3]])
      expect(wrapper.emitted("select")).toBeUndefined()
    })

    it("Space toggles selection and Ctrl+A selects everything when selectable", async () => {
      const wrapper = mountList({ tracks: three(), selectable: true })
      await wrapper.findAll(".track-row")[1].trigger("keydown", { key: " " })
      expect(wrapper.emitted("update:selected").at(-1)).toEqual([[2]])
      await wrapper.findAll(".track-row")[0].trigger("keydown", { key: "a", ctrlKey: true })
      expect(wrapper.emitted("update:selected").at(-1)).toEqual([[1, 2, 3]])
    })

    it("marks selected rows with aria-selected and Escape clears the selection", async () => {
      const wrapper = mountList({ tracks: three(), selectable: true, selected: [2] })
      expect(wrapper.findAll(".track-row").map((r) => r.attributes("aria-selected"))).toEqual(["false", "true", "false"])
      await wrapper.findAll(".track-row")[0].trigger("keydown", { key: "Escape" })
      expect(wrapper.emitted("update:selected").at(-1)).toEqual([[]])
    })

    it("the context-menu key opens a real menu, arrows move through items and Escape closes it", async () => {
      const wrapper = mountList({ tracks: three() })
      await wrapper.findAll(".track-row")[0].trigger("keydown", { key: "ContextMenu" })
      await wrapper.vm.$nextTick()
      const menu = wrapper.find("[role='menu']")
      expect(menu.exists()).toBe(true)
      expect(menu.findAll("[role='menuitem']").length).toBeGreaterThan(2)
      await menu.trigger("keydown", { key: "Escape" })
      expect(wrapper.find("[role='menu']").exists()).toBe(false)
    })
  })

  describe("windowing", () => {
    it("renders every row of a short list and only a window of a very long one", async () => {
      const many = Array.from({ length: 1000 }, (_, i) => track({ id: i + 1, file_path: `/m/${i}.flac` }))
      const host = document.createElement("div")
      host.style.overflowY = "auto"
      Object.defineProperty(host, "clientHeight", { value: 520, configurable: true })
      document.body.appendChild(host)
      const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
        top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0,
      })
      const wrapper = mountWithPlugins(TrackList, {
        attachTo: host,
        props: { tracks: many, currentTrack: {}, formatDuration: (s) => `${s}s` },
      })
      await wrapper.vm.$nextTick()
      const rendered = wrapper.findAll(".track-row").length
      expect(rendered).toBeGreaterThan(0)
      expect(rendered).toBeLessThan(80)
      expect(wrapper.find("tr.spacer").exists()).toBe(true)
      expect(wrapper.find("table").attributes("aria-rowcount")).toBe("1001")
      expect(wrapper.find(".track-row").attributes("aria-rowindex")).toBe("2")
      rect.mockRestore()
      wrapper.unmount()
      host.remove()

      expect(mountList({ tracks: many.slice(0, 50) }).findAll(".track-row")).toHaveLength(50)
    })
  })

  describe("row details", () => {
    it("puts the liked star next to the title, not in the duration cell", () => {
      const wrapper = mountList({ tracks: [track({ isLiked: true })] })
      expect(wrapper.find("td.title-col .liked-badge").exists()).toBe(true)
      expect(wrapper.find("td.duration-col .liked-badge").exists()).toBe(false)
    })

    it("explains multi-select on the # header when selectable", () => {
      expect(mountList({ selectable: true }).find("th.index-col").attributes("title")).toContain("Shift-click")
      expect(mountList().find("th.index-col").attributes("title")).toBeUndefined()
    })

    it("renders the format badge in its quiet style", () => {
      const wrapper = mountList({ showFormat: true })
      expect(wrapper.find("td.format-col .format-badge").classes()).toContain("quiet")
    })
  })
})
