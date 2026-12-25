import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import YouTubeView from "./YouTubeView.vue"

const song = (id) => ({ file_path: `youtube://${id}`, source: "youtube", video_id: id, title: `Title ${id}`, artist: "A", album: "Al", duration: 61, cover: null })
let player

beforeEach(() => {
  setActivePinia(createPinia())
  window.location.hash = "#/"
  window.api.youtube = {
    status: vi.fn(async () => ({ signedIn: false })),
    signIn: vi.fn(async () => ({ ok: true })),
    signOut: vi.fn(async () => {}),
    playlists: vi.fn(async () => ({ ok: true, playlists: [{ id: "VLPL1", title: "Mix" }] })),
    playlist: vi.fn(async () => ({ ok: true, tracks: [song("p")] })),
    explore: vi.fn(async () => ({ ok: true, sections: [] })),
    collection: vi.fn(async () => ({ ok: true, tracks: [song("c")] })),
  }
  player = usePlayerStore()
})

describe("YouTubeView", () => {
  it("has no search box of its own and says guest search needs no account", async () => {
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    expect(wrapper.find("input").exists()).toBe(false)
    expect(wrapper.text()).toContain("search bar at the top")
    expect(wrapper.text()).toContain("without signing in")
  })
})

describe("YouTubeView account", () => {
  const button = (wrapper, text) => wrapper.findAll("button").find((b) => b.text() === text)

  it("says which browsers it needs when there is none", async () => {
    window.api.youtube.signIn = vi.fn(async () => ({ ok: false, error: "no-browser" }))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await button(wrapper, "Sign in with Google").trigger("click")
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain("Chrome, Edge, Brave, Chromium or Firefox")
  })

  it("signs in and shows liked songs and playlists", async () => {
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await button(wrapper, "Sign in with Google").trigger("click")
    await flushPromises()
    expect(button(wrapper, "Liked songs")).toBeTruthy()
    await button(wrapper, "Mix").trigger("click")
    await flushPromises()
    expect(window.api.youtube.playlist).toHaveBeenCalledWith("VLPL1")
    expect(wrapper.findAll(".yt-row")).toHaveLength(1)
  })

  it("plays a playlist from the clicked row", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    window.api.youtube.playlist = vi.fn(async () => ({ ok: true, tracks: [song("a"), song("b")] }))
    const play = vi.spyOn(player, "playQueue").mockResolvedValue()
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await button(wrapper, "Liked songs").trigger("click")
    await flushPromises()
    await wrapper.findAll(".yt-row")[1].trigger("click")
    expect(play).toHaveBeenCalledWith([song("a"), song("b")], 1)
  })

  it("ignores a late reply from the playlist left behind", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    let late
    window.api.youtube.playlist.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await button(wrapper, "Liked songs").trigger("click")
    await flushPromises()
    await wrapper.find(".back").trigger("click")
    await flushPromises()
    await button(wrapper, "Mix").trigger("click")
    await flushPromises()
    late({ ok: true, tracks: [song("x"), song("y")] })
    await flushPromises()
    expect(wrapper.findAll(".yt-row")).toHaveLength(1)
  })

  it("says when the playlists cannot be read", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    window.api.youtube.playlists = vi.fn(async () => ({ ok: false, error: "unreachable" }))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't reach YouTube Music")
  })

  it("drops an expired sign-in found while reading playlists", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    window.api.youtube.playlists = vi.fn(async () => ({ ok: false, error: "signed-out" }))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    expect(button(wrapper, "Sign in with Google")).toBeTruthy()
    expect(wrapper.find('[role="alert"]').text()).toContain("Sign in again")
  })

  it("forgets the library on sign-out", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await button(wrapper, "Sign out").trigger("click")
    await flushPromises()
    expect(window.api.youtube.signOut).toHaveBeenCalled()
    expect(button(wrapper, "Liked songs")).toBeUndefined()
  })
})

describe("YouTubeView explore", () => {
  const sections = [
    { title: "Trending", items: [{ kind: "song", ...song("a") }, { kind: "song", ...song("b") }] },
    { title: "New albums", items: [{ kind: "album", id: "MPREb1", title: "Fresh", subtitle: "Single", cover: "" }] },
  ]
  beforeEach(() => (window.api.youtube.explore = vi.fn(async () => ({ ok: true, sections }))))

  it("shows a guest the explore shelves, and plays a song shelf from the card", async () => {
    const play = vi.spyOn(player, "playQueue").mockResolvedValue()
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    expect(wrapper.text()).toContain("Trending")
    expect(wrapper.text()).toContain("New albums")
    expect(wrapper.text()).not.toContain("Your library")
    await wrapper.findAll(".entity-card")[1].trigger("click")
    expect(play).toHaveBeenCalledWith([song("a"), song("b")], 1)
  })

  it("opens an album card, and comes back", async () => {
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await wrapper.findAll(".entity-card")[2].trigger("click")
    await flushPromises()
    expect(window.api.youtube.collection).toHaveBeenCalledWith("MPREb1", "album")
    expect(wrapper.findAll(".yt-row")).toHaveLength(1)
    await wrapper.find(".back").trigger("click")
    await flushPromises()
    expect(wrapper.text()).toContain("Trending")
  })

  it("puts the signed-in library above explore", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    expect(wrapper.findAll("h2").map((h) => h.text())).toEqual(["Your library", "Trending", "New albums"])
  })

  it("offers a retry when explore cannot be loaded", async () => {
    window.api.youtube.explore.mockResolvedValueOnce({ ok: false, error: "unreachable" })
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't reach YouTube Music")
    await wrapper.findAll("button").find((b) => b.text() === "Try again").trigger("click")
    await flushPromises()
    expect(wrapper.text()).toContain("Trending")
  })
})
