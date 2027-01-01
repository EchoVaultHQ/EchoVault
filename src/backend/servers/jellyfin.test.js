// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { createJellyfin } from "./jellyfin.js"
import { needsConversion } from "../../frontend/utils/sourcePath.js"

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const account = { url: "http://h", username: "me", secret: { token: "TOK", userId: "u1", deviceId: "d1" } }
const info = () => json({ ProductName: "Jellyfin Server", ServerName: "Den" })
const fetching = (...replies) => {
  const fn = vi.fn()
  for (const r of replies) fn.mockResolvedValueOnce(r)
  return fn
}
const item = (over = {}) => ({
  Id: "a", Name: "T", Artists: ["X", "Y"], Album: "Al", AlbumId: "al", AlbumPrimaryImageTag: "p",
  RunTimeTicks: 1_000_000_000, UserData: { IsFavorite: true, PlayCount: 3 },
  MediaSources: [{ Container: "flac", Size: 10, Bitrate: 900000, MediaStreams: [{ Type: "Audio", Codec: "flac", BitDepth: 24, SampleRate: 96000 }] }],
  ...over,
})
const collect = async (adapter) => {
  const pages = []
  for await (const page of adapter.listTracks(account)) pages.push(page)
  return pages
}

describe("normalizeUrl", () => {
  const { normalizeUrl } = createJellyfin()
  it.each([
    [" host:8096/ ", "http://host:8096"],
    ["http://h:8096/web/index.html#/home.html", "http://h:8096"],
    ["https://h/jellyfin/web/#/home", "https://h/jellyfin"],
  ])("%j -> %j", (raw, expected) => expect(normalizeUrl(raw)).toBe(expected))
  it.each(["", "ftp://h", "http://"])("rejects %j", (raw) => expect(() => normalizeUrl(raw)).toThrow())
})

describe("signIn", () => {
  it("keeps a token and no password", async () => {
    const fetch = fetching(info(), json({ AccessToken: "TOK", User: { Id: "u1" } }))
    const result = await createJellyfin(fetch).signIn("http://h", "me", "hunter2")
    expect(result).toMatchObject({ userId: "u1", serverName: "Den", secret: { token: "TOK", userId: "u1" } })
    expect(JSON.stringify(result)).not.toContain("hunter2")
    const [url, init] = fetch.mock.calls[1]
    expect(url).toBe("http://h/Users/AuthenticateByName")
    expect(JSON.parse(init.body)).toEqual({ Username: "me", Pw: "hunter2" })
    expect(init.headers.Authorization).toContain(`DeviceId="${result.secret.deviceId}"`)
  })
  it.each([
    ["auth", () => fetching(info(), new Response("", { status: 401 }))],
    ["unreachable", () => vi.fn().mockRejectedValue(new TypeError("fetch failed http://h"))],
    ["wrong-type", () => fetching(new Response("<html>"))],
    ["wrong-type", () => fetching(json({ "subsonic-response": {} }))],
  ])("reports %s without the URL", async (code, fetch) => {
    const error = await createJellyfin(fetch()).signIn("http://h", "me", "pw").catch((e) => e)
    expect(error.code).toBe(code)
    expect(error.message).not.toContain("http")
  })
})

describe("listTracks", () => {
  it("pages until a short page and maps the fields", async () => {
    const full = Array.from({ length: 500 }, (_, i) => item({ Id: `i${i}` }))
    const fetch = fetching(json({ Items: full }), json({ Items: [item()] }))
    const pages = await collect(createJellyfin(fetch))
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get("startIndex")).toBe("500")
    expect(fetch.mock.calls[0][0]).not.toContain("TOK")
    expect(pages[1][0]).toEqual({
      remoteId: "a", title: "T", artist: "X • Y", album: "Al", albumId: "al", duration: 100,
      container: "flac", codec: "flac", bitDepth: 24, sampleRate: 96000, bitrate: 900000,
      size: 10, coverId: "al", liked: true, plays: 3, trackNo: 0, discNo: 0, albumArtist: "", genre: "", year: 0,
    })
  })
  it.each([
    ["alac", "m4a", 16, true],
    ["aac", "m4a", 16, false],
    ["opus", "ogg", null, false],
    ["ape", "ape", 16, true],
  ])("maps %s so conversion is right", async (codec, container, depth, converts) => {
    const source = { Container: container, MediaStreams: [{ Type: "Audio", Codec: codec, BitDepth: depth }] }
    const [[track]] = await collect(createJellyfin(fetching(json({ Items: [item({ MediaSources: [source] })] }))))
    expect(needsConversion(track)).toBe(converts)
  })
  it("survives a song with nothing but an id and a name", async () => {
    const [[track]] = await collect(createJellyfin(fetching(json({ Items: [{ Id: "z", Name: "Bare" }] }))))
    expect(track).toMatchObject({ remoteId: "z", artist: "", album: "", albumId: null, duration: 0, coverId: null, liked: false, plays: 0 })
  })
})

