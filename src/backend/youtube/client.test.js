// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { createYouTube, CLIENTS } from "./client.js"

const item = (over = {}) => ({
  id: "abcdefghijk",
  title: "Song",
  artists: [{ name: "A" }, { name: "B" }],
  album: { name: "Al" },
  duration: { seconds: 200 },
  thumbnails: [
    { url: "https://yt3.googleusercontent.com/x=w120-h120-l90-rj", width: 120 },
    { url: "https://yt3.googleusercontent.com/x=w60-h60-l90-rj", width: 60 },
  ],
  ...over,
})
const format = { url: "https://cdn/v", content_length: 10, mime_type: "audio/mp4" }
const fake = ({ results = [item()], info = async () => ({ chooseFormat: () => format }) } = {}) => ({
  music: { search: vi.fn(async () => ({ contents: [{ contents: results }] })) },
  getBasicInfo: vi.fn(info),
})
const make = (yt = fake()) => {
  const createInnertube = vi.fn(async () => yt)
  return { createInnertube, youtube: createYouTube({ createInnertube }) }
}

describe("search", () => {
  it("maps songs and drops entries without an id", async () => {
    const { youtube } = make(fake({ results: [item(), item({ id: undefined })] }))
    expect(await youtube.search("q")).toEqual([
      {
        file_path: "youtube://abcdefghijk",
        source: "youtube",
        video_id: "abcdefghijk",
        title: "Song",
        artist: "A • B",
        album: "Al",
        duration: 200,
        cover: "https://yt3.googleusercontent.com/x=w544-h544-l90-rj",
        coverDataUrl: "https://yt3.googleusercontent.com/x=w544-h544-l90-rj", // what the player draws
      },
    ])
  })

  it("does nothing for a blank query", async () => {
    const { youtube, createInnertube } = make()
    expect(await youtube.search("  ")).toEqual([])
    expect(createInnertube).not.toHaveBeenCalled()
  })
})

describe("resolve", () => {
  it("returns the first client's stream", async () => {
    const { youtube } = make()
    expect(await youtube.resolve("abcdefghijk")).toMatchObject({
      url: "https://cdn/v",
      length: 10,
      mime: "audio/mp4",
      client: CLIENTS[0],
      userAgent: expect.any(String),
    })
  })

  it("leaves out skipped clients", async () => {
    const { youtube } = make()
    expect((await youtube.resolve("abcdefghijk", { skip: ["VISIONOS"] })).client).toBe("IOS")
  })

  it("moves on when a client fails", async () => {
    const info = async (_id, { client }) => {
      if (client === "VISIONOS") throw new Error("no")
      return { chooseFormat: () => format }
    }
    const { youtube } = make(fake({ info }))
    expect((await youtube.resolve("abcdefghijk")).client).toBe("IOS")
  })

  it("rejects as unavailable when every client refuses", async () => {
    const { youtube } = make(fake({ info: async () => { throw new Error("gated") } }))
    await expect(youtube.resolve("abcdefghijk")).rejects.toMatchObject({ code: "unavailable" })
  })

  it("rejects as unreachable when the network is down", async () => {
    const { youtube } = make(fake({ info: async () => { throw new TypeError("fetch failed") } }))
    await expect(youtube.resolve("abcdefghijk")).rejects.toMatchObject({ code: "unreachable" })
  })
})

describe("session", () => {
  it("creates one Innertube for concurrent calls", async () => {
    const { youtube, createInnertube } = make()
    await Promise.all([youtube.search("a"), youtube.search("b")])
    expect(createInnertube).toHaveBeenCalledTimes(1)
  })

  it("tries again after a failed creation", async () => {
    const createInnertube = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValue(fake())
    const youtube = createYouTube({ createInnertube })
    await expect(youtube.search("a")).rejects.toMatchObject({ code: "unreachable" })
    expect(await youtube.search("a")).toHaveLength(1)
  })
})

describe("a session YouTube has capped", () => {
  it("is replaced once, however many streams report it", async () => {
    const { youtube, createInnertube } = make()
    const capped = await youtube.resolve("abcdefghijk")
    const next = await youtube.resolve("abcdefghijk", { stale: capped.session })
    await youtube.resolve("abcdefghijk", { stale: capped.session })
    expect(createInnertube).toHaveBeenCalledTimes(2)
    expect(next.session).not.toBe(capped.session)
  })
})

