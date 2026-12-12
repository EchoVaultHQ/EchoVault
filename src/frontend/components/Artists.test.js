import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { useSearchStore } from "../store/search.js"
import Artists from "./Artists.vue"

const artists = [
  { id: 1, name: "Joni", cover: "/c/j.jpg" },
  { id: 2, name: "Nina", cover: null },
]
const songs = (artistId) =>
  [1, 2].map((n) => ({ id: artistId * 10 + n, title: `S${n}`, artist: "A", file_path: `/m/${artistId}${n}.flac`, duration: 60 }))

async function mountAt(path = "/artists", { empty = false } = {}) {
  window.api.getArtists.mockResolvedValue(artists)
  window.api.getPlaylists.mockResolvedValue([])
  window.api.getTracksByArtist.mockImplementation((id) => Promise.resolve(empty ? [] : songs(Number(id))))
  window.api.searchArtists.mockResolvedValue([])
  window.api.searchTracks.mockResolvedValue([])
  const router = createTestRouter([
    { path: "/artists", component: Artists },
    { path: "/artists/:id", component: Artists },
  ])
  await router.push(path)
  await router.isReady()
  const wrapper = mountWithPlugins(Artists, { router })
  await flushPromises()
  return { wrapper, router }
}

describe("Artists.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it("renders one portrait tile per artist, numbered", async () => {
    const { wrapper } = await mountAt()
    const tiles = wrapper.findAll(".artist-tile")
    expect(tiles.map((t) => t.find(".tile-name").text())).toEqual(["Joni", "Nina"])
    expect(tiles.map((t) => t.find(".tile-index").text())).toEqual(["01", "02"])
  })

  it("opening a tile navigates to /artists/<id>", async () => {
    const { wrapper, router } = await mountAt()
    const push = vi.spyOn(router, "push")
    await wrapper.findAll(".artist-tile")[0].trigger("click")
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/artists\/\w+/))
  })

  it("deep link with a string id shows that artist's detail and tracks", async () => {
    const { wrapper } = await mountAt("/artists/2")
    expect(wrapper.find(".artist-name").text()).toBe("Nina")
    expect(window.api.getTracksByArtist).toHaveBeenCalledWith(2)
    expect(wrapper.text()).toContain("S1")
  })

  it("an unknown artist id shows an empty state instead of throwing", async () => {
    const { wrapper } = await mountAt("/artists/999")
    expect(wrapper.find(".empty-state").exists()).toBe(true)
    expect(wrapper.find(".artist-name").exists()).toBe(false)
  })

  it("Play queues the artist's tracks and Shuffle turns shuffle on", async () => {
    const { wrapper } = await mountAt("/artists/1")
    const player = usePlayerStore()
    await wrapper.find(".artist-play").trigger("click")
    expect(player.queueSource).toBe("artist")
    expect(player.queue).toHaveLength(2)
    await wrapper.find(".artist-shuffle").trigger("click")
    expect(player.shuffleEnabled).toBe(true)
  })

  it("an artist with no tracks renders and disables Play/Shuffle", async () => {
    const { wrapper } = await mountAt("/artists/1", { empty: true })
    expect(wrapper.find(".artist-name").text()).toBe("Joni")
    expect(wrapper.find(".artist-play").attributes("disabled")).toBeDefined()
  })

  it("a search with no matching artists shows an empty state", async () => {
    const { wrapper } = await mountAt()
    useSearchStore().query = "zzz"
    await flushPromises()
    expect(wrapper.findAllComponents(EntityCard)).toHaveLength(0)
    expect(wrapper.find(".empty-state").exists()).toBe(true)
  })
})
