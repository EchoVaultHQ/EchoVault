import "./player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { usePlayerStore } from "./player.js"
import { useYouTubeLibrary } from "./youtubeLibrary.js"
import { useTrackLike } from "../utils/playerUtils.js"

const song = (id) => ({ source: "youtube", video_id: id, file_path: `youtube://${id}`, title: id, artist: "A" })
let player

beforeEach(() => {
  setActivePinia(createPinia())
  window.api.youtube = {
    status: vi.fn(async () => ({ signedIn: true })),
    playlist: vi.fn(async () => ({ ok: true, tracks: [song("liked")] })),
    playlists: vi.fn(async () => ({ ok: true, playlists: [] })),
    saved: vi.fn(async () => ({ ok: true, data: { albums: [], artists: [] } })),
    rate: vi.fn(async () => ({ ok: true, data: true })),
    radio: vi.fn(async () => ({ ok: true, data: [song("r1"), song("a")] })),
  }
  player = usePlayerStore()
  vi.spyOn(player, "getLyrics").mockResolvedValue()
})

describe("player with YouTube songs", () => {
  it("carries on with similar songs from the last one in the queue", async () => {
    await player.playQueue([song("a")], 0)
    await flushPromises()
    expect(window.api.youtube.radio).toHaveBeenCalledWith("a")
    expect(player.queue.map((t) => t.video_id)).toEqual(["a", "r1"])
  })

  it("asks for nothing before the end, or with repeat on", async () => {
    await player.playQueue([song("a"), song("b")], 0)
    player.repeatMode = "all"
    await player.playQueue([song("c")], 0)
    await flushPromises()
    expect(window.api.youtube.radio).not.toHaveBeenCalled()
  })

  it("likes on the YouTube account and shows what is already liked", async () => {
    await player.playQueue([song("liked"), song("b")], 0)
    await flushPromises()
    expect(player.currentTrack.isLiked).toBe(true)
    await useTrackLike(player).toggleLikedSong()
    expect(window.api.youtube.rate).toHaveBeenCalledWith("liked", false)
    expect(player.currentTrack.isLiked).toBe(false)
    expect(useYouTubeLibrary().isLiked(song("liked"))).toBe(false)
  })
})
