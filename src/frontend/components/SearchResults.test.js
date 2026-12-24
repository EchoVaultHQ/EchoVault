import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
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
