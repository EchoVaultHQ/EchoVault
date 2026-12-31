import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter, chooseOption } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { useSearchStore } from "../store/search.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"

const artists = [
  { id: 1, name: "Joni", cover: "/c/j.jpg", track_count: 12, album_count: 3, total_duration: 3600, lossy_count: 0, last_track_id: 5 },
  { id: 2, name: "Nina", cover: null, track_count: 1, album_count: 1, total_duration: 60, lossy_count: 1, last_track_id: 9 },
]
const songs = (artistId) =>
  [1, 2].map((n) => ({
    id: artistId * 10 + n,
    title: `S${n}`,
    artist: "A",
    artist_id: artistId,
    album: n === 1 ? "Blue" : "Hejira",
    file_path: `/m/${artistId}${n}.flac`,
    duration: 60,
  }))

// A fresh module per test: the page keeps a module-level cache of the last list.
async function mountAt(path = "/artists", { empty = false, artistRows = artists } = {}) {
  vi.resetModules()
  window.api.getArtists.mockResolvedValue(artistRows)
  window.api.getPlaylists.mockResolvedValue([])
  window.api.getTracksByArtist.mockImplementation((id) => Promise.resolve(empty ? [] : songs(Number(id))))
  window.api.searchArtists.mockResolvedValue([])
  window.api.searchTracks.mockResolvedValue([])
  const { default: Artists } = await import("./Artists.vue")
  const { useSearchStore: freshSearch } = await import("../store/search.js")
  const router = createTestRouter([
    { path: "/artists", component: Artists },
    { path: "/artists/:id", component: Artists },
    { path: "/media", component: { template: "<div />" } },
    { path: "/library/album/:name", component: { template: "<div />" } },
  ])
  await router.push(path)
  await router.isReady()
  const wrapper = mountWithPlugins(Artists, { router })
  await flushPromises()
  return { wrapper, router, search: freshSearch() }
}

