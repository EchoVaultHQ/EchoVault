import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { useProfileStore } from "../store/profile.js"
import { usePlayerStore } from "../store/player.js"
import EntityCard from "./ui/EntityCard.vue"
vi.mock("../utils/palette.js", async (orig) => ({ ...(await orig()), extractPalette: vi.fn(() => Promise.resolve(null)) }))
import { extractPalette } from "../utils/palette.js"
import HomePage from "./HomePage.vue"

const track = (id, extra = {}) => ({ id, title: `T${id}`, artist: "A", file_path: `/m/${id}.flac`, ...extra })

async function mountHome({
  tracks = [],
  artists = [],
  folders = [{ id: 1, path: "/music" }],
  topPlayed = [],
  recentlyPlayed = [],
  recentlyAdded = [],
  router,
} = {}) {
  window.api.getTracks.mockResolvedValue(tracks)
  window.api.getArtists.mockResolvedValue(artists)
  window.api.getFolders.mockResolvedValue(folders)
  window.api.getTopPlayedTracks.mockResolvedValue(topPlayed)
  window.api.getRecentlyPlayed.mockResolvedValue(recentlyPlayed)
  window.api.getRecentTracks.mockResolvedValue(recentlyAdded)
  const wrapper = mountWithPlugins(HomePage, router ? { router } : {})
  await flushPromises()
  return wrapper
}

const shelf = (wrapper, name) => wrapper.find(`[data-shelf="${name}"]`)