describe("library", () => {
  const two = (id, title, type = "playlist") => ({ id, title: { toString: () => title }, item_type: type })
  // a raw /browse page: the lists are found by type, whatever else is on it
  const grid = (items, continuation) => ({ contents_memo: { getType: () => [{ items, continuation }] } })
  const signed = () => ({
    actions: {
      execute: vi.fn(async () => grid([two("VLLM", "Liked Music"), two("VLPL1", "Mix"), two("MPRE1", "An album", "album")])),
    },
    music: {
      getPlaylist: vi.fn(async () => ({
        items: [item()],
        has_continuation: true,
        getContinuation: async () => ({ items: [item({ id: "bbbbbbbbbbb" }), {}], has_continuation: false }),
      })),
    },
  })
  const setupSigned = (cookie = "SAPISID=1") => {
    const account = signed()
    const guest = fake()
    let current = cookie
    const createInnertube = vi.fn(async (c) => (c ? account : guest))
    const youtube = createYouTube({ createInnertube, getCookie: () => current })
    return { youtube, createInnertube, account, forget: () => (current = null) }
  }

  it("lists the account's playlists, without liked songs or albums", async () => {
    const { youtube } = setupSigned()
    expect(await youtube.playlists()).toEqual([expect.objectContaining({ id: "VLPL1", title: "Mix" })])
  })

  it("reads every page of the library", async () => {
    const { youtube, account } = setupSigned()
    account.actions.execute
      .mockResolvedValueOnce(grid([two("VLPL1", "Mix")], "next"))
      // a continuation page holds one list, not a page of them
      .mockResolvedValueOnce({ continuation_contents: { items: [two("VLPL2", "More")] } })
    expect((await youtube.playlists()).map((p) => p.id)).toEqual(["VLPL1", "VLPL2"])
  })

  it("reads every page of a playlist", async () => {
    const { youtube } = setupSigned()
    expect((await youtube.playlist("LM")).map((t) => t.video_id)).toEqual(["abcdefghijk", "bbbbbbbbbbb"])
  })

  it("never sends the cookie to search or resolve", async () => {
    const { youtube, createInnertube } = setupSigned()
    await youtube.search("a")
    await youtube.resolve("abcdefghijk")
    expect(createInnertube.mock.calls).toEqual([[]])
  })

  it("refuses the library once signed out", async () => {
    const { youtube, forget } = setupSigned()
    await youtube.playlists()
    forget()
    await expect(youtube.playlists()).rejects.toMatchObject({ code: "signed-out" })
  })

  it("reports a rejected cookie as signed out", async () => {
    const { youtube, account } = setupSigned()
    account.actions.execute.mockRejectedValue(new Error("Request failed with status code 401"))
    await expect(youtube.playlists()).rejects.toMatchObject({ code: "signed-out" })
  })
})

describe("createYouTube explore", () => {
  const thumb = [{ width: 60, url: "https://x/a=w60-h60" }]
  const song = { item_type: "song", id: "s1", title: "Song", artists: [{ name: "A" }], thumbnails: thumb }
  const album = { item_type: "album", id: "MPREb1", title: { toString: () => "Album" }, subtitle: { toString: () => "Single • A" }, thumbnail: thumb }
  const shelf = (title, contents) => ({ header: { title: { toString: () => title } }, contents })
  const make = (music) => {
    const createInnertube = vi.fn(async () => ({ music }))
    return { createInnertube, youtube: createYouTube({ createInnertube, getCookie: () => "c" }) }
  }

  it("returns the guest shelves of songs, albums and playlists, dropping the rest", async () => {
    const { youtube, createInnertube } = make({
      getHomeFeed: async () => ({ sections: [shelf("Mixes", [song]), { contents: [] }] }),
      getExplore: async () => ({ sections: [shelf("New", [album, { id: undefined }]), shelf("Moods", [{}])] }),
    })
    const sections = await youtube.explore()
    expect(sections.map((s) => s.title)).toEqual(["Mixes", "New"])
    expect(sections[0].items[0]).toMatchObject({ kind: "song", video_id: "s1", artist: "A" })
    expect(sections[1].items).toEqual([{ kind: "album", id: "MPREb1", title: "Album", subtitle: "Single • A", cover: "https://x/a=w544-h544" }])
    expect(createInnertube).toHaveBeenCalledWith() // never the account
  })

  it("still shows one feed when the other fails", async () => {
    const { youtube } = make({
      getHomeFeed: async () => Promise.reject(new Error("no")),
      getExplore: async () => ({ sections: [shelf("New", [album])] }),
    })
    expect(await youtube.explore()).toHaveLength(1)
  })

  it("opens an album, filling each song from the album's header", async () => {
    const { youtube } = make({
      getAlbum: async () => ({
        header: { title: { toString: () => "Album" }, strapline_text_one: { toString: () => "Band" }, thumbnail: { contents: thumb } },
        contents: [{ item_type: "video", id: "v1", title: "One", artists: [] }],
      }),
    })
    expect(await youtube.collection("MPREb1", "album")).toEqual([
      expect.objectContaining({ video_id: "v1", artist: "Band", album: "Album", cover: "https://x/a=w544-h544" }),
    ])
  })

  it("opens a public playlist without the account", async () => {
    const { youtube, createInnertube } = make({ getPlaylist: async () => ({ items: [song], has_continuation: false }) })
    expect(await youtube.collection("VLx", "playlist")).toHaveLength(1)
    expect(createInnertube).toHaveBeenCalledWith()
  })
})