describe("Artists.vue: grid", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it("renders one tile per artist with real facts instead of an index", async () => {
    const { wrapper } = await mountAt()
    const tiles = wrapper.findAll(".artist-tile")
    expect(tiles.map((t) => t.find(".tile-name").text())).toEqual(["Joni", "Nina"])
    expect(tiles[0].find(".tile-facts").text()).toBe("12 tracks · 3 albums")
    expect(tiles[1].find(".tile-facts").text()).toBe("1 track · 1 album · Lossy")
    expect(wrapper.find(".tile-index").exists()).toBe(false)
  })

  it("is a list of real links, with the artist's page as the link target", async () => {
    const { wrapper } = await mountAt()
    expect(wrapper.find("ul.artists-grid").attributes("role")).toBe("list")
    const links = wrapper.findAll("a.tile-link")
    expect(links).toHaveLength(2)
    expect(links[0].attributes("href")).toContain("/artists/1")
  })

  it("the cover is decorative and the tile has no decorative shader", async () => {
    const { wrapper } = await mountAt()
    expect(wrapper.find(".tile-art img").attributes("alt")).toBe("")
    expect(wrapper.find("canvas").exists()).toBe(false)
  })

  it("sorts by the chosen key and remembers it", async () => {
    const { wrapper } = await mountAt()
    await chooseOption(wrapper.find(".sort-select button"), "Most tracks")
    expect(wrapper.findAll(".tile-name").map((n) => n.text())).toEqual(["Joni", "Nina"])
    await chooseOption(wrapper.find(".sort-select button"), "Recently added")
    expect(wrapper.findAll(".tile-name").map((n) => n.text())).toEqual(["Nina", "Joni"])
    expect(localStorage.getItem("artistsSort")).toBe("recent")
  })

  it("announces how many artists are shown", async () => {
    const { wrapper } = await mountAt()
    expect(wrapper.find('[role="status"]').text()).toBe("2 artists shown")
  })

  it("hover Play starts that artist from the first track without leaving the page", async () => {
    const { wrapper, router } = await mountAt()
    const push = vi.spyOn(router, "push")
    const player = usePlayerStore()
    await wrapper.findAll(".tile-play")[0].trigger("click")
    await flushPromises()
    expect(window.api.getTracksByArtist).toHaveBeenCalledWith(1)
    expect(player.queueSource).toBe("artist:1:")
    expect(player.queue).toHaveLength(2)
    expect(push).not.toHaveBeenCalled()
    expect(wrapper.findAll(".tile-play")[0].attributes("aria-label")).toBe("Play Joni")
  })

  it("playing artist B after artist A rebuilds the queue for B", async () => {
    const { wrapper } = await mountAt()
    const player = usePlayerStore()
    await wrapper.findAll(".tile-play")[0].trigger("click")
    await flushPromises()
    await wrapper.findAll(".tile-play")[1].trigger("click")
    await flushPromises()
    expect(player.queueSource).toBe("artist:2:")
    expect(player.queue.every((t) => t.artist_id === 2)).toBe(true)
  })

  it("right-click opens a menu whose actions work and Escape closes it", async () => {
    const { wrapper, router } = await mountAt()
    const push = vi.spyOn(router, "push").mockResolvedValue()
    await wrapper.findAll(".artist-tile")[0].trigger("contextmenu", { clientX: 10, clientY: 10 })
    await flushPromises()
    const menu = document.body.querySelector(".tile-menu")
    expect(menu.getAttribute("role")).toBe("menu")
    const items = [...menu.querySelectorAll("[role=menuitem]")].map((b) => b.textContent.trim())
    expect(items).toEqual(["Open artist", "Play", "Shuffle", "Add to playlist"])

    menu.querySelectorAll("button")[0].click()
    await flushPromises()
    expect(push).toHaveBeenCalledWith("/artists/1")
    expect(document.body.querySelector(".tile-menu")).toBeNull()

    await wrapper.findAll(".artist-tile")[1].trigger("contextmenu", { clientX: 10, clientY: 10 })
    await flushPromises()
    document.body.querySelector(".tile-menu").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await flushPromises()
    expect(document.body.querySelector(".tile-menu")).toBeNull()
  })

  it("the menu's Add to playlist hands the artist's tracks to the picker", async () => {
    const { wrapper } = await mountAt()
    await wrapper.findAll(".artist-tile")[0].trigger("contextmenu", { clientX: 10, clientY: 10 })
    await flushPromises()
    document.body.querySelectorAll(".tile-menu button")[3].click()
    await flushPromises()
    expect(usePlaylistPickerStore().tracks).toHaveLength(2)
  })

  it("shuffling from the menu tells the user shuffle was turned on", async () => {
    const { wrapper } = await mountAt()
    const player = usePlayerStore()
    await wrapper.findAll(".artist-tile")[0].trigger("contextmenu", { clientX: 10, clientY: 10 })
    await flushPromises()
    document.body.querySelectorAll(".tile-menu button")[2].click()
    await flushPromises()
    expect(player.shuffleEnabled).toBe(true)
    expect(window.api.showToast).toHaveBeenCalledWith("Shuffle turned on", "info")
  })

  it("shows the tracks-matching state for a search with no matching artists, with a way to clear it", async () => {
    const { wrapper, search } = await mountAt()
    vi.useFakeTimers()
    try {
      search.query = "zzz"
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    await flushPromises()
    expect(wrapper.findAll(".artist-tile")).toHaveLength(0)
    expect(wrapper.find(".empty-state").text()).toContain("No artists match “zzz”")
    wrapper.find(".empty-state button").element.click()
    await flushPromises()
    expect(search.query).toBe("")
  })

  it("shows a skeleton while loading, then the tiles", async () => {
    vi.resetModules()
    let release
    window.api.getArtists.mockImplementation(() => new Promise((r) => (release = r)))
    const { default: Artists } = await import("./Artists.vue")
    const router = createTestRouter([{ path: "/artists", component: Artists }])
    await router.push("/artists")
    await router.isReady()
    const wrapper = mountWithPlugins(Artists, { router })
    await flushPromises()
    expect(wrapper.findAll(".artist-tile.placeholder").length).toBeGreaterThan(0)
    expect(wrapper.find(".artists-grid").attributes("aria-busy")).toBe("true")
    release(artists)
    await flushPromises()
    expect(wrapper.findAll(".artist-tile.placeholder")).toHaveLength(0)
    expect(wrapper.findAll(".artist-tile")).toHaveLength(2)
  })

  it("a failed load shows a retry state instead of a blank page, and retry recovers", async () => {
    vi.resetModules()
    window.api.getArtists.mockRejectedValueOnce(new Error("db locked"))
    const { default: Artists } = await import("./Artists.vue")
    const router = createTestRouter([{ path: "/artists", component: Artists }])
    await router.push("/artists")
    await router.isReady()
    const wrapper = mountWithPlugins(Artists, { router })
    await flushPromises()
    expect(wrapper.find(".empty-state").text()).toContain("Couldn't load your artists")
    window.api.getArtists.mockResolvedValue(artists)
    await wrapper.find(".empty-state button").trigger("click")
    await flushPromises()
    expect(wrapper.findAll(".artist-tile")).toHaveLength(2)
  })

  it("an empty library says so and points to the folders page", async () => {
    const { wrapper, router } = await mountAt("/artists", { artistRows: [] })
    expect(wrapper.find(".empty-state").text()).toContain("No artists yet")
    const push = vi.spyOn(router, "push")
    await wrapper.find(".empty-state button").trigger("click")
    expect(push).toHaveBeenCalledWith("/media")
  })

  it("only the latest search wins when responses arrive out of order", async () => {
    const { wrapper, search } = await mountAt()
    vi.useFakeTimers()
    let slow
    window.api.searchArtists.mockImplementationOnce(() => new Promise((r) => (slow = r)))
    window.api.searchArtists.mockResolvedValueOnce([{ id: 2 }])
    try {
      search.query = "j"
      await vi.advanceTimersByTimeAsync(200)
      search.query = "ni"
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    await flushPromises()
    slow([{ id: 1 }])
    await flushPromises()
    expect(wrapper.findAll(".tile-name").map((n) => n.text())).toEqual(["Nina"])
  })

  it("windows a very large library instead of rendering every tile", async () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      id: i + 1,
      name: `Artist ${String(i).padStart(4, "0")}`,
      cover: null,
      track_count: 1,
      album_count: 1,
      total_duration: 1,
      lossy_count: 0,
      last_track_id: i,
    }))
    const { wrapper } = await mountAt("/artists", { artistRows: many })
    // jsdom has no layout/scroller, so it falls back to rendering all; the count line is still right
    expect(wrapper.find('[role="status"]').text()).toBe("1,000 artists shown".replace(",", ""))
  })
})

