// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { buildServerStreamResponse, getServerLyrics } from "./stream.js"
import { isServerPath, parseServerPath, serverStreamUrl } from "../../frontend/utils/sourcePath.js"

vi.mock("../utils/lrclibClient.js", () => ({
  fetchLyricsFromLrclib: vi.fn(async () => ({ lyrics: { text: "online", timestamps: null, synchronized: false } })),
}))

const target = (over = {}) => ({
  account: {},
  track: { remoteId: "x", title: "T", artist: "A" },
  adapter: {
    streamRequest: (_a, track, { timeOffset }) => ({ url: `up:${track.remoteId}:${timeOffset}`, headers: { "X-A": "1" } }),
    lyrics: async () => null,
    ...over,
  },
})

describe("server paths", () => {
  it.each(["a/b", "a?b", "a%b", "a b"])("carries the id %j to the request", async (id) => {
    const path = `server://3/${id}`
    expect(parseServerPath(path)).toEqual({ serverId: 3, remoteId: id })
    const resolve = vi.fn(() => null)
    await buildServerStreamResponse(serverStreamUrl(path), null, { resolve })
    expect(resolve).toHaveBeenCalledWith(3, id)
  })
  it("knows what is not a server path", () => {
    expect(isServerPath("/m/a.flac")).toBe(false)
    expect(parseServerPath("apple://1")).toBeNull()
  })
})

describe("buildServerStreamResponse", () => {
  const url = "echovault-audio://server/1/x"

  it("forwards the range and passes the reply through unbuffered", async () => {
    // A body that never ends: the response must not wait for it.
    const body = new ReadableStream({ start: (c) => c.enqueue(new Uint8Array([1])) })
    const fetchImpl = vi.fn(async () => new Response(body, { status: 206, headers: { "content-type": "audio/flac", "content-range": "bytes 5-9/10", "content-length": "5", "set-cookie": "no" } }))
    const res = await buildServerStreamResponse(`${url}?t=30`, "bytes=5-", { resolve: () => target(), fetchImpl })
    expect(fetchImpl.mock.calls[0]).toEqual(["up:x:30", { headers: { "X-A": "1", Range: "bytes=5-" } }])
    expect(res.status).toBe(206)
    expect(res.headers.get("content-range")).toBe("bytes 5-9/10")
    expect(res.headers.get("content-type")).toBe("audio/flac")
    expect(res.headers.get("access-control-allow-origin")).toBe("*")
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it.each([
    ["an unknown server", 404, null, null],
    ["an unreachable server", 502, target(), () => Promise.reject(new TypeError("x"))],
    ["a Subsonic error body", 502, target(), async () => new Response("{}", { headers: { "content-type": "application/json" } })],
  ])("answers %s with %i", async (_name, status, found, fetchImpl) => {
    const res = await buildServerStreamResponse(url, null, { resolve: () => found, fetchImpl })
    expect(res.status).toBe(status)
  })
})

describe("getServerLyrics", () => {
  it("prefers the server, then looks online", async () => {
    const service = { streamTarget: () => target({ lyrics: async () => ({ text: "srv", timestamps: null, synchronized: false }) }) }
    expect(await getServerLyrics(service, "server://1/x")).toMatchObject({ text: "srv", source: "server" })
    const none = { streamTarget: () => target() }
    expect(await getServerLyrics(none, "server://1/x")).toMatchObject({ text: "online", source: "online" })
    expect(await getServerLyrics(none, "server://1/x", { fetchOnline: false })).toMatchObject({ text: null })
  })
})

describe("a forced conversion", () => {
  it("is passed on to the adapter", async () => {
    const streamRequest = vi.fn(() => ({ url: "http://h/x", headers: {} }))
    const resolve = () => ({ adapter: { streamRequest }, account: {}, track: {} })
    const fetchImpl = async () => new Response("a", { headers: { "content-type": "audio/flac" } })
    await buildServerStreamResponse("echovault-audio://server/1/x?convert=1", null, { resolve, fetchImpl })
    expect(streamRequest).toHaveBeenCalledWith({}, {}, { timeOffset: 0, convert: true })
  })
})