describe("HomePage.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe("greeting", () => {
    it.each([
      [6, "Good morning"],
      [14, "Good afternoon"],
      [19, "Good evening"],
      [23, "Good night"],
    ])("at hour %s greets with %s", async (hour, expected) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 0, 1, hour))
      const wrapper = await mountHome()
      expect(wrapper.find(".greeting-text").text()).toBe(expected)
    })

    it("appends the profile username when set", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 0, 1, 6))
      useProfileStore().username = "royal"
      const wrapper = await mountHome()
      expect(wrapper.find(".greeting-text").text()).toBe("Good morning, royal")
    })
  })

  it("no longer renders the now-playing hero", async () => {
    const wrapper = await mountHome()
    expect(wrapper.find(".now-playing-hero").exists()).toBe(false)
  })

  it("shows the empty-library state and no shelves when there are no folders", async () => {
    const wrapper = await mountHome({ folders: [], topPlayed: [track(1)] })
    expect(wrapper.find(".empty-state").exists()).toBe(true)
    expect(wrapper.find(".shelf").exists()).toBe(false)
  })

  it("dedups album counts in the stats line, ignoring tracks with no album", async () => {
    const wrapper = await mountHome({
      tracks: [track(1, { album: "A" }), track(2, { album: "A" }), track(3, { album: "B" }), track(4, { album: null })],
      artists: [{ id: 1 }, { id: 2 }, { id: 3 }],
    })
    const stats = wrapper.find(".library-stats").text()
    expect(stats).toContain("4 tracks")
    expect(stats).toContain("3 Artists")
    expect(stats).toContain("2 Albums")
  })

  describe("shelves", () => {
    it("renders a shelf per data source and hides the empty ones", async () => {
      const wrapper = await mountHome({
        recentlyPlayed: [track(1)],
        recentlyAdded: [],
        topPlayed: [track(2), track(3)],
      })
      expect(shelf(wrapper, "jump-back-in").exists()).toBe(true)
      expect(shelf(wrapper, "recently-added").exists()).toBe(false)
      expect(shelf(wrapper, "most-played").findAllComponents(EntityCard)).toHaveLength(2)
    })

    it("tolerates the IPC returning nothing", async () => {
      window.api.getRecentlyPlayed.mockResolvedValue(undefined)
      const wrapper = await mountHome()
      expect(shelf(wrapper, "jump-back-in").exists()).toBe(false)
    })

    it("playing a card builds the queue from that shelf, once", async () => {
      const t1 = track(1)
      const t2 = track(2)
      const wrapper = await mountHome({ topPlayed: [t1, t2] })
      const player = usePlayerStore()
      const clearSpy = vi.spyOn(player, "clearQueue")
      const cards = shelf(wrapper, "most-played").findAllComponents(EntityCard)

      cards[0].vm.$emit("play")
      expect(clearSpy).toHaveBeenCalledOnce()
      expect(player.queueSource).toBe("home-most-played")
      expect(player.queue.map((q) => q.id)).toEqual([1, 2])
      expect(player.currentIndex).toBe(0)

      cards[1].vm.$emit("play")
      expect(clearSpy).toHaveBeenCalledOnce()
      expect(player.currentIndex).toBe(1)
    })

    it("opening a track card plays it too", async () => {
      const wrapper = await mountHome({ recentlyAdded: [track(5)] })
      const player = usePlayerStore()
      shelf(wrapper, "recently-added").findComponent(EntityCard).vm.$emit("open")
      expect(player.queueSource).toBe("home-recently-added")
    })
  })

  describe("featured banner", () => {
    it("features the first jump-back-in track and plays that shelf from it", async () => {
      const wrapper = await mountHome({ recentlyPlayed: [track(7), track(8)], recentlyAdded: [track(9)] })
      expect(wrapper.find(".featured-title").text()).toBe("T7")
      await wrapper.find(".featured-play").trigger("click")
      const player = usePlayerStore()
      expect(player.queueSource).toBe("home-jump-back-in")
      expect(player.currentIndex).toBe(0)
    })

    it("falls back to the next non-empty shelf", async () => {
      const wrapper = await mountHome({ recentlyAdded: [track(9)], topPlayed: [track(2)] })
      expect(wrapper.find(".featured-title").text()).toBe("T9")
    })

    it("is not rendered when there is nothing to feature", async () => {
      const wrapper = await mountHome()
      expect(wrapper.find(".featured").exists()).toBe(false)
    })

    it("is not rendered for an empty library even if shelves have data", async () => {
      const wrapper = await mountHome({ folders: [], recentlyPlayed: [track(1)] })
      expect(wrapper.find(".featured").exists()).toBe(false)
    })

    it("tints from the cover palette and tolerates a missing palette", async () => {
      extractPalette.mockResolvedValueOnce({ vibrant: { r: 10, g: 200, b: 30 }, muted: {}, dark: {}, avg: {} })
      const wrapper = await mountHome({ recentlyPlayed: [track(1, { cover: "/c/1.jpg" })] })
      await flushPromises()
      expect(wrapper.find(".featured").attributes("style")).toContain("10, 200, 30")
      const plain = await mountHome({ recentlyPlayed: [track(2, { cover: "/c/2.jpg" })] })
      expect(plain.find(".featured").attributes("style") || "").not.toContain("10, 200, 30")
    })
  })

  describe("playlists shelf", () => {
    it("always offers Liked first and routes to /playlists/liked", async () => {
      const router = createTestRouter()
      const push = vi.spyOn(router, "push")
      const wrapper = await mountHome({ router })
      const cards = shelf(wrapper, "playlists").findAllComponents(EntityCard)
      cards[0].vm.$emit("open")
      expect(push).toHaveBeenCalledWith("/playlists/liked")
    })

    it("routes a playlist card to /playlists/:id", async () => {
      const router = createTestRouter()
      const push = vi.spyOn(router, "push")
      const wrapper = await mountHome({ router })
      usePlaylistsStore().playlists = [{ id: 42, name: "Roadtrip", track_count: 3 }]
      await flushPromises()
      const cards = shelf(wrapper, "playlists").findAllComponents(EntityCard)
      cards[1].vm.$emit("open")
      expect(push).toHaveBeenCalledWith("/playlists/42")
    })
  })
})
