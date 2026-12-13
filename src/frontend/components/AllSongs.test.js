import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { useSearchStore } from "../store/search.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import AllSongs from "./AllSongs.vue"

const track = (id, extra = {}) => ({
  id,
  title: `T${id}`,
  artist: "A",
  album: "Al",
  duration: 100 + id,
  file_path: `/m/${id}.flac`,
  ...extra,
})

async function mountSongs(rows = [track(1), track(2), track(3)], opts = {}) {
  window.api.getTracks.mockResolvedValue(rows)
  const wrapper = mountWithPlugins(AllSongs, opts)
  await flushPromises()
  return wrapper
}

describe("AllSongs.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it("shows skeleton rows until the first load settles, never the empty state", async () => {
    let release
    window.api.getTracks.mockReturnValue(new Promise((r) => (release = r)))
    const wrapper = mountWithPlugins(AllSongs)
    await flushPromises()
    expect(wrapper.find(".songs-loading").exists()).toBe(true)
    expect(wrapper.find(".empty-state").exists()).toBe(false)
    release([track(1)])
    await flushPromises()
    expect(wrapper.find(".songs-loading").exists()).toBe(false)
    expect(wrapper.findAll(".track-row")).toHaveLength(1)
  })

  it("no longer renders the shader hero, pill row, view toggle or grid", async () => {
    const wrapper = await mountSongs()
    expect(wrapper.find(".pill-row").exists()).toBe(false)
    expect(wrapper.find(".view-toggle").exists()).toBe(false)
    expect(wrapper.find(".songs-hero").exists()).toBe(false)
    expect(wrapper.find("canvas").exists()).toBe(false)
  })

  it("summarises the library in the header meta line", async () => {
    const wrapper = await mountSongs([track(1, { duration: 1800 }), track(2, { duration: 1800 })])
    expect(wrapper.find(".page-meta").text()).toBe("2 tracks · 1 h 0 min")
  })

  it("shows an empty-library state with an action when there are no songs", async () => {
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const wrapper = await mountSongs([], { router })
    expect(wrapper.text()).toContain("Your library is empty")
    await wrapper.find(".empty-state button").trigger("click")
    expect(push).toHaveBeenCalledWith("/media")
  })

  it("shows a no-results state for an empty search and clears it from the button", async () => {
    const wrapper = await mountSongs()
    const search = useSearchStore()
    window.api.searchTracks.mockResolvedValue([])
    search.setQuery("zzz")
    await flushPromises()
    expect(wrapper.text()).toContain("No songs match “zzz”")
    await wrapper.find(".empty-state button").trigger("click")
    expect(search.query).toBe("")
  })

  it("reports the result count while a search is active", async () => {
    const wrapper = await mountSongs()
    window.api.searchTracks.mockResolvedValue([track(2)])
    useSearchStore().setQuery("T2")
    await flushPromises()
    expect(wrapper.find(".search-status").text()).toContain("1 results for “T2”")
    expect(wrapper.findAll(".track-row")).toHaveLength(1)
  })

  it("ignores a stale response that arrives after a newer one", async () => {
    const wrapper = await mountSongs([track(1)])
    let releaseSlow
    window.api.searchTracks.mockReturnValueOnce(new Promise((r) => (releaseSlow = r)))
    useSearchStore().setQuery("a")
    await flushPromises()
    window.api.searchTracks.mockResolvedValueOnce([track(9)])
    useSearchStore().setQuery("ab")
    await flushPromises()
    releaseSlow([track(5), track(6)])
    await flushPromises()
    expect(wrapper.findAll(".track-title").map((n) => n.text())).toEqual(["T9"])
  })

  it("shows a retry row when loading fails and recovers on retry", async () => {
    window.api.getTracks.mockRejectedValueOnce(new Error("db"))
    const wrapper = mountWithPlugins(AllSongs)
    await flushPromises()
    expect(wrapper.find(".load-error").exists()).toBe(true)
    expect(wrapper.find(".empty-state").exists()).toBe(false)
    window.api.getTracks.mockResolvedValue([track(1)])
    await wrapper.find(".load-error button").trigger("click")
    await flushPromises()
    expect(wrapper.find(".load-error").exists()).toBe(false)
    expect(wrapper.findAll(".track-row")).toHaveLength(1)
  })

  describe("sorting from the column headers", () => {
    it("sorts ascending, flips on a second click, and persists the choice", async () => {
      const wrapper = await mountSongs([track(1, { title: "Bravo" }), track(2, { title: "Alpha" })])
      const titles = () => wrapper.findAll(".track-title").map((n) => n.text())
      await wrapper.find("th.title-col button").trigger("click")
      expect(titles()).toEqual(["Alpha", "Bravo"])
      await wrapper.find("th.title-col button").trigger("click")
      expect(titles()).toEqual(["Bravo", "Alpha"])
      expect(JSON.parse(localStorage.getItem("echovault-sort-all-songs"))).toEqual({ field: "name", direction: "desc" })
    })

    it("offers a format column that can be sorted", async () => {
      const wrapper = await mountSongs([
        track(1, { title: "Mp3", file_path: "/a.mp3" }),
        track(2, { title: "Flac", file_path: "/b.flac" }),
      ])
      await wrapper.find("th.format-col button").trigger("click")
      expect(wrapper.findAll(".track-title").map((n) => n.text())).toEqual(["Flac", "Mp3"])
    })
  })

  describe("playback queue", () => {
    it("builds the queue from the sorted rows on first play", async () => {
      const wrapper = await mountSongs([track(1, { title: "B" }), track(2, { title: "A" })])
      await wrapper.find("th.title-col button").trigger("click")
      const player = usePlayerStore()
      player.queueSource = "playlist"
      await wrapper.findAll(".track-row")[0].trigger("click")
      expect(player.queueSource).toBe("all")
      expect(player.queue.map((x) => x.title)).toEqual(["A", "B"])
      expect(player.currentIndex).toBe(0)
    })

    it("re-sorting rebuilds the queue and keeps pointing at the playing song", async () => {
      const wrapper = await mountSongs([track(1, { title: "B" }), track(2, { title: "A" }), track(3, { title: "C" })])
      const player = usePlayerStore()
      await wrapper.findAll(".track-row")[0].trigger("click") // B, in library order
      expect(player.queueSource).toBe("all")
      await wrapper.find("th.title-col button").trigger("click") // sort by name
      await flushPromises()
      expect(player.queue.map((x) => x.title)).toEqual(["A", "B", "C"])
      expect(player.queue[player.currentIndex].title).toBe("B")
    })

    it("leaves a queue from another source alone when the sort changes", async () => {
      const wrapper = await mountSongs([track(1), track(2)])
      const player = usePlayerStore()
      player.queueSource = "playlist"
      player.queue = [{ id: 99, file_path: "/p.flac" }]
      await wrapper.find("th.title-col button").trigger("click")
      await flushPromises()
      expect(player.queue.map((x) => x.id)).toEqual([99])
    })
  })

  describe("bulk actions", () => {
    async function selectTwo() {
      const wrapper = await mountSongs([track(1), track(2, { file_path: "/m/2.mp3" }), track(3)])
      const rows = wrapper.findAll(".track-row")
      await rows[0].trigger("click", { ctrlKey: true })
      await rows[1].trigger("click", { ctrlKey: true })
      return wrapper
    }

    it("shows a toolbar with the selection count once rows are selected", async () => {
      const wrapper = await selectTwo()
      const bar = wrapper.find("[role='toolbar']")
      expect(bar.exists()).toBe(true)
      expect(bar.text()).toContain("2 selected")
    })

    it("adds every selected song through the playlist picker", async () => {
      const wrapper = await selectTwo()
      const buttons = wrapper.findAll("[role='toolbar'] button")
      await buttons.find((b) => b.text().includes("Add to playlist")).trigger("click")
      const picker = usePlaylistPickerStore()
      expect(picker.count).toBe(2)
      expect(picker.tracks.map((x) => x.id)).toEqual([1, 2])
    })

    it("likes the selected songs with a single toast", async () => {
      const wrapper = await selectTwo()
      const like = wrapper.findAll("[role='toolbar'] button").find((b) => b.text().includes("Like"))
      await like.trigger("click")
      await flushPromises()
      expect(window.api.toggleLike).toHaveBeenCalledTimes(2)
      expect(window.api.toggleLike).toHaveBeenCalledWith(1, true)
      expect(window.api.showToast).toHaveBeenCalledTimes(1)
    })

    it("counts only the selected songs that can be enhanced", async () => {
      const wrapper = await selectTwo() // T1 is flac (lossless), T2 is mp3
      const enhance = wrapper.findAll("[role='toolbar'] button").find((b) => b.text().includes("Enhance"))
      expect(enhance.text()).toContain("(1)")
    })

    it("clears the selection from the toolbar", async () => {
      const wrapper = await selectTwo()
      await wrapper.find("[role='toolbar'] button[aria-label='Clear selection']").trigger("click")
      expect(wrapper.find("[role='toolbar']").exists()).toBe(false)
    })
  })
})
