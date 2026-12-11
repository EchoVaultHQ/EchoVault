import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import PlaylistSongFinder from "./PlaylistSongFinder.vue"

const lib = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  title: `Song ${i + 1}`,
  artist: i % 2 ? "Adele" : "Coldplay",
  album: `Album ${i + 1}`,
  cover: null,
  duration: 200,
}))

async function mountFinder(props = {}) {
  window.api.getTracks.mockResolvedValue(lib)
  const wrapper = mountWithPlugins(PlaylistSongFinder, {
    props: { playlistId: 4, memberIds: [], ...props },
  })
  await flushPromises()
  return wrapper
}

describe("PlaylistSongFinder", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.getPlaylists.mockResolvedValue([])
    window.api.addTrackToPlaylist.mockResolvedValue({ success: true })
    window.api.removeTrackFromPlaylist.mockResolvedValue({ success: true })
    window.api.showToast = vi.fn()
  })

  it("suggests a short list of library songs before you type", async () => {
    const wrapper = await mountFinder()
    const rows = wrapper.findAll(".finder-row")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(12)
  })

  it("does not suggest songs already in the playlist", async () => {
    const wrapper = await mountFinder({ memberIds: [1, 2, 3] })
    const titles = wrapper.findAll(".finder-row .finder-title").map((n) => n.text())
    expect(titles).not.toContain("Song 1")
    expect(titles).not.toContain("Song 3")
  })

  it("searches title, artist and album, case-insensitively", async () => {
    const wrapper = await mountFinder()
    await wrapper.find(".finder-search input").setValue("adele")
    const titles = wrapper.findAll(".finder-row .finder-title").map((n) => n.text())
    expect(titles.length).toBe(10)
    await wrapper.find(".finder-search input").setValue("album 7")
    expect(wrapper.findAll(".finder-row .finder-title").map((n) => n.text())).toEqual(["Song 7"])
  })

  it("keeps songs already in the playlist visible in search, marked as added", async () => {
    const wrapper = await mountFinder({ memberIds: [7] })
    await wrapper.find(".finder-search input").setValue("song 7")
    const row = wrapper.find(".finder-row")
    expect(row.classes()).toContain("in")
  })

  it("adds a song with its + button and toasts", async () => {
    const wrapper = await mountFinder()
    await wrapper.find(".finder-search input").setValue("song 5")
    await wrapper.find(".finder-add").trigger("click")
    await flushPromises()
    expect(window.api.addTrackToPlaylist).toHaveBeenCalledWith(4, 5)
    expect(window.api.showToast).toHaveBeenCalled()
  })

  it("does nothing on the button of a song that is already in", async () => {
    const wrapper = await mountFinder({ memberIds: [5] })
    await wrapper.find(".finder-search input").setValue("song 5")
    await wrapper.find(".finder-add").trigger("click")
    await flushPromises()
    expect(window.api.addTrackToPlaylist).not.toHaveBeenCalled()
  })

  it("shows a message when nothing matches", async () => {
    const wrapper = await mountFinder()
    await wrapper.find(".finder-search input").setValue("zzzz")
    expect(wrapper.find(".finder-empty").exists()).toBe(true)
  })

  it("caps results so a huge library stays fast", async () => {
    window.api.getTracks.mockResolvedValue(
      Array.from({ length: 500 }, (_, i) => ({ id: i + 1, title: `Tune ${i}`, artist: "X", album: "Y", duration: 1 }))
    )
    const wrapper = mountWithPlugins(PlaylistSongFinder, { props: { playlistId: 4, memberIds: [] } })
    await flushPromises()
    await wrapper.find(".finder-search input").setValue("tune")
    expect(wrapper.findAll(".finder-row").length).toBeLessThanOrEqual(50)
  })
})
