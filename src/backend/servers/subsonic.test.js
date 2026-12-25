// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import crypto from "node:crypto"
import { createSubsonic } from "./subsonic.js"
import { needsConversion } from "../../frontend/utils/sourcePath.js"

const ok = (body = {}) => new Response(JSON.stringify({ "subsonic-response": { status: "ok", type: "navidrome", ...body } }))
const account = { url: "http://h", username: "me", secret: { t: "TT", s: "SS" } }
const song = (i, over = {}) => ({ id: `id${i}`, title: `S${i}`, artist: "A", album: "B", albumId: "al", duration: 100, suffix: "flac", samplingRate: 44100, bitDepth: 16, bitRate: 900, size: 10, coverArt: "c1", ...over })
const fetching = (...replies) => {
  const fn = vi.fn()
  for (const r of replies) fn.mockResolvedValueOnce(r)
  return fn
}

describe("normalizeUrl", () => {
  const { normalizeUrl } = createSubsonic()
  it("adds http and drops the trailing slash, keeping a path prefix", () => {
    expect(normalizeUrl(" host:4533/ ")).toBe("http://host:4533")
    expect(normalizeUrl("https://h/music/")).toBe("https://h/music")
  })
  it.each(["", "ftp://h", "http://"])("rejects %j", (raw) => {
    expect(() => normalizeUrl(raw)).toThrow()
  })
})

describe("signIn", () => {
  it("pings with a salted token and keeps no password", async () => {
    const fetch = fetching(ok())
    const result = await createSubsonic(fetch).signIn("http://h", "me", "pw")
    const url = new URL(fetch.mock.calls[0][0])
    expect(url.pathname).toBe("/rest/ping")
    expect(url.searchParams.get("t")).toBe(crypto.createHash("md5").update("pw" + url.searchParams.get("s")).digest("hex"))
    expect(result.secret).toEqual({ t: url.searchParams.get("t"), s: url.searchParams.get("s") })
    expect(JSON.stringify(result)).not.toContain("pw")
  })

  it.each([
    ["auth", () => Promise.resolve(ok({ status: "failed", error: { code: 40 } }))],
    ["unreachable", () => Promise.reject(new TypeError("fetch failed http://h?t=secret"))],
    ["wrong-type", () => Promise.resolve(new Response("<html>"))],
    ["wrong-type", () => Promise.resolve(new Response(JSON.stringify({ Version: "10" })))],
  ])("reports %s without the URL", async (code, reply) => {
    const error = await createSubsonic(reply).signIn("http://h", "me", "pw").catch((e) => e)
    expect(error.code).toBe(code)
    expect(error.message).not.toContain("http")
  })
})

describe("listTracks", () => {
  it("pages until a short page and maps the fields", async () => {
    const first = Array.from({ length: 500 }, (_, i) => song(i))
    const fetch = fetching(ok({ searchResult3: { song: first } }), ok({ searchResult3: { song: [song(500)] } }))
    const pages = []
    for await (const page of createSubsonic(fetch).listTracks(account)) pages.push(page)
    expect(fetch).toHaveBeenCalledTimes(2)
    const url = new URL(fetch.mock.calls[1][0])
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ query: "", songCount: "500", songOffset: "500", artistCount: "0", albumCount: "0", u: "me", t: "TT", s: "SS" })
    expect(pages.flat()).toHaveLength(501)
    expect(pages[0][0]).toMatchObject({ remoteId: "id0", container: "flac", sampleRate: 44100, bitrate: 900000, coverId: "c1", albumId: "al", duration: 100 })
  })
})

describe("streamRequest", () => {
  const { streamRequest } = createSubsonic()
  const params = (track, options) => Object.fromEntries(new URL(streamRequest(account, track, options).url).searchParams)

  it("asks for the original file when the player can decode it", () => {
    expect(params({ remoteId: "x", container: "flac" }, { timeOffset: 30 })).toMatchObject({ id: "x", format: "raw" })
    expect(params({ remoteId: "x", container: "flac" }, { timeOffset: 30 }).timeOffset).toBeUndefined()
  })
  it("converts ALAC to FLAC and seeks with timeOffset", () => {
    const track = { remoteId: "x", container: "m4a", bitDepth: 16 }
    expect(streamRequest(account, track).converted).toBe(true)
    expect(params(track, { timeOffset: 30 })).toMatchObject({ format: "flac", timeOffset: "30" })
  })
  it.each([
    [{ container: "mp3" }, false],
    [{ container: "m4a", bitDepth: 0 }, false],
    [{ container: "m4a", bitDepth: 24 }, true],
    [{ container: "ape" }, true],
  ])("needsConversion(%j) is %s", (track, expected) => {
    expect(needsConversion(track)).toBe(expected)
  })
})

describe("lyrics", () => {
  it("maps synced lines to seconds with end times", async () => {
    const fetch = fetching(ok({ lyricsList: { structuredLyrics: [{ synced: true, line: [{ start: 1000, value: "a" }, { start: 3000, value: "b" }] }] } }))
    const result = await createSubsonic(fetch).lyrics(account, "x")
    expect(result.synchronized).toBe(true)
    expect(result.text).toBe("a\nb")
    expect(result.timestamps[0]).toEqual({ startTime: 1, endTime: 3, text: "a" })
  })
  it("is null when the server has none", async () => {
    expect(await createSubsonic(fetching(ok({ lyricsList: {} }))).lyrics(account, "x")).toBeNull()
  })
})

describe("normalizeUrl with an address copied from the browser", () => {
  const { normalizeUrl } = createSubsonic()
  it("drops the web player's part", () => {
    expect(normalizeUrl("http://h:4533/app/#/login")).toBe("http://h:4533")
    expect(normalizeUrl("https://h/music/app/#/album/all")).toBe("https://h/music")
    expect(normalizeUrl("https://h/app")).toBe("https://h/app")
  })
})

describe("streamRequest with a forced conversion", () => {
  it("asks for FLAC even for a format the browser normally plays", () => {
    const account = { url: "http://h", username: "u", secret: { t: "t", s: "s" } }
    const { url, converted } = createSubsonic().streamRequest(account, { remoteId: "1", container: "flac" }, { convert: true })
    expect(url).toContain("format=flac")
    expect(converted).toBe(true)
  })
})