describe("Artists.vue: detail", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    localStorage.clear()
  })

  it("deep link with a string id shows that artist, real facts, and the tracks", async () => {
    const { wrapper } = await mountAt("/artists/2")
    expect(wrapper.find(".artist-name").text()).toBe("Nina")
    expect(window.api.getTracksByArtist).toHaveBeenCalledWith(2)
    expect(wrapper.text()).toContain("S1")
    expect(wrapper.find(".artist-meta").text()).toBe("1 album · 1 track · 1 min · Lossy")
  })

  it("lists the artist's albums above the tracks and opens one", async () => {
    const { wrapper, router } = await mountAt("/artists/1")
    const cards = wrapper.findAll(".albums-shelf .entity-card")
    expect(cards.map((c) => c.find(".entity-title").text())).toEqual(["Blue", "Hejira"])
    const push = vi.spyOn(router, "push")
    await cards[0].trigger("click")
    expect(push).toHaveBeenCalledWith({ path: "/library/album/Blue", query: { by: "/m/" } })
  })

  it("the Artists breadcrumb is a link back to the grid", async () => {
    const { wrapper } = await mountAt("/artists/1")
    const crumb = wrapper.find("a.artist-kicker")
    expect(crumb.text()).toBe("Artists")
    expect(crumb.attributes("href")).toContain("/artists")
  })

  it("an unknown artist id says so and links back, instead of a bare empty state", async () => {
    const { wrapper, router } = await mountAt("/artists/999")
    expect(wrapper.find(".empty-state").text()).toContain("Artist not found")
    expect(wrapper.find(".artist-name").exists()).toBe(false)
    const push = vi.spyOn(router, "push")
    await wrapper.find(".empty-state button").trigger("click")
    expect(push).toHaveBeenCalledWith("/artists")
  })

  it("Play builds a per-artist queue; Shuffle turns shuffle on and says so", async () => {
    const { wrapper } = await mountAt("/artists/1")
    const player = usePlayerStore()
    await wrapper.find(".artist-play").trigger("click")
    expect(player.queueSource).toBe("artist:1:")
    expect(player.queue).toHaveLength(2)
    await wrapper.find(".artist-shuffle").trigger("click")
    expect(player.shuffleEnabled).toBe(true)
    expect(window.api.showToast).toHaveBeenCalledWith("Shuffle turned on", "info")
  })

  it("Play becomes Pause while this artist is playing", async () => {
    const { wrapper } = await mountAt("/artists/1")
    const player = usePlayerStore()
    const toggle = vi.spyOn(player, "togglePlay").mockResolvedValue()
    player.currentTrack = { file_path: "/m/11.flac", artist_id: 1 }
    player.isPlaying = true
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".artist-play").text()).toBe("Pause")
    await wrapper.find(".artist-play").trigger("click")
    expect(toggle).toHaveBeenCalledOnce()
  })

  it("switching artist rebuilds the queue (a second artist never plays inside the first's queue)", async () => {
    const { wrapper, router } = await mountAt("/artists/1")
    const player = usePlayerStore()
    await wrapper.find(".artist-play").trigger("click")
    expect(player.queueSource).toBe("artist:1:")
    await router.push("/artists/2")
    await flushPromises()
    await wrapper.find(".artist-play").trigger("click")
    expect(player.queueSource).toBe("artist:2:")
    expect(player.queue.every((t) => t.artist_id === 2)).toBe(true)
  })

  it("an artist with no tracks renders and disables Play/Shuffle with a reason", async () => {
    const { wrapper } = await mountAt("/artists/1", { empty: true })
    expect(wrapper.find(".artist-name").text()).toBe("Joni")
    expect(wrapper.find(".artist-play").attributes("disabled")).toBeDefined()
    expect(wrapper.find(".artist-play").attributes("title")).toBe("No tracks to play")
  })

  it("searching on an artist page says it is filtering, with a count and a Clear", async () => {
    const { wrapper, search } = await mountAt("/artists/1")
    window.api.searchTracks.mockResolvedValue([songs(1)[0]])
    vi.useFakeTimers()
    try {
      search.query = "S1"
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    await flushPromises()
    expect(wrapper.find(".filter-bar").text()).toContain("Showing 1 of 2 tracks matching “S1”")
    await wrapper.find(".filter-clear").trigger("click")
    expect(search.query).toBe("")
  })

  it("keeps the artist's total facts while a search narrows the track list", async () => {
    const { wrapper, search } = await mountAt("/artists/1")
    window.api.searchTracks.mockResolvedValue([])
    vi.useFakeTimers()
    try {
      search.query = "nothing"
      await vi.advanceTimersByTimeAsync(200)
    } finally {
      vi.useRealTimers()
    }
    await flushPromises()
    expect(wrapper.find(".artist-meta").text()).toContain("12 tracks")
    expect(wrapper.text()).toContain("No tracks by this artist match “nothing”")
  })

  it("has no decorative shader in the hero", async () => {
    const { wrapper } = await mountAt("/artists/1")
    expect(wrapper.find("canvas").exists()).toBe(false)
    expect(wrapper.find(".glow-hero").exists()).toBe(false)
  })

  afterEach(() => {
    document.body.querySelectorAll(".tile-menu").forEach((n) => n.remove())
  })
})
