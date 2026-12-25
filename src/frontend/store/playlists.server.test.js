import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlaylistsStore, homeFor, isNotOnServer } from "./playlists.js"

beforeEach(() => {
  setActivePinia(createPinia())
  window.api.getPlaylists = vi.fn(async () => [])
  window.api.createPlaylist = vi.fn(async () => ({ id: 9 }))
  window.api.addTrackToPlaylist = vi.fn(async () => {})
  window.api.getPlaylistIdsForTrack = vi.fn(async () => [])
})

describe("where a new playlist lives", () => {
  it("is the server that has every picked song, else this computer", () => {
    expect(homeFor([{ file_path: "server://2/a" }, { file_path: "server://2/b" }])).toBe(2)
    expect(homeFor([{ file_path: "server://2/a" }, { file_path: "/m/a.flac" }])).toBeUndefined()
    expect(homeFor([{ file_path: "server://2/a" }, { file_path: "server://3/a" }])).toBeUndefined()
    expect(homeFor([])).toBeUndefined()
  })

  it("is passed to the main process only when it is a server", async () => {
    const store = usePlaylistsStore()
    await store.createPlaylist("a")
    await store.createPlaylist("b", 2)
    expect(window.api.createPlaylist.mock.calls).toEqual([["a"], ["b", 2]])
  })

  it("recognises the refusal of a song the server lacks", () => {
    expect(isNotOnServer(new Error("Error invoking remote method: ServerError: not-on-server"))).toBe(true)
    expect(isNotOnServer(new Error("offline"))).toBe(false)
  })
})
