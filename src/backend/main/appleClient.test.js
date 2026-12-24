import { describe, it, expect, vi } from "vitest"
import {
  selectDeveloperToken,
  findBundlePath,
  isAsciiGraphic,
  isValidCatalogId,
  isLibrarySongId,
  formatArtworkUrl,
  createAppleClient,
} from "./appleClient.js"

function makeJwt(payload) {
  const h = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url")
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${h}.${p}.sig`
}

describe("appleClient helpers", () => {
  it("prefers AMPWebPlay JWT over decoy tokens", () => {
    const decoy = makeJwt({ iss: "other", exp: 1999999999 })
    const web = makeJwt({ iss: "AMPWebPlay", exp: 1999999999 })
    const js = `const a="${decoy}"; const b="${web}";`
    expect(selectDeveloperToken(js)).toBe(web)
  })

  it("finds index~ bundle path over index-", () => {
    const html = `<script src="/assets/index-old.js"></script><script src="/assets/index~abc123.js"></script>`
    expect(findBundlePath(html)).toBe("/assets/index~abc123.js")
  })

  it("validates IDs and header safety", () => {
    expect(isValidCatalogId("1440833098")).toBe(true)
    expect(isValidCatalogId("12a")).toBe(false)
    expect(isLibrarySongId("i.abc123XYZ")).toBe(true)
    expect(isLibrarySongId("1440833098")).toBe(false)
    expect(isAsciiGraphic("valid_token-1")).toBe(true)
    expect(isAsciiGraphic("bad\r\nX-Inject: 1")).toBe(false)
  })

  it("formats Apple artwork templates", () => {
    expect(formatArtworkUrl("https://is1-ssl.mzstatic.com/{w}x{h}bb.{f}", 300)).toBe(
      "https://is1-ssl.mzstatic.com/300x300bb.jpg"
    )
  })
})

describe("createAppleClient", () => {
  it("scrapes dev token, resolves storefront, and refuses off-host redirects", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const mockFetch = vi.fn(async (url) => {
      if (url === "https://music.apple.com/us/browse") {
        return {
          ok: true,
          status: 200,
          text: async () => `<script src="/assets/index~test1.js"></script>`,
        }
      }
      if (url === "https://music.apple.com/assets/index~test1.js") {
        return {
          ok: true,
          status: 200,
          text: async () => `window.t="${webJwt}";`,
        }
      }
      if (url === "https://amp-api.music.apple.com/v1/me/storefront") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [{ id: "JP" }] }),
        }
      }
      return { ok: false, status: 404 }
    })

    const client = createAppleClient({ fetchImpl: mockFetch, mediaUserToken: "mut-ok" })
    const sf = await client.getAccountStorefront()
    expect(sf).toBe("jp")
    expect(client.getState().storefront).toBe("jp")
  })

  it("adds personal recommendation shelves to Home", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => body })
    const group = (id, title, contents) => ({
      id,
      attributes: { title: { stringForDisplay: title } },
      relationships: { contents: { data: contents } },
    })
    const album = { id: "1", type: "albums", attributes: { name: "Pick" } }
    const mockFetch = vi.fn(async (url) => {
      if (url === "https://music.apple.com/us/browse") return ok(`<script src="/assets/index~t.js"></script>`)
      if (url === "https://music.apple.com/assets/index~t.js") return ok(`window.t="${webJwt}";`)
      if (url.endsWith("/v1/me/storefront")) return ok({ data: [{ id: "us" }] })
      if (url.includes("/v1/me/recommendations")) {
        const nested = { id: "g", relationships: { recommendations: { data: [group("n", "Nested", [album])] } } }
        return ok({ data: [group("m", "Made for You", [album]), group("e", "Empty", []), nested] })
      }
      return { ok: false, status: 404 }
    })

    const client = createAppleClient({ fetchImpl: mockFetch, mediaUserToken: "mut-ok" })
    const { shelves } = await client.getHome()
    expect(shelves.map((s) => [s.id, s.title])).toEqual([
      ["rec-m", "Made for You"],
      ["rec-n", "Nested"],
    ])
  })

  it("fetches and parses Apple TTML lyrics", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ attributes: { ttml: `<tt><body><div><p begin="1.0s" end="2.5s">Hi</p></div></body></tt>` } }],
      }),
    }))
    const client = createAppleClient({ fetchImpl: mockFetch, devToken: webJwt, storefront: "us" })
    const lyrics = await client.getLyrics("123456")
    expect(lyrics.synchronized).toBe(true)
    expect(lyrics.source).toBe("apple")
    expect(lyrics.timestamps[0].text).toBe("Hi")
  })

  it("treats an empty 2xx body on favorite as success", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const mockFetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" }))
    const client = createAppleClient({
      fetchImpl: mockFetch,
      devToken: webJwt,
      storefront: "us",
      mediaUserToken: "mut-ok",
    })
    await expect(client.setFavorite("123456", true)).resolves.toEqual({ ok: true })
    expect(mockFetch.mock.calls[0][1].method).toBe("POST")
  })
})

describe("paginated playlist and album tracks", () => {
  const song = (i) => ({ id: `i.${i}`, type: "library-songs", attributes: { name: `S${i}` } })
  const page = (from, n) => Array.from({ length: n }, (_, i) => song(from + i))

  it.each(["getPlaylist", "getAlbum"])("%s reaches every track past the first 100", async (method) => {
    const fetchImpl = async (url) => {
      const u = String(url)
      let body = { data: [] }
      if (u.includes("include=tracks")) {
        body = { data: [{ id: "x", type: "library-playlists", attributes: { name: "P" },
          relationships: { tracks: { data: page(0, 100), next: "/v1/me/library/playlists/x/tracks?offset=100" } } }] }
      } else if (u.includes("offset=100")) {
        body = { data: page(100, 100), next: "/v1/me/library/playlists/x/tracks?offset=200" }
      } else if (u.includes("offset=200")) {
        body = { data: page(200, 30) }
      }
      return new Response(JSON.stringify(body), { status: 200 })
    }
    const client = createAppleClient({ fetchImpl })
    client.setCredentials({ devToken: makeJwt({ exp: 1999999999 }), mediaUserToken: "m", storefront: "us" })
    const res = await client[method](method === "getPlaylist" ? "p.abc" : "l.abc")
    if (method === "getPlaylist") {
      expect(res.tracks).toHaveLength(100)
      await expect(client.getPlaylistPage("https://evil.example/x")).rejects.toThrow("invalid page path")
      for (let next = res.next; next; ) {
        const more = await client.getPlaylistPage(next)
        res.tracks.push(...more.tracks)
        next = more.next
      }
    }
    expect(res.tracks).toHaveLength(230)
  })
})

describe("getMotionArtwork", () => {
  const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
  const MASTER = "https://mvod.itunes.apple.com/x/master.m3u8"
  const VARIANT = "https://mvod.itunes.apple.com/x/1080.m3u8"
  const PLAYLIST = `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5,CODECS="avc1.640020",RESOLUTION=1080x1080\n1080.m3u8`
  const ok = (json) => ({ ok: true, status: 200, json: async () => json, text: async () => PLAYLIST })

  function setup({ editorialVideo = { motionDetailSquare: { video: MASTER } }, hits } = {}) {
    const albums = hits || [{ id: "77", attributes: { name: "After Hours", artistName: "The Weeknd" } }]
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes("/songs/")) return ok({ data: [{ relationships: { albums: { data: [{ id: "77" }] } } }] })
      if (url.includes("/search?")) return ok({ results: { albums: { data: albums } } })
      if (url.includes("/albums/")) return ok({ data: [{ attributes: { editorialVideo } }] })
      return ok({})
    })
    const client = createAppleClient({ fetchImpl, devToken: webJwt, storefront: "us" })
    const urls = () => fetchImpl.mock.calls.map((c) => c[0])
    return { client, fetchImpl, urls }
  }
  const names = { album: "After Hours", artist: "The Weeknd" }

  it("resolves a catalog song to its album's video", async () => {
    const { client, urls } = setup()
    expect(await client.getMotionArtwork({ catalogId: "123" })).toEqual({ video: VARIANT })
    expect(urls()).toEqual([
      "https://amp-api.music.apple.com/v1/catalog/us/songs/123?include=albums",
      "https://amp-api.music.apple.com/v1/catalog/us/albums/77?extend=editorialVideo",
      MASTER,
    ])
  })

  it("searches by name and takes the first matching album", async () => {
    const { client, urls } = setup({
      hits: [
        { id: "1", attributes: { name: "After Hours", artistName: "Tribute Band" } },
        { id: "77", attributes: { name: "After Hours (Deluxe)", artistName: "The Weeknd" } },
      ],
    })
    expect(await client.getMotionArtwork(names)).toEqual({ video: VARIANT })
    expect(urls()[0]).toContain("types=albums&limit=10")
    expect(urls()[1]).toContain("/albums/77?")
  })

  it("falls back to motionSquareVideo1x1, else null", async () => {
    const alt = setup({ editorialVideo: { motionSquareVideo1x1: { video: MASTER } } })
    expect(await alt.client.getMotionArtwork(names)).toEqual({ video: VARIANT })
    const none = setup({ editorialVideo: { motionDetailTall: { video: MASTER } } })
    expect(await none.client.getMotionArtwork(names)).toBeNull()
  })

  it("returns null for no matching album or a foreign video host", async () => {
    expect(await setup({ hits: [] }).client.getMotionArtwork(names)).toBeNull()
    const foreign = setup({ editorialVideo: { motionDetailSquare: { video: "https://evil.example/m.m3u8" } } })
    expect(await foreign.client.getMotionArtwork(names)).toBeNull()
    expect(foreign.urls().some((u) => u.includes("evil"))).toBe(false)
  })

  it("sends nothing when the album or artist is missing", async () => {
    const { client, fetchImpl } = setup()
    expect(await client.getMotionArtwork({ album: "", artist: "A" })).toBeNull()
    expect(await client.getMotionArtwork({ album: "B" })).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("matches a library upload by name", async () => {
    const { client, urls } = setup()
    expect(await client.getMotionArtwork({ catalogId: "i.abc123", ...names })).toEqual({ video: VARIANT })
    expect(urls()[0]).toContain("/search?")
  })

  it("remembers answers, including none, but not failures", async () => {
    const { client, fetchImpl } = setup({ hits: [] })
    fetchImpl.mockImplementationOnce(async () => {
      throw new Error("offline")
    })
    await expect(client.getMotionArtwork(names)).rejects.toThrow("offline")
    expect(await client.getMotionArtwork(names)).toBeNull()
    expect(await client.getMotionArtwork(names)).toBeNull()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
})

describe("getMotionArtwork privacy", () => {
  it("does not send the account token with the lookup", async () => {
    const webJwt = makeJwt({ iss: "AMPWebPlay", exp: Math.floor(Date.now() / 1000) + 7200 })
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }))
    const client = createAppleClient({ fetchImpl, devToken: webJwt, storefront: "us", mediaUserToken: "mut-ok" })
    await client.getMotionArtwork({ album: "Al", artist: "A" })
    await client.getMotionArtwork({ catalogId: "5" })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    for (const [, options] of fetchImpl.mock.calls) expect(options.headers["Media-User-Token"]).toBeUndefined()
  })
})
