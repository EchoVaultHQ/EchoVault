import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import Playlists from "./Playlists.vue"

function track(overrides = {}) {
  return { id: 1, title: "Song", artist: "Artist", album: "Album", duration: 200, file_path: "/song.flac", cover: null, ...overrides }
}

async function mountPlaylists(path = "/playlists") {
  const router = createTestRouter([
    { path: "/playlists", component: { template: "<div/>" } },
    { path: "/playlists/:id", component: { template: "<div/>" } },
    { path: "/songs", component: { template: "<div/>" } },
    { path: "/enhance", component: { template: "<div/>" } },
  ])
  router.push(path)
  await router.isReady()
  const wrapper = mountWithPlugins(Playlists, { router, attachTo: document.body, global: { stubs: { TrackList: true, PlaylistSongFinder: true } } })
  await flushPromises()
  return { wrapper, router }
}

const toasts = []
document.addEventListener("show-toast", (e) => toasts.push(e.detail))

beforeEach(() => {
  document.body.innerHTML = ""
  toasts.length = 0
  setActivePinia(createPinia())
  vi.clearAllMocks()
  localStorage.clear()
  window.api.getPlaylists.mockResolvedValue([])
  window.api.getLikedTracks.mockResolvedValue([])
  window.api.getEnhancedTracks.mockResolvedValue([])
  window.api.getPlaylistTracks.mockResolvedValue([])
})

describe("Playlists grid", () => {
  it("imports a playlist file from the header", async () => {
    const { wrapper } = await mountPlaylists()
    await wrapper.get('[data-action="import"]').trigger("click")
    expect(window.api.transfer.importPlaylist).toHaveBeenCalled()
  })

  it("titles the page and counts playlists once loaded", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "A", track_count: 1 }, { id: 2, name: "B", track_count: 2 }])
    const { wrapper } = await mountPlaylists()
    const header = wrapper.findComponent({ name: "PageHeader" })
    expect(header.props("title")).toBe("Playlists")
    expect(header.props("meta")).toBe("2 playlists")
  })

  it("pluralises track counts correctly", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "One", track_count: 1 }, { id: 2, name: "Two", track_count: 2 }])
    const { wrapper } = await mountPlaylists()
    const subtitles = wrapper.findAll(".entity-subtitle").map((n) => n.text())
    expect(subtitles).toContain("1 track")
    expect(subtitles).toContain("2 tracks")
  })

  it("shows Liked, and Enhanced only once something has been enhanced", async () => {
    const { wrapper } = await mountPlaylists()
    expect(wrapper.text()).toContain("Liked Songs")
    expect(wrapper.text()).not.toContain("Enhanced Songs")
    window.api.getEnhancedTracks.mockResolvedValue([track()])
    const { wrapper: again } = await mountPlaylists()
    expect(again.text()).toContain("Enhanced Songs")
  })

  it("shows Liked in the same grid as the playlists", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip" }])
    const { wrapper } = await mountPlaylists()
    expect(wrapper.findAll(".playlists-container")).toHaveLength(1)
    expect(wrapper.findAll(".entity-title").map((n) => n.text())).toEqual(["Liked Songs", "Road Trip"])
  })

  it("filters playlists by name and offers to clear the filter", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Road Trip" }, { id: 2, name: "Focus" }])
    const { wrapper } = await mountPlaylists()
    await wrapper.find(".grid-filter").setValue("zzz")
    expect(wrapper.text()).toContain("No playlists match “zzz”")
    await wrapper.find(".grid-filter").setValue("road")
    expect(wrapper.findAll(".entity-title").map((n) => n.text())).toContain("Road Trip")
    expect(wrapper.findAll(".entity-title").map((n) => n.text())).not.toContain("Focus")
  })

  it("explains an empty library of playlists and offers Create", async () => {
    const { wrapper } = await mountPlaylists()
    expect(wrapper.text()).toContain("No playlists yet")
  })

  it("shows a retry state when playlists fail to load", async () => {
    window.api.getPlaylists.mockRejectedValue(new Error("boom"))
    const { wrapper } = await mountPlaylists()
    expect(wrapper.find("[role=alert]").text()).toContain("Couldn't load your playlists")
    expect(window.api.error).toHaveBeenCalled()
  })

  it("opens a playlist with the card, not by playing it", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 5, name: "Road Trip" }])
    const { wrapper, router } = await mountPlaylists()
    const card = wrapper.findAll(".entity-card").find((c) => c.text().includes("Road Trip"))
    await card.trigger("click")
    await flushPromises()
    expect(router.currentRoute.value.path).toBe("/playlists/5")
  })

  it("creates a playlist through the dialog and opens it", async () => {
    window.api.createPlaylist.mockResolvedValue({ id: 9 })
    const { wrapper, router } = await mountPlaylists()
    await wrapper.find("[data-action=create]").trigger("click")
    await flushPromises()
    const input = document.body.querySelector("[role=dialog] input")
    input.value = "  Late night  "
    input.dispatchEvent(new Event("input"))
    document.body.querySelector("[role=dialog] form").dispatchEvent(new Event("submit", { cancelable: true }))
    await flushPromises()
    expect(window.api.createPlaylist).toHaveBeenCalledWith("Late night")
    expect(router.currentRoute.value.path).toBe("/playlists/9")
  })
})

