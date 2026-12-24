import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"

vi.mock("../utils/palette.js", async (orig) => ({ ...(await orig()), extractPalette: vi.fn() }))
import { extractPalette } from "../utils/palette.js"
import AlbumPage from "./AlbumPage.vue"

const tr = (id, album, extra = {}) => ({
  id,
  title: `Song ${id}`,
  artist: "Joni",
  album,
  duration: 100,
  file_path: `/m/${id}.flac`,
  cover: `/covers/${album}.jpg`,
  ...extra,
})

async function mountAlbum(name, tracks) {
  window.api.getTracks.mockResolvedValue(tracks)
  window.api.getPlaylists.mockResolvedValue([])
  const router = createTestRouter([{ path: "/library/album/:name", component: AlbumPage }])
  await router.push(`/library/album/${encodeURIComponent(name)}`)
  await router.isReady()
  const wrapper = mountWithPlugins(AlbumPage, { router })
  await flushPromises()
  return wrapper
}

describe("AlbumPage", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    extractPalette.mockResolvedValue(null)
  })

  it("shows only the album's tracks with title, artist, count and total length", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue"), tr(2, "Blue"), tr(3, "Other")])
    expect(w.find(".album-title").text()).toBe("Blue")
    expect(w.find(".album-artist").text()).toBe("Joni")
    expect(w.find(".album-meta").text()).toContain("2 tracks")
    expect(w.text()).not.toContain("Song 3")
  })

  it("shows the format badge of the first track", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue")])
    expect(w.find(".format-badge").exists()).toBe(true)
  })

  it("Play queues the whole album from the start", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue"), tr(2, "Blue")])
    const player = usePlayerStore()
    await w.find(".album-play").trigger("click")
    expect(player.queueSource).toBe("library-album-Blue")
    expect(player.queue.map((q) => q.id)).toEqual([1, 2])
    expect(player.currentIndex).toBe(0)
  })

  it("Shuffle turns shuffle on and queues the album", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue"), tr(2, "Blue")])
    const player = usePlayerStore()
    await w.find(".album-shuffle").trigger("click")
    expect(player.shuffleEnabled).toBe(true)
    expect(player.queueSource).toBe("library-album-Blue")
  })

  it("leaves the back button to the top bar", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue")])
    expect(w.find(".album-back").exists()).toBe(false)
  })

  it("shows an empty state for an unknown album", async () => {
    const w = await mountAlbum("Nope", [tr(1, "Blue")])
    expect(w.find(".empty-state").exists()).toBe(true)
    expect(w.find(".album-title").exists()).toBe(false)
  })

  it("round-trips album names containing %, # and /", async () => {
    const name = "100% #1 / Greatest"
    const w = await mountAlbum(name, [tr(1, name)])
    expect(w.find(".album-title").text()).toBe(name)
    expect(w.find(".album-meta").text()).toContain("1 tracks")
  })

  it("tints the header from the cover palette", async () => {
    extractPalette.mockResolvedValue({ vibrant: { r: 200, g: 30, b: 30 }, muted: {}, dark: {}, avg: {} })
    const w = await mountAlbum("Blue", [tr(1, "Blue")])
    expect(w.find(".album-hero").attributes("style")).toContain("200, 30, 30")
  })

  it("falls back to no tint when the palette is null", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue")])
    expect(w.find(".album-hero").attributes("style") || "").not.toContain("200, 30, 30")
    expect(w.find(".album-title").exists()).toBe(true)
  })

  it("works for tracks that have no cover", async () => {
    const w = await mountAlbum("Blue", [tr(1, "Blue", { cover: null })])
    expect(w.find(".album-title").text()).toBe("Blue")
    expect(extractPalette).not.toHaveBeenCalled()
  })
})
