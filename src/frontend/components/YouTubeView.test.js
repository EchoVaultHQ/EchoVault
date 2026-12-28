import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins, createTestRouter } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import YouTubeView from "./YouTubeView.vue"

const song = (id) => ({ file_path: `youtube://${id}`, source: "youtube", video_id: id, title: `Title ${id}`, artist: "A", album: "Al", duration: 61, cover: null })
let player

// what the top bar's arrow does; hash history answers with a popstate
const goBack = (wrapper) =>
  new Promise((resolve) => {
    const stop = wrapper.vm.$router.afterEach(() => (stop(), resolve()))
    wrapper.vm.$router.back()
  })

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

  it("leaves signing in and out to Settings", async () => {
    for (const signedIn of [false, true]) {
      window.api.youtube.status = vi.fn(async () => ({ signedIn }))
      const wrapper = mountWithPlugins(YouTubeView)
      await flushPromises()
      expect(button(wrapper, "Sign in with Google")).toBeUndefined()
      expect(button(wrapper, "Sign out")).toBeUndefined()
      expect(wrapper.text().includes("Settings → Connectors")).toBe(!signedIn)
    }
  })

  it("shows liked songs and playlists when signed in", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    const wrapper = mountWithPlugins(YouTubeView)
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
    const wrapper = mountWithPlugins(YouTubeView)
    await flushPromises()
    window.api.youtube.playlist.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    await button(wrapper, "Liked songs").trigger("click")
    await flushPromises()
    await goBack(wrapper)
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
    expect(button(wrapper, "Liked songs")).toBeUndefined()
    expect(wrapper.find('[role="alert"]').text()).toContain("Sign in again")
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
    await goBack(wrapper)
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

describe("YouTubeView managing the library", () => {
  const ok = (data) => ({ ok: true, data })
  const press = async (wrapper, label) => {
    const hit = wrapper.findAll("button").find((b) => b.text() === label || b.attributes("aria-label") === label)
    await hit.trigger("click")
    await flushPromises()
  }
  const open = async (query) => {
    const router = createTestRouter()
    router.push({ path: "/youtube", query })
    await router.isReady()
    const wrapper = mountWithPlugins(YouTubeView, { router, global: { stubs: { teleport: true } } })
    await flushPromises()
    return { wrapper, router }
  }

  beforeEach(() => {
    Object.assign(window.api.youtube, {
      status: vi.fn(async () => ({ signedIn: true })),
      saved: vi.fn(async () => ok({ albums: [{ kind: "album", id: "MPRE9", title: "Kept", cover: "" }], artists: [{ kind: "artist", id: "UC5", title: "Faved", cover: "" }] })),
      renamePlaylist: vi.fn(async () => ok(true)),
      deletePlaylist: vi.fn(async () => ok(true)),
      createPlaylist: vi.fn(async () => ok({ id: "VLN", title: "Fresh" })),
      removeFromPlaylist: vi.fn(async () => ok(true)),
      saveAlbum: vi.fn(async () => ok(true)),
      follow: vi.fn(async () => ok(true)),
      artist: vi.fn(async () => ok({ title: "Band", cover: "", channelId: "UC9", sections: [{ title: "Top songs", items: [{ kind: "song", ...song("t") }] }] })),
    })
  })

  it("lists saved albums and artists", async () => {
    const { wrapper } = await open({})
    expect(wrapper.text()).toContain("Kept")
    expect(wrapper.text()).toContain("Faved")
  })

  it("renames a playlist, and deletes it only after asking", async () => {
    const { wrapper, router } = await open({ list: "VLPL1", kind: "library", title: "Mix" })
    await press(wrapper, "Delete playlist")
    expect(window.api.youtube.deletePlaylist).not.toHaveBeenCalled()
    await wrapper.find("form").trigger("submit")
    await flushPromises()
    expect(window.api.youtube.deletePlaylist).toHaveBeenCalledWith("VLPL1")
    expect(router.currentRoute.value.query.list).toBeUndefined()
  })

  it("never offers to rename or delete the liked songs", async () => {
    const { wrapper } = await open({ list: "LM", kind: "library", title: "Liked songs" })
    expect(wrapper.text()).not.toContain("Delete playlist")
    expect(wrapper.find('[data-action="remove"]').exists()).toBe(false)
  })

  it("takes a song out of a playlist", async () => {
    const { wrapper } = await open({ list: "VLPL1", kind: "library", title: "Mix" })
    await wrapper.find('[data-action="remove"]').trigger("click")
    await flushPromises()
    expect(window.api.youtube.removeFromPlaylist).toHaveBeenCalledWith("VLPL1", ["p"])
    expect(wrapper.findAll(".yt-row")).toHaveLength(0)
  })

  it("saves an album", async () => {
    const { wrapper } = await open({ list: "MPREb1", kind: "album", title: "Al" })
    await press(wrapper, "Save to library")
    expect(window.api.youtube.saveAlbum).toHaveBeenCalledWith("MPREb1", true)
  })

  it("shows an artist, and follows them", async () => {
    const { wrapper } = await open({ artist: "UC1" })
    expect(wrapper.text()).toContain("Band")
    expect(wrapper.text()).toContain("Top songs")
    // top songs are a list, each with its own actions
    expect(wrapper.findAll(".yt-row")).toHaveLength(1)
    await press(wrapper, "Follow")
    expect(window.api.youtube.follow).toHaveBeenCalledWith("UC9", true)
    expect(wrapper.text()).toContain("Following")
  })
})

describe("YouTubeView new playlist", () => {
  it("is a card at the end of the library, and asks for a name", async () => {
    window.api.youtube.status = vi.fn(async () => ({ signedIn: true }))
    const wrapper = mountWithPlugins(YouTubeView, { global: { stubs: { teleport: true } } })
    await flushPromises()
    const cards = wrapper.find('.shelf[aria-label="Your library"]').findAll(".entity-card")
    expect(cards.at(-1).text()).toContain("New playlist")
    await cards.at(-1).trigger("click")
    expect(wrapper.find('[role="dialog"] input').exists()).toBe(true)
  })
})
