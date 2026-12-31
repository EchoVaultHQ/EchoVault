import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { useSearchStore } from "../store/search.js"
import { useAppleStore } from "../store/apple.js"
import { usePlayerStore } from "../store/player.js"
import AppleTrackList from "./AppleTrackList.vue"
import TrackList from "./TrackList.vue"
import Skeleton from "./ui/Skeleton.vue"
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
  beforeEach(() => {
    vi.clearAllMocks()
    delete window.api.apple
  })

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

const songs = (prefix, n) =>
  Array.from({ length: n }, (_, i) => ({ apple_id: `${prefix}${i}`, title: `${prefix} song ${i}`, artist: "B" }))
const apple = (over = {}) => ({ songs: [], albums: [], artists: [], playlists: [], ...over })
const none = { tracks: [], artists: [], playlists: [] }
const deferred = () => {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

function connect(search, signedIn = true) {
  window.api.apple = {
    getStatus: vi.fn().mockResolvedValue({ signedIn }),
    onSetupProgress: vi.fn(() => () => {}),
    onAuthState: vi.fn(() => () => {}),
    search,
  }
}

describe("SearchResults.vue with Apple Music", () => {
  beforeEach(() => vi.clearAllMocks())
  const appleRows = (w) => w.findComponent(AppleTrackList).props("tracks")

  it("never calls Apple when not connected", async () => {
    connect(vi.fn(), false)
    const w = await mountSearch("a", { ...none, tracks: [track] })
    expect(window.api.apple.search).not.toHaveBeenCalled()
    expect(w.text()).not.toContain("In your library")
  })

  it("shows local results while Apple is pending", async () => {
    connect(vi.fn(() => new Promise(() => {})))
    const w = await mountSearch("a", { ...none, tracks: [track] })
    expect(w.text()).toContain("Hey")
    expect(w.text()).toContain("In your library")
    expect(w.findComponent(Skeleton).exists()).toBe(true)
  })

  it("shows 5 Apple songs until show all", async () => {
    connect(vi.fn().mockResolvedValue(apple({ songs: songs("x", 8) })))
    const w = await mountSearch("a", none)
    expect(appleRows(w)).toHaveLength(5)
    await w.find(".show-all").trigger("click")
    expect(appleRows(w)).toHaveLength(8)
  })

  it("drops a late answer for an old query", async () => {
    const a = deferred()
    const b = deferred()
    connect(vi.fn((q) => (q === "a" ? a.promise : b.promise)))
    const w = await mountSearch("a", none)
    useSearchStore().query = "b"
    await flushPromises()
    b.resolve(apple({ songs: songs("new", 1) }))
    await flushPromises()
    a.resolve(apple({ songs: songs("old", 1) }))
    await flushPromises()
    expect(appleRows(w).map((s) => s.title)).toEqual(["new song 0"])
  })

  it("searches Apple once status arrives", async () => {
    connect(vi.fn().mockResolvedValue(apple()))
    await mountSearch("abc", none)
    expect(window.api.apple.search).toHaveBeenCalledWith("abc")
  })

  it("clears Apple results on sign out", async () => {
    connect(vi.fn().mockResolvedValue(apple({ songs: songs("x", 2) })))
    const w = await mountSearch("a", { ...none, tracks: [track] })
    useAppleStore().signedIn = false
    await flushPromises()
    expect(w.findComponent(AppleTrackList).exists()).toBe(false)
  })

  it("keeps local results when Apple fails", async () => {
    connect(vi.fn().mockRejectedValue(new Error("boom")))
    const w = await mountSearch("a", { ...none, tracks: [track] })
    expect(w.text()).toContain("Hey")
    expect(w.text()).toContain("Apple Music search failed")
    await w.find(".apple-failed button").trigger("click")
    expect(window.api.apple.search).toHaveBeenCalledTimes(2)
  })

  it("is not 'no results' while Apple is pending", async () => {
    connect(vi.fn(() => new Promise(() => {})))
    const w = await mountSearch("a", none)
    expect(w.text()).not.toContain("No results found")
  })

  it("hands an Apple album over to the Apple page", async () => {
    connect(vi.fn().mockResolvedValue(apple({ albums: [{ id: "al.1", type: "albums", name: "Blue" }] })))
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const w = await mountSearch("a", none, router)
    w.findComponent(EntityCard).vm.$emit("open")
    expect(useAppleStore().pendingCard.id).toBe("al.1")
    expect(push).toHaveBeenCalledWith("/apple")
  })

  it("replaces the queue with local results after an Apple play", async () => {
    connect(vi.fn().mockResolvedValue(apple({ songs: songs("x", 2) })))
    const w = await mountSearch("a", { ...none, tracks: [track] })
    const player = usePlayerStore()
    w.findComponent(AppleTrackList).vm.$emit("play", 1)
    await flushPromises()
    expect(player.queue.map((s) => s.title)).toEqual(["x song 0", "x song 1"])
    w.findComponent(TrackList).vm.$emit("select", w.findComponent(TrackList).props("tracks")[0])
    await flushPromises()
    expect(player.queue.map((s) => s.file_path)).toEqual(["/m/1.flac"])
  })
})

describe("SearchResults.vue polish", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete window.api.apple
  })

  it("keeps show all and scroll when coming back", async () => {
    connect(vi.fn().mockResolvedValue(apple({ songs: songs("x", 8) })))
    window.api.searchAll.mockResolvedValue(none)
    window.api.getPlaylists.mockResolvedValue([])
    setActivePinia(createPinia())
    useSearchStore().query = "a"
    const area = document.body.appendChild(document.createElement("div"))
    area.className = "content-area"
    Object.defineProperty(area, "scrollTop", { value: 0, writable: true })
    const router = createTestRouter([
      { path: "/search", component: SearchResults },
      { path: "/apple", component: { template: "<div/>" } },
    ])
    router.push("/search")
    await router.isReady()
    const App = { template: '<router-view v-slot="{ Component }"><KeepAlive include="SearchResults"><component :is="Component" /></KeepAlive></router-view>' }
    const w = mountWithPlugins(App, { router })
    await flushPromises()
    await w.find(".show-all").trigger("click")
    area.scrollTop = 300
    await router.push("/apple")
    area.scrollTop = 0
    await router.push("/search")
    await new Promise((r) => setTimeout(r, 50))
    expect(area.scrollTop).toBe(300)
    expect(w.findComponent(AppleTrackList).props("tracks")).toHaveLength(8)
    expect(window.api.apple.search).toHaveBeenCalledTimes(1)
    area.remove()
  })

  it("plays an Apple playlist from its card, all pages", async () => {
    connect(vi.fn().mockResolvedValue(apple({ playlists: [{ id: "pl.1", type: "playlists", name: "Mix" }] })))
    window.api.apple.getPlaylist = vi.fn().mockResolvedValue({ tracks: songs("p", 1), next: "n2", coverUrl: "c" })
    window.api.apple.getPlaylistPage = vi.fn().mockResolvedValue({ tracks: songs("q", 1), next: null })
    const w = await mountSearch("a", none)
    w.findComponent(EntityCard).vm.$emit("play")
    await flushPromises()
    expect(usePlayerStore().queue.map((s) => s.title)).toEqual(["p song 0", "q song 0"])
  })

  it("lists albums from your own files whose name matches", async () => {
    const router = createTestRouter()
    const push = vi.spyOn(router, "push")
    const w = await mountSearch("blue", {
      ...none,
      tracks: [
        { ...track, album: "Blue Train" },
        { ...track, id: 2, file_path: "/m/2.flac", album: "Blue Train" },
        { ...track, id: 3, file_path: "/m/3.flac", album: "Other" },
      ],
    }, router)
    const cards = w.findAllComponents(EntityCard)
    expect(cards.map((c) => c.props("title"))).toEqual(["Blue Train"])
    cards[0].vm.$emit("open")
    expect(push).toHaveBeenCalledWith({ path: "/library/album/Blue%20Train", query: { by: "/m/" } })
  })
})