describe("requests", () => {
  const { streamRequest, coverRequest } = createJellyfin()
  it("streams the original with the token in the header only", () => {
    const request = streamRequest(account, { remoteId: "a", container: "flac" }, { timeOffset: 30 })
    expect(request.url).toBe("http://h/Audio/a/stream?static=true")
    expect(request.headers.Authorization).toContain('Token="TOK"')
    expect(request.converted).toBe(false)
  })
  it("converts ALAC to FLAC and seeks by ticks", () => {
    const request = streamRequest(account, { remoteId: "a", container: "m4a", bitDepth: 16 }, { timeOffset: 30.7 })
    const url = new URL(request.url)
    expect(url.pathname).toBe("/Audio/a/stream.flac")
    const { playSessionId, ...query } = Object.fromEntries(url.searchParams)
    expect(query).toEqual({ static: "false", audioCodec: "flac", startTimeTicks: "300000000" })
    // a new session each time, or Jellyfin answers a seek with the file it already converted
    const again = new URL(streamRequest(account, { remoteId: "a", container: "m4a", bitDepth: 16 }, { timeOffset: 60 }).url)
    expect(again.searchParams.get("playSessionId")).not.toBe(playSessionId)
  })
  it("asks for the album image", () => {
    expect(coverRequest(account, "al").url).toBe("http://h/Items/al/Images/Primary")
  })
})

describe("lyrics", () => {
  it("maps timed lines to seconds", async () => {
    const fetch = fetching(json({ Lyrics: [{ Text: "a", Start: 10_000_000 }, { Text: "b", Start: 30_000_000 }] }))
    const result = await createJellyfin(fetch).lyrics(account, "a")
    expect(result).toMatchObject({ text: "a\nb", synchronized: true })
    expect(result.timestamps[0]).toEqual({ startTime: 1, endTime: 3, text: "a" })
  })
  it("is null on 404", async () => {
    expect(await createJellyfin(fetching(new Response("", { status: 404 }))).lyrics(account, "a")).toBeNull()
  })
})

describe("likes and playlists", () => {
  const recording = (answer = () => null) => {
    const calls = []
    const adapter = createJellyfin(async (url, init = {}) => {
      const parsed = new URL(url)
      calls.push([init.method ?? "GET", parsed.pathname, parsed.searchParams])
      const body = answer(parsed.pathname)
      return body ? json(body) : new Response(null, { status: 204 })
    })
    return { adapter, calls }
  }
  it("stars and unstars one id per request", async () => {
    const { adapter, calls } = recording()
    await adapter.setStar(account, ["1", "2"], true)
    await adapter.setStar(account, ["1"], false)
    expect(calls.map(([m, p]) => [m, p])).toEqual([["POST", "/UserFavoriteItems/1"], ["POST", "/UserFavoriteItems/2"], ["DELETE", "/UserFavoriteItems/1"]])
  })
  it("lists only audio playlists", async () => {
    const { adapter } = recording((path) =>
      path === "/Items"
        ? { Items: [{ Id: "p", Name: "Road", MediaType: "Audio" }, { Id: "v", Name: "Films", MediaType: "Video" }] }
        : { Items: [{ Id: "a" }, { Id: "b" }] })
    expect(await adapter.playlists(account)).toEqual([{ id: "p", name: "Road", songIds: ["a", "b"] }])
  })
  it("removes a song by its entry ids", async () => {
    const { adapter, calls } = recording((path) =>
      path === "/Playlists/p/Items" ? { Items: [{ Id: "a", PlaylistItemId: "e1" }, { Id: "b", PlaylistItemId: "e2" }] } : null)
    await adapter.removeFromPlaylist(account, "p", "a")
    const [method, , query] = calls.at(-1)
    expect([method, query.get("entryIds")]).toEqual(["DELETE", "e1"])
  })
})

describe("a reply that cannot be read", () => {
  const full = () => json({ Items: Array.from({ length: 500 }, (_, i) => item({ Id: `i${i}` })) })
  const cutOff = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("terminated")) }))
  // Ending the list early would make sync delete every song not yet listed.
  it.each([
    ["cut off", cutOff],
    ["not JSON", () => new Response('{"Items":[')],
    ["an HTML page", () => new Response("<html>")],
    ["empty", () => new Response("")],
    ["without Items", () => json({})],
  ])("fails the listing when page two is %s", async (_name, second) => {
    await expect(collect(createJellyfin(fetching(full(), second())))).rejects.toMatchObject({ name: "ServerError" })
  })
})

describe("what the server is told", () => {
  it("reports one play, stopped at the start", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }))
    await createJellyfin(fetch).scrobble(account, "a")
    expect(fetch.mock.calls.map(([url, init]) => [new URL(url).pathname, JSON.parse(init.body)])).toEqual([
      ["/Sessions/Playing", { ItemId: "a" }],
      ["/Sessions/Playing/Stopped", { ItemId: "a", PositionTicks: 0 }],
    ])
  })
  it("keeps a new playlist private", async () => {
    const fetch = vi.fn(async () => json({ Id: "p" }))
    await createJellyfin(fetch).createPlaylist(account, "Road")
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ Name: "Road", IsPublic: false })
  })
})

describe("an address the server redirects", () => {
  const redirected = (response, url) => Object.defineProperty(response, "url", { value: url })
  it("signs in at, and returns, the address it landed on", async () => {
    const fetch = fetching(redirected(info(), "https://h/jf/System/Info/Public"), json({ AccessToken: "TOK", User: { Id: "u1" } }))
    const result = await createJellyfin(fetch).signIn("http://h/jf", "me", "pw")
    expect(fetch.mock.calls[1][0]).toBe("https://h/jf/Users/AuthenticateByName")
    expect(result.url).toBe("https://h/jf")
  })
})
