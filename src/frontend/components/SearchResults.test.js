import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { useSearchStore } from "../store/search.js"
import EntityCard from "./ui/EntityCard.vue"
import SearchResults from "./SearchResults.vue"

async function mountSearch(query, result, router = createTestRouter()) {
  window.api.searchAll.mockResolvedValue(result)
  window.api.getPlaylists.mockResolvedValue([])
  setActivePinia(createPinia())
  useSearchStore().query = query
  const wrapper = mountWithPlugins(SearchResults, { router })
  await flushPromises()
  return wrapper
}

const track = { id: 1, title: "Hey", artist: "A", file_path: "/m/1.flac", duration: 10 }

describe("SearchResults.vue", () => {
  beforeEach(() => vi.clearAllMocks())

  it("prompts when there is no query", async () => {
    const w = await mountSearch("", { tracks: [], artists: [], playlists: [] })
    expect(w.text()).toContain("Start typing")
  })

  it("renders artists as round EntityCards that open the artist page", async () => {
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const w = await mountSearch("a", { tracks: [], artists: [{ id: 7, name: "Joni" }], playlists: [] }, router)
    const card = w.findComponent(EntityCard)
    expect(card.props("title")).toBe("Joni")
    expect(card.props("round")).toBe(true)
    card.vm.$emit("open")
    expect(push).toHaveBeenCalledWith("/artists/7")
  })

  it("renders playlists as EntityCards that open that playlist", async () => {
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const w = await mountSearch("a", { tracks: [], artists: [], playlists: [{ id: 3, name: "Mix", track_count: 4 }] }, router)
    const card = w.findComponent(EntityCard)
    expect(card.props("subtitle")).toContain("4")
    card.vm.$emit("open")
    expect(push).toHaveBeenCalledWith("/playlists/3")
  })

  it("hides sections with no results", async () => {
    const w = await mountSearch("a", { tracks: [track], artists: [], playlists: [] })
    expect(w.text()).toContain("Songs")
    expect(w.text()).not.toContain("Playlists")
    expect(w.findAllComponents(EntityCard)).toHaveLength(0)
  })

  it("tolerates a result with missing keys", async () => {
    const w = await mountSearch("a", { tracks: [track] })
    expect(w.text()).toContain("Hey")
  })

  it("shows the no-results message when everything is empty", async () => {
    const w = await mountSearch("zzz", { tracks: [], artists: [], playlists: [] })
    expect(w.text()).toContain("No results found")
  })
})
