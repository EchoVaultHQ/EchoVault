import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { usePlaylistsStore } from "../store/playlists.js"
import PlaylistPicker from "./PlaylistPicker.vue"

const track = { id: 5, title: "Hymn", artist: "Coldplay", cover: "/c/a.jpg", isLiked: false }
const lists = [
  { id: 1, name: "Chill", track_count: 4, coverUrl: null },
  { id: 2, name: "Workout", track_count: 12, coverUrl: null },
  { id: 3, name: "Roadtrip", track_count: 0, coverUrl: null },
]

async function open({ member = [] } = {}) {
  window.api.getPlaylists.mockResolvedValue(lists)
  window.api.getPlaylistIdsForTrack.mockResolvedValue(member)
  const wrapper = mountWithPlugins(PlaylistPicker)
  usePlaylistPickerStore().show(track)
  await flushPromises()
  return wrapper
}

describe("PlaylistPicker", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    track.isLiked = false // the like test mutates the shared fixture
    window.api.addTrackToPlaylist.mockResolvedValue({ success: true })
    window.api.removeTrackFromPlaylist.mockResolvedValue({ success: true })
    window.api.toggleLike = vi.fn(() => Promise.resolve())
    window.api.showToast = vi.fn()
  })

  it("renders nothing while closed", () => {
    const wrapper = mountWithPlugins(PlaylistPicker)
    expect(wrapper.find(".picker").exists()).toBe(false)
  })

  it("lists every playlist with its track count and the song being added", async () => {
    const wrapper = await open()
    const names = wrapper.findAll(".picker-row .row-name").map((n) => n.text())
    expect(names).toEqual(expect.arrayContaining(["Chill", "Workout", "Roadtrip"]))
    expect(wrapper.find(".picker-song").text()).toContain("Hymn")
  })

  it("marks playlists that already contain the song", async () => {
    const wrapper = await open({ member: [2] })
    const rows = wrapper.findAll(".picker-row")
    const byName = (n) => rows.find((r) => r.find(".row-name").text() === n)
    expect(byName("Workout").classes()).toContain("in")
    expect(byName("Chill").classes()).not.toContain("in")
  })

  it("clicking a playlist adds the song, marks it, toasts, and stays open for more", async () => {
    const wrapper = await open()
    const row = wrapper.findAll(".picker-row").find((r) => r.find(".row-name").text() === "Chill")
    await row.trigger("click")
    await flushPromises()
    expect(window.api.addTrackToPlaylist).toHaveBeenCalledWith(1, 5)
    expect(row.classes()).toContain("in")
    expect(window.api.showToast).toHaveBeenCalled()
    expect(wrapper.find(".picker").exists()).toBe(true)
  })

  it("clicking a playlist that already has the song removes it", async () => {
    const wrapper = await open({ member: [2] })
    const row = wrapper.findAll(".picker-row").find((r) => r.find(".row-name").text() === "Workout")
    await row.trigger("click")
    await flushPromises()
    expect(window.api.removeTrackFromPlaylist).toHaveBeenCalledWith(2, 5)
    expect(row.classes()).not.toContain("in")
  })

  it("search filters the list by name", async () => {
    const wrapper = await open()
    await wrapper.find(".picker-search input").setValue("road")
    const names = wrapper.findAll(".picker-row .row-name").map((n) => n.text())
    expect(names).toEqual(["Roadtrip"])
  })

  it("shows an empty-search message when nothing matches", async () => {
    const wrapper = await open()
    await wrapper.find(".picker-search input").setValue("zzzz")
    expect(wrapper.find(".picker-empty").exists()).toBe(true)
  })

  it("creates a new playlist inline with the song already in it", async () => {
    window.api.createPlaylist.mockResolvedValue({ id: 9, name: "Late night", track_count: 0 })
    const wrapper = await open()
    await wrapper.find(".picker-new").trigger("click")
    const input = wrapper.find(".picker-new-input")
    await input.setValue("  Late night ")
    await input.trigger("keydown.enter")
    await flushPromises()
    expect(window.api.createPlaylist).toHaveBeenCalledWith("Late night")
    expect(window.api.addTrackToPlaylist).toHaveBeenCalledWith(9, 5)
  })

  it("does not create a playlist from a blank name", async () => {
    const wrapper = await open()
    await wrapper.find(".picker-new").trigger("click")
    const input = wrapper.find(".picker-new-input")
    await input.setValue("   ")
    await input.trigger("keydown.enter")
    await flushPromises()
    expect(window.api.createPlaylist).not.toHaveBeenCalled()
  })

  it("starts the new-playlist field empty", async () => {
    const wrapper = await open()
    await wrapper.find(".picker-new").trigger("click")
    expect(wrapper.find(".picker-new-input").element.value).toBe("")
  })

  it("Liked Songs row toggles the like", async () => {
    const wrapper = await open()
    await wrapper.find(".picker-liked").trigger("click")
    await flushPromises()
    expect(window.api.toggleLike).toHaveBeenCalledWith(5, true)
  })

  it("Done, Escape and the backdrop all close it", async () => {
    let wrapper = await open()
    await wrapper.find(".picker-done").trigger("click")
    expect(usePlaylistPickerStore().isOpen).toBe(false)

    wrapper = await open()
    await wrapper.find(".picker").trigger("keydown.esc")
    expect(usePlaylistPickerStore().isOpen).toBe(false)

    wrapper = await open()
    await wrapper.find(".picker-overlay").trigger("mousedown")
    expect(usePlaylistPickerStore().isOpen).toBe(false)
  })

  it("re-opening for another song starts with a clean search and fresh membership", async () => {
    const wrapper = await open({ member: [1] })
    await wrapper.find(".picker-search input").setValue("work")
    usePlaylistPickerStore().close()
    window.api.getPlaylistIdsForTrack.mockResolvedValue([])
    usePlaylistPickerStore().show({ ...track, id: 6, title: "Other" })
    await flushPromises()
    expect(wrapper.find(".picker-search input").element.value).toBe("")
    expect(wrapper.findAll(".picker-row.in")).toHaveLength(0)
    expect(usePlaylistsStore().playlists.length).toBe(3)
  })

  describe("adding several songs at once", () => {
    async function openMany() {
      window.api.getPlaylists.mockResolvedValue(lists)
      const wrapper = mountWithPlugins(PlaylistPicker)
      usePlaylistPickerStore().show([track, { id: 6, title: "Two" }, { id: 7, title: "Three" }])
      await flushPromises()
      return wrapper
    }

    it("describes the selection by count and hides the single-song Liked row", async () => {
      const wrapper = await openMany()
      expect(wrapper.find(".picker-song-title").text()).toBe("3 songs")
      expect(wrapper.find(".picker-song-artist").exists()).toBe(false)
      expect(wrapper.find(".picker-liked").exists()).toBe(false)
    })

    it("clicking a playlist adds every selected song to it", async () => {
      const wrapper = await openMany()
      await wrapper.findAll(".picker-row")[0].trigger("click")
      await flushPromises()
      expect(window.api.addTrackToPlaylist).toHaveBeenCalledTimes(3)
      expect(window.api.removeTrackFromPlaylist).not.toHaveBeenCalled()
    })
  })

  it("unticks the playlist and says why when the server lacks the song", async () => {
    window.api.addTrackToPlaylist.mockRejectedValue(new Error("ServerError: not-on-server"))
    const wrapper = await open()
    const row = wrapper.findAll(".picker-row").find((r) => r.text().includes("Chill"))
    await row.trigger("click")
    await flushPromises()
    expect(row.attributes("aria-pressed")).toBe("false")
    expect(window.api.showToast).toHaveBeenCalledWith(expect.stringContaining("not on that server"), "error")
  })
})

describe("PlaylistPicker artwork", () => {
  it("uses a web cover as it is", async () => {
    setActivePinia(createPinia())
    usePlaylistPickerStore().show({ ...track, cover: "https://i.ytimg.com/a.jpg" })
    const wrapper = mountWithPlugins(PlaylistPicker)
    await flushPromises()
    expect(wrapper.find(".picker-art").html()).not.toContain("echovault:")
  })
})