describe("createYouTube account actions", () => {
  const make = (cookie = "c") => {
    const addToWatchHistory = vi.fn(async () => {})
    const yt = {
      actions: { execute: vi.fn(async () => ({})) },
      playlist: {
        addVideos: vi.fn(async () => ({})),
        removeVideos: vi.fn(async () => ({})),
        create: vi.fn(async () => ({ playlist_id: "PLnew" })),
        setName: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        addToLibrary: vi.fn(async () => ({})),
        removeFromLibrary: vi.fn(async () => ({})),
      },
      interact: { subscribe: vi.fn(async () => ({})), unsubscribe: vi.fn(async () => ({})) },
      music: {
        getInfo: vi.fn(async () => ({ addToWatchHistory })),
        getAlbum: vi.fn(async () => ({ url: "https://music.youtube.com/playlist?list=OLAK1", contents: [] })),
      },
    }
    const youtube = createYouTube({ createInnertube: vi.fn(async () => yt), getCookie: () => cookie })
    return { yt, youtube, addToWatchHistory }
  }

  it("likes and unlikes as the Music web client", async () => {
    const { youtube, yt } = make()
    await youtube.rate("v1", true)
    await youtube.rate("v1", false)
    expect(yt.actions.execute.mock.calls).toEqual([
      ["/like/like", { client: "YTMUSIC", target: { videoId: "v1" } }],
      ["/like/removelike", { client: "YTMUSIC", target: { videoId: "v1" } }],
    ])
  })

  it("edits playlists as the Music client, by their bare id", async () => {
    const { youtube, yt } = make()
    await youtube.addToPlaylist("VLPL1", ["a"])
    await youtube.removeFromPlaylist("VLPL1", ["a"])
    await youtube.renamePlaylist("VLPL1", " New ")
    await youtube.deletePlaylist("VLPL1")
    const edit = (action) => ["/browse/edit_playlist", { client: "YTMUSIC", playlistId: "PL1", actions: [action] }]
    expect(yt.actions.execute.mock.calls).toEqual([
      edit({ action: "ACTION_ADD_VIDEO", addedVideoId: "a" }),
      edit({ action: "ACTION_REMOVE_VIDEO_BY_VIDEO_ID", removedVideoId: "a" }),
      edit({ action: "ACTION_SET_PLAYLIST_NAME", playlistName: "New" }),
      ["/playlist/delete", { client: "YTMUSIC", playlistId: "PL1" }],
    ])
    yt.actions.execute.mockResolvedValue({ data: { playlistId: "PLnew" } })
    expect(await youtube.createPlaylist("Mix", ["a"])).toEqual({ id: "VLPLnew", title: "Mix" })
  })

  it("says so when YouTube accepts the request and changes nothing", async () => {
    const { youtube, yt } = make()
    yt.actions.execute.mockResolvedValue({ data: { status: "STATUS_FAILED" } })
    await expect(youtube.addToPlaylist("VLPL1", ["a"])).rejects.toMatchObject({ code: "unavailable" })
    yt.actions.execute.mockResolvedValue({ data: {} })
    await expect(youtube.createPlaylist("Mix")).rejects.toMatchObject({ code: "unavailable" })
  })

  it("never writes to the liked list as a playlist, or without a sign-in", async () => {
    const { youtube, yt } = make()
    await expect(youtube.deletePlaylist("LM")).rejects.toMatchObject({ code: "unavailable" })
    expect(yt.playlist.delete).not.toHaveBeenCalled()
    await expect(make(null).youtube.rate("v1", true)).rejects.toMatchObject({ code: "signed-out" })
  })

  it("saves an album by its playlist, and follows a channel", async () => {
    const { youtube, yt } = make()
    await youtube.saveAlbum("MPRE1", true)
    await youtube.saveAlbum("MPRE1", false)
    await youtube.follow("UC1", true)
    await youtube.follow("UC1", false)
    expect(yt.actions.execute.mock.calls).toEqual([
      ["/like/like", { client: "YTMUSIC", target: { playlistId: "OLAK1" } }],
      ["/like/removelike", { client: "YTMUSIC", target: { playlistId: "OLAK1" } }],
      ["/subscription/subscribe", { client: "YTMUSIC", channelIds: ["UC1"] }],
      ["/subscription/unsubscribe", { client: "YTMUSIC", channelIds: ["UC1"] }],
    ])
  })

  it("records a play in the history only when signed in", async () => {
    const signed = make()
    await signed.youtube.reportPlay("v1")
    expect(signed.addToWatchHistory).toHaveBeenCalled()
    const guest = make(null)
    await guest.youtube.reportPlay("v1")
    expect(guest.yt.music.getInfo).not.toHaveBeenCalled()
  })
})

