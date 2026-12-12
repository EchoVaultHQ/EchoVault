import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import EntityCard from "./ui/EntityCard.vue"
import Library from "./Library.vue"

const tr = (id, album, artist = "X", extra = {}) => ({
  id,
  title: `S${id}`,
  album,
  artist,
  file_path: `/m/${id}.flac`,
  cover: `/c/${album}.jpg`,
  ...extra,
})

async function mountLibrary(tracks, router = createTestRouter()) {
  window.api.getTracks.mockResolvedValue(tracks)
  window.api.getArtists.mockResolvedValue([])
  window.api.getPlaylists.mockResolvedValue([])
  window.api.getFolders.mockResolvedValue([])
  window.api.getRecentlyPlayed.mockResolvedValue([])
  const wrapper = mountWithPlugins(Library, { router })
  await flushPromises()
  return wrapper
}

const titles = (w) => w.findAllComponents(EntityCard).map((c) => c.props("title"))

describe("Library.vue grid", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("renders one EntityCard per album with the artist as subtitle", async () => {
    const w = await mountLibrary([tr(1, "A", "Joni"), tr(2, "A", "Joni"), tr(3, "B", "Nina"), tr(4, null)])
    expect(titles(w).sort()).toEqual(["A", "B"])
    expect(w.findAllComponents(EntityCard)[0].props("subtitle")).toBeTruthy()
  })

  it("opens an album at /library/album/<encoded name>", async () => {
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const w = await mountLibrary([tr(1, "100% Hits / #1")], router)
    w.findComponent(EntityCard).vm.$emit("open")
    expect(push).toHaveBeenCalledWith(`/library/album/${encodeURIComponent("100% Hits / #1")}`)
  })

  it("sort toggles reorder the albums", async () => {
    const w = await mountLibrary([tr(1, "Zed", "Aaa"), tr(2, "Alpha", "Zzz")])
    expect(titles(w)).toEqual(["Alpha", "Zed"]) // recent: highest id first
    const buttons = w.findAll(".sort-toggle button")
    await buttons[1].trigger("click") // A–Z
    expect(titles(w)).toEqual(["Alpha", "Zed"])
    await buttons[2].trigger("click") // by artist
    expect(titles(w)).toEqual(["Zed", "Alpha"])
  })

  it("shows the empty state with no tracks", async () => {
    const w = await mountLibrary([])
    expect(w.find(".empty-state").exists()).toBe(true)
    expect(w.findAllComponents(EntityCard)).toHaveLength(0)
  })

  it("no longer contains the album detail view", async () => {
    const w = await mountLibrary([tr(1, "A")])
    expect(w.find(".album-view").exists()).toBe(false)
  })
})