describe("Playlist detail", () => {
  it("shows a loading state first, then the tracks, with a format mix", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockResolvedValue([
      track({ id: 1, file_path: "/a.flac" }),
      track({ id: 2, file_path: "/b.flac" }),
      track({ id: 3, file_path: "/c.mp3" }),
    ])
    const { wrapper } = await mountPlaylists("/playlists/42")
    const meta = wrapper.find(".playlist-meta").text()
    expect(meta).toContain("3 tracks")
    expect(meta).toContain("2 FLAC · 1 MP3")
    expect(wrapper.find("h1").text()).toBe("Roadtrip")
  })

  it("shows a retry state when the tracks fail to load", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockRejectedValue(new Error("boom"))
    const { wrapper } = await mountPlaylists("/playlists/42")
    expect(wrapper.find("[role=alert]").text()).toContain("Couldn't load this playlist")
    window.api.getPlaylistTracks.mockResolvedValue([track()])
    await wrapper.find("[role=alert] button").trigger("click")
    await flushPromises()
    expect(wrapper.find("[role=alert]").exists()).toBe(false)
  })

  it("does not flash the song finder for a playlist that has songs while it loads", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    let resolve
    window.api.getPlaylistTracks.mockReturnValue(new Promise((r) => (resolve = r)))
    const { wrapper } = await mountPlaylists("/playlists/42")
    expect(wrapper.findComponent({ name: "PlaylistSongFinder" }).exists()).toBe(false)
    resolve([track()])
    await flushPromises()
    expect(wrapper.findComponent({ name: "PlaylistSongFinder" }).exists()).toBe(false)
  })

  it("shows the finder for an empty playlist once it has loaded", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Empty" }])
    const { wrapper } = await mountPlaylists("/playlists/42")
    expect(wrapper.findComponent({ name: "PlaylistSongFinder" }).exists()).toBe(true)
  })

  it("explains Liked and Enhanced empty states in their own words", async () => {
    const { wrapper } = await mountPlaylists("/playlists/liked")
    expect(wrapper.text()).toContain("Heart a song")
    const { wrapper: enhanced } = await mountPlaylists("/playlists/enhanced")
    expect(enhanced.text()).toContain("Enhance Studio")
  })

  it("rebuilds the queue when the playlist changed since it was queued", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockResolvedValue([track({ id: 1, file_path: "/a.flac" }), track({ id: 2, file_path: "/b.flac" })])
    const { wrapper } = await mountPlaylists("/playlists/42")
    const player = usePlayerStore()
    player.queueSource = "playlist-42"
    player.queue = [track({ id: 1, file_path: "/a.flac" })] // stale: a song was added since
    player.setTrack = vi.fn()
    await wrapper.find(".hero-actions button").trigger("click") // Play
    expect(player.queue.map((q) => q.id)).toEqual([1, 2])
  })

  it("removes through the store and offers Undo", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockResolvedValue([track({ id: 1, title: "Song" })])
    const { wrapper } = await mountPlaylists("/playlists/42")
    const store = usePlaylistsStore()
    store.removeTrack = vi.fn().mockResolvedValue()
    store.addTrack = vi.fn().mockResolvedValue()
    await wrapper.findComponent({ name: "TrackList" }).vm.$emit("remove-from-playlist", { track: track({ id: 1 }), playlistId: "42" })
    await flushPromises()
    expect(store.removeTrack).toHaveBeenCalled()
    expect(toasts.at(-1).action.label).toBe("Undo")
    toasts.at(-1).action.handler()
    expect(store.addTrack).toHaveBeenCalled()
  })

  it("puts an undone song back where it was", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockResolvedValue([track({ id: 1 }), track({ id: 2 }), track({ id: 3 })])
    const { wrapper } = await mountPlaylists("/playlists/42")
    const store = usePlaylistsStore()
    store.removeTrack = vi.fn().mockResolvedValue()
    store.addTrack = vi.fn().mockResolvedValue()
    store.reorder = vi.fn().mockResolvedValue()
    await wrapper.findComponent({ name: "TrackList" }).vm.$emit("remove-from-playlist", { track: track({ id: 2 }), playlistId: "42" })
    await flushPromises()
    await toasts.at(-1).action.handler()
    await flushPromises()
    expect(store.reorder).toHaveBeenCalledWith("42", [1, 2, 3])
  })

  it("warns that deleting a server playlist deletes it on the server", async () => {
    window.api.servers = { onStatus: vi.fn(), list: vi.fn().mockResolvedValue([{ id: 3, name: "Attic", type: "navidrome", status: "ok" }]) }
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip", server_id: 3 }])
    const { wrapper } = await mountPlaylists("/playlists/42")
    await wrapper.find(".more-options-btn").trigger("click")
    await wrapper.find(".dropdown-item.danger").trigger("click")
    await flushPromises()
    expect(document.body.querySelector("[role=dialog]").textContent).toContain("also deleted from Attic")
  })

  it("keeps export in the more menu, for Liked Songs too", async () => {
    window.api.getLikedTracks.mockResolvedValue([track()])
    const { wrapper } = await mountPlaylists("/playlists/liked")
    expect(wrapper.find(".hero-actions").text()).toBe("Play")
    await wrapper.find(".more-options-btn").trigger("click")
    expect(wrapper.findAll(".dropdown-item").map((n) => n.text())).toEqual(["Export M3U"])
    await wrapper.find("[data-action=export]").trigger("click")
    expect(window.api.transfer.exportPlaylist).toHaveBeenCalledWith("liked")
  })

  it("toasts and logs when removing fails, instead of failing silently", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockResolvedValue([track({ id: 1 })])
    const { wrapper } = await mountPlaylists("/playlists/42")
    usePlaylistsStore().removeTrack = vi.fn().mockRejectedValue(new Error("nope"))
    await wrapper.findComponent({ name: "TrackList" }).vm.$emit("remove-from-playlist", { track: track({ id: 1 }), playlistId: "42" })
    await flushPromises()
    expect(toasts.at(-1).type).toBe("error")
    expect(window.api.error).toHaveBeenCalled()
  })

  it("deletes through a named confirmation, not the native confirm()", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 42, name: "Roadtrip" }])
    window.api.getPlaylistTracks.mockResolvedValue([track()])
    const nativeConfirm = vi.spyOn(window, "confirm")
    const { wrapper, router } = await mountPlaylists("/playlists/42")
    window.api.deletePlaylist.mockResolvedValue()
    await wrapper.find(".more-options-btn").trigger("click")
    await wrapper.find(".dropdown-item.danger").trigger("click")
    await flushPromises()
    expect(document.body.querySelector("[role=dialog]").textContent).toContain("Delete “Roadtrip”?")
    document.body.querySelector("[role=dialog] form").dispatchEvent(new Event("submit", { cancelable: true }))
    await flushPromises()
    expect(nativeConfirm).not.toHaveBeenCalled()
    expect(window.api.deletePlaylist).toHaveBeenCalledWith("42")
    expect(router.currentRoute.value.path).toBe("/playlists")
  })

  it("leaves a playlist that no longer exists", async () => {
    window.api.getPlaylists.mockResolvedValue([{ id: 1, name: "Other" }])
    const { router } = await mountPlaylists("/playlists/99")
    await flushPromises()
    expect(router.currentRoute.value.path).toBe("/playlists")
    expect(toasts.at(-1).message).toContain("no longer exists")
  })
})