describe("createYouTube browsing", () => {
  const thumb = [{ width: 60, url: "https://x/a=w60-h60" }]
  const make = (music) => createYouTube({ createInnertube: vi.fn(async () => ({ music })) })

  it("builds a radio from a song, without repeating it", async () => {
    const video = (video_id) => ({ video_id, title: { toString: () => video_id }, artists: [{ name: "A", channel_id: "UC1" }], thumbnail: thumb, duration: { seconds: 5 } })
    const youtube = make({ getUpNext: async () => ({ contents: [video("seed"), video("n1"), { primary: video("n2") }] }) })
    const tracks = await youtube.radio("seed")
    expect(tracks.map((t) => [t.video_id, t.title, t.artist_id])).toEqual([["n1", "n1", "UC1"], ["n2", "n2", "UC1"]])
  })

  it("reads an artist page", async () => {
    const youtube = make({
      getArtist: async () => ({
        header: { title: { toString: () => "Band" }, thumbnail: { contents: thumb }, subscription_button: { channel_id: "UC9", subscribed: false } },
        sections: [
          { title: { toString: () => "Top songs" }, contents: [{ item_type: "song", id: "s1", title: "S" }] },
          { header: { title: { toString: () => "Fans" } }, contents: [{ item_type: "artist", id: "UC2", title: { toString: () => "Other" }, thumbnail: thumb }] },
        ],
      }),
    })
    const artist = await youtube.artist("UC1")
    expect(artist).toMatchObject({ title: "Band", channelId: "UC9" })
    expect(artist.sections.map((s) => [s.title, s.items[0].kind])).toEqual([["Top songs", "song"], ["Fans", "artist"]])
  })

  it("finds albums and artists, and suggests searches", async () => {
    const youtube = make({
      search: async (_q, { type }) => ({ contents: [{ contents: [{ item_type: type, id: `${type}1`, title: type === "album" ? "Al" : undefined, name: "Ar", thumbnails: thumb }] }] }),
      getSearchSuggestions: async () => [{ contents: [{ suggestion: { toString: () => "coldplay" } }, {}] }],
    })
    const { albums, artists } = await youtube.searchOthers("x")
    expect([albums[0].title, artists[0].title]).toEqual(["Al", "Ar"])
    expect(await youtube.suggest("col")).toEqual(["coldplay"])
  })

  it("lists saved albums and followed artists from their own pages", async () => {
    const item = (item_type) => ({ item_type, id: `${item_type}1`, title: "T", thumbnail: thumb })
    const execute = vi.fn(async (_path, { browseId }) => ({
      contents_memo: { getType: () => (browseId === "FEmusic_liked_albums" ? [item("album")] : [item("library_artist")]) },
    }))
    const youtube = createYouTube({ createInnertube: async () => ({ actions: { execute } }), getCookie: () => "c" })
    const saved = await youtube.saved()
    expect([saved.albums[0].kind, saved.artists[0].kind]).toEqual(["album", "artist"])
  })

  it("reads an artist as the listener when signed in, to know if they follow", async () => {
    const getArtist = async () => ({ header: { title: "B", subscription_button: { channel_id: "UC9", subscribed: true } }, sections: [] })
    const createInnertube = vi.fn(async () => ({ music: { getArtist } }))
    const youtube = createYouTube({ createInnertube, getCookie: () => "c" })
    expect(await youtube.artist("UC1")).toMatchObject({ subscribed: true })
    expect(createInnertube).toHaveBeenCalledWith("c")
  })
})
