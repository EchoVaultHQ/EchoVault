import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useYouTubeLibrary } from "./youtubeLibrary.js"

const ok = (data) => ({ ok: true, data })
const song = (id) => ({ source: "youtube", video_id: id, file_path: `youtube://${id}` })

beforeEach(() => {
  setActivePinia(createPinia())
  window.api.youtube = {
    status: vi.fn(async () => ({ signedIn: true })),
    playlist: vi.fn(async () => ({ ok: true, tracks: [song("a")] })),
    playlists: vi.fn(async () => ({ ok: true, playlists: [{ id: "VL1", title: "Mix", cover: "c" }] })),
    saved: vi.fn(async () => ok({ albums: [], artists: [] })),
    rate: vi.fn(async () => ok(true)),
    addToPlaylist: vi.fn(async () => ok(true)),
    createPlaylist: vi.fn(async () => ok({ id: "VL2", title: "New" })),
    deletePlaylist: vi.fn(async () => ok(true)),
  }
})

describe("youtubeLibrary", () => {
  it("loads once, knowing what is liked", async () => {
    const lib = useYouTubeLibrary()
    await Promise.all([lib.load(), lib.load()])
    expect(window.api.youtube.playlist).toHaveBeenCalledTimes(1)
    expect(lib.isLiked(song("a"))).toBe(true)
    expect(lib.isLiked(song("b"))).toBe(false)
  })

  it("reads nothing for a guest", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: false }))
    const lib = useYouTubeLibrary()
    await lib.load()
    expect(lib.signedIn).toBe(false)
    expect(window.api.youtube.playlists).not.toHaveBeenCalled()
  })

  it("keeps the heart as it was when the account refuses", async () => {
    const lib = useYouTubeLibrary()
    await lib.load()
    await lib.setLiked(song("b"), true)
    expect(lib.isLiked(song("b"))).toBe(true)
    window.api.youtube.rate = vi.fn(async () => ({ ok: false, error: "unavailable" }))
    await expect(lib.setLiked(song("b"), false)).rejects.toThrow()
    expect(lib.isLiked(song("b"))).toBe(true)
  })

  it("serves the add-to-playlist dialog", async () => {
    const lib = useYouTubeLibrary()
    await lib.loadPlaylists()
    expect(lib.pickable).toEqual([{ id: "VL1", name: "Mix", coverUrl: "c" }])
    await lib.addTrack("VL1", song("z"))
    expect(window.api.youtube.addToPlaylist).toHaveBeenCalledWith("VL1", ["z"])
    expect(await lib.createAndAdd("New", song("z"))).toEqual({ id: "VL2" })
    expect(window.api.youtube.createPlaylist).toHaveBeenCalledWith("New", ["z"])
    await lib.deletePlaylist("VL2")
    expect(lib.pickable.map((p) => p.id)).toEqual(["VL1"])
  })
})
