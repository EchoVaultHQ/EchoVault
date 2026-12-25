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
  const signed = () => ({
    music: {
      getLibrary: vi.fn(async () => ({ contents: [{ items: [two("VLLM", "Liked Music"), two("VLPL1", "Mix"), two("MPRE1", "An album", "album")] }] })),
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
    account.music.getLibrary.mockResolvedValue({
      contents: [{ items: [two("VLPL1", "Mix")] }],
      has_continuation: true,
      // a continuation page holds one section, not a list
      getContinuation: async () => ({ contents: { items: [two("VLPL2", "More")] }, has_continuation: false }),
    })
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
    account.music.getLibrary.mockRejectedValue(new Error("Request failed with status code 401"))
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