describe("SearchResults.vue YouTube Music", () => {
  const song = (id) => ({ file_path: `youtube://${id}`, source: "youtube", video_id: id, title: `Tube ${id}`, artist: "A", album: "Al", duration: 61 })
  const none = { tracks: [], artists: [], playlists: [] }
  const seven = [..."abcdefg"].map(song)

  beforeEach(() => {
    vi.clearAllMocks()
    delete window.api.apple
    window.api.youtube = { search: vi.fn(async () => ({ ok: true, tracks: seven })) }
  })
  afterEach(() => delete window.api.youtube)

  it("lists YouTube songs beside the library, signed in or not", async () => {
    const w = await mountSearch("hey", { tracks: [track], artists: [], playlists: [] })
    expect(window.api.youtube.search).toHaveBeenCalledWith("hey")
    expect(w.text()).toContain("In your library")
    expect(w.text()).toContain("YouTube Music")
    expect(w.findAll(".yt-row")).toHaveLength(5)
    await w.findAll("button").find((b) => b.text() === "Show all").trigger("click")
    expect(w.findAll(".yt-row")).toHaveLength(7)
  })

  it("plays from the clicked result", async () => {
    const w = await mountSearch("hey", none)
    const play = vi.spyOn(usePlayerStore(), "playQueue").mockResolvedValue()
    await w.findAll(".yt-row")[2].trigger("click")
    expect(play).toHaveBeenCalledWith(seven, 2)
  })

  it("shows a failure with a retry, not 'no results'", async () => {
    window.api.youtube.search.mockResolvedValueOnce({ ok: false, error: "unreachable" })
    const w = await mountSearch("hey", none)
    expect(w.find('[role="alert"]').text()).toContain("Couldn't reach YouTube Music")
    expect(w.text()).not.toContain("No results")
    await w.findAll("button").find((b) => b.text() === "Try again").trigger("click")
    await flushPromises()
    expect(w.findAll(".yt-row")).toHaveLength(5)
  })

  it("ignores a late reply to an older query", async () => {
    let late
    window.api.youtube.search.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    const w = await mountSearch("old", none)
    useSearchStore().query = "new"
    await flushPromises()
    late({ ok: true, tracks: [song("z")] })
    await flushPromises()
    expect(w.text()).not.toContain("Tube z")
    expect(w.findAll(".yt-row")).toHaveLength(5)
  })
})

describe("SearchResults.vue YouTube albums and artists", () => {
  it("shows them under the songs and opens the artist", async () => {
    setActivePinia(createPinia())
    window.api.youtube = {
      search: vi.fn(async () => ({ ok: true, tracks: [] })),
      searchOthers: vi.fn(async () => ({ ok: true, data: { albums: [{ kind: "album", id: "MPRE1", title: "YT Album", cover: "" }], artists: [{ kind: "artist", id: "UC1", title: "YT Artist", cover: "" }] } })),
    }
    useSearchStore().setQuery("abc")
    const router = createTestRouter()
    const wrapper = mountWithPlugins(SearchResults, { router })
    await flushPromises()
    expect(wrapper.text()).toContain("YT Album")
    await wrapper.findAll(".entity-card").find((c) => c.text().includes("YT Artist")).trigger("click")
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe("/youtube?artist=UC1")
    delete window.api.youtube
  })
})
