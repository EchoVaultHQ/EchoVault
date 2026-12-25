import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import YouTubeView from "./YouTubeView.vue"

const song = (id) => ({ file_path: `youtube://${id}`, source: "youtube", video_id: id, title: `Title ${id}`, artist: "A", album: "Al", duration: 61, cover: null })
let search, player

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  search = vi.fn(async () => ({ ok: true, tracks: [song("a"), song("b"), song("c")] }))
  window.api.youtube = {
    search,
    status: vi.fn(async () => ({ signedIn: false })),
    signIn: vi.fn(async () => ({ ok: true })),
    signOut: vi.fn(async () => {}),
    playlists: vi.fn(async () => ({ ok: true, playlists: [{ id: "VLPL1", title: "Mix" }] })),
    playlist: vi.fn(async () => ({ ok: true, tracks: [song("p")] })),
  }
  player = usePlayerStore()
})
afterEach(() => vi.useRealTimers())

async function type(wrapper, text) {
  await wrapper.find("input").setValue(text)
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
}

describe("YouTubeView", () => {
  it("searches once after typing stops", async () => {
    const wrapper = mountWithPlugins(YouTubeView)
    await wrapper.find("input").setValue("da")
    await vi.advanceTimersByTimeAsync(100)
    await type(wrapper, "daft")
    expect(search.mock.calls).toEqual([["daft"]])
    expect(wrapper.findAll(".yt-row")).toHaveLength(3)
    expect(wrapper.find(".yt-row").text()).toContain("1:01")
  })

  it("ignores a late reply to an older query", async () => {
    let late
    search.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    const wrapper = mountWithPlugins(YouTubeView)
    await type(wrapper, "old")
    await type(wrapper, "new")
    late({ ok: true, tracks: [song("z")] })
    await flushPromises()
    expect(wrapper.findAll(".yt-row")).toHaveLength(3)
  })

  it("plays the results from the clicked row", async () => {
    const play = vi.spyOn(player, "playQueue").mockResolvedValue()
    const wrapper = mountWithPlugins(YouTubeView)
    await type(wrapper, "daft")
    await wrapper.findAll(".yt-row")[2].trigger("click")
    expect(play).toHaveBeenCalledWith([song("a"), song("b"), song("c")], 2)
  })

  it("tells an error apart from no results", async () => {
    search.mockResolvedValueOnce({ ok: false, error: "unreachable" })
    const wrapper = mountWithPlugins(YouTubeView)
    await type(wrapper, "x")
    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't reach YouTube Music")
    search.mockResolvedValueOnce({ ok: true, tracks: [] })
    await type(wrapper, "y")
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain("No songs found")
  })
})

describe("YouTubeView account", () => {
  const button = (wrapper, text) => wrapper.findAll("button").find((b) => b.text() === text)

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

  it("keeps a playlist's songs when it replaces a search", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    await type(wrapper, "daft")
    await button(wrapper, "Liked songs").trigger("click")
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    expect(window.api.youtube.playlist).toHaveBeenCalledWith("LM")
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
