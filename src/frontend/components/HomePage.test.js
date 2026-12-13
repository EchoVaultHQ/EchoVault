import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { useProfileStore } from "../store/profile.js"
import { usePlayerStore } from "../store/player.js"
import EntityCard from "./ui/EntityCard.vue"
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
      [23, "Good evening"],
    ])("at hour %s greets with %s", async (hour, expected) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 0, 1, hour))
      const wrapper = await mountHome()
      expect(wrapper.find(".page-title").text()).toBe(expected)
    })

    it("appends the profile username when set", async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 0, 1, 6))
      useProfileStore().username = "royal"
      const wrapper = await mountHome()
      expect(wrapper.find(".page-title").text()).toBe("Good morning, royal")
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
    expect(wrapper.find(".page-meta").text()).toBe("4 tracks · 3 artists · 2 albums")
  })

  describe("shelves", () => {
    it("renders a shelf per data source and hides the empty ones", async () => {
      const wrapper = await mountHome({
        recentlyPlayed: [track(1), track(4)],
        recentlyAdded: [],
        topPlayed: [track(2), track(3)],
      })
      expect(shelf(wrapper, "jump-back-in").findAllComponents(EntityCard)).toHaveLength(1)
      expect(shelf(wrapper, "recently-added").exists()).toBe(false)
      expect(shelf(wrapper, "most-played").findAllComponents(EntityCard)).toHaveLength(2)
    })

    it("does not repeat the banner's track as the first card of its own shelf", async () => {
      const wrapper = await mountHome({ recentlyPlayed: [track(1), track(2)] })
      const titles = shelf(wrapper, "jump-back-in")
        .findAllComponents(EntityCard)
        .map((c) => c.props("title"))
      expect(wrapper.find(".featured-title").text()).toBe("T1")
      expect(titles).toEqual(["T2"])
    })

    it("tolerates the IPC returning nothing", async () => {
      window.api.getRecentlyPlayed.mockResolvedValue(undefined)
      const wrapper = await mountHome()
      expect(shelf(wrapper, "jump-back-in").exists()).toBe(false)
    })

    it("playing a card builds the queue from that shelf, once", async () => {
      const t1 = track(1)
      const t2 = track(2)
      const wrapper = await mountHome({ recentlyAdded: [track(9)], topPlayed: [t1, t2] })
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
      const wrapper = await mountHome({ recentlyAdded: [track(4), track(5)] })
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

    it("labels the banner by where its track came from, not always 'continue listening'", async () => {
      const played = await mountHome({ recentlyPlayed: [track(1)] })
      expect(played.find(".featured-source").text()).toBe("Continue listening")
      const added = await mountHome({ recentlyAdded: [track(2)] })
      expect(added.find(".featured-source").text()).toBe("Recently added")
      const top = await mountHome({ topPlayed: [track(3)] })
      expect(top.find(".featured-source").text()).toBe("Most Played")
    })
  })

  describe("library fidelity facts", () => {
    it("summarises lossless share, listening time, size and enhanceable lossy tracks", async () => {
      const wrapper = await mountHome({
        tracks: [
          track(1, { file_path: "/m/1.flac", duration: 1800, file_size: 5e8 }),
          track(2, { file_path: "/m/2.flac", duration: 1800, file_size: 5e8 }),
          track(3, { file_path: "/m/3.mp3", duration: 1800, file_size: 1e7 }),
          track(4, { file_path: "/m/4.mp3", duration: 1800, file_size: 1e7, isEnhanced: 1 }),
        ],
      })
      const text = wrapper.find(".facts").text()
      expect(text).toContain("50%")
      expect(text).toContain("2 of 4 tracks")
      expect(text).toContain("2 h")
      expect(text).toContain("1 GB")
      expect(wrapper.find(".fact-link").text()).toContain("1")
    })

    it("hides the enhanceable link when there is nothing lossy to enhance", async () => {
      const wrapper = await mountHome({ tracks: [track(1, { duration: 60, file_size: 1e6 })] })
      expect(wrapper.find(".fact-link").exists()).toBe(false)
    })
  })

  describe("loading, failure and queue replacement", () => {
    it("shows skeletons until the data has loaded, never the empty state", async () => {
      let release
      window.api.getFolders.mockReturnValue(new Promise((r) => (release = r)))
      const wrapper = mountWithPlugins(HomePage, {})
      await flushPromises()
      expect(wrapper.find(".home-loading").exists()).toBe(true)
      expect(wrapper.find(".empty-state").exists()).toBe(false)
      release([{ id: 1, path: "/music" }])
      await flushPromises()
      expect(wrapper.find(".home-loading").exists()).toBe(false)
    })

    it("shows a retry row when a query fails, and recovers on retry", async () => {
      window.api.getTopPlayedTracks.mockRejectedValueOnce(new Error("db"))
      const wrapper = await mountHome({ recentlyAdded: [track(1)] })
      expect(wrapper.find(".load-error").exists()).toBe(true)
      await wrapper.find(".load-error button").trigger("click")
      await flushPromises()
      expect(wrapper.find(".load-error").exists()).toBe(false)
    })

    it("offers Undo when playing a shelf replaces an existing queue", async () => {
      const wrapper = await mountHome({ recentlyAdded: [track(4), track(5)] })
      const player = usePlayerStore()
      const previous = [{ id: 99, title: "old", file_path: "/m/99.flac" }]
      player.queue = previous
      player.queueSource = "all"
      const events = []
      const listener = (e) => events.push(e.detail)
      document.addEventListener("show-toast", listener)
      shelf(wrapper, "recently-added").findAllComponents(EntityCard)[0].vm.$emit("play")
      document.removeEventListener("show-toast", listener)
      expect(events[0].message).toBe("Queue replaced")
      expect(player.queueSource).toBe("home-recently-added")
      events[0].action.handler()
      expect(player.queue).toEqual(previous)
      expect(player.queueSource).toBe("all")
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
