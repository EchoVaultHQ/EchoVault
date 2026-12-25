// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { buildServerStreamResponse, getServerLyrics } from "./stream.js"
import { fetchLyricsFromLrclib } from "../utils/lrclibClient.js"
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

  it("still looks online when the server's lyrics call fails", async () => {
    const service = { streamTarget: () => target({ lyrics: async () => { throw new Error("server error 0") } }) }
    expect(await getServerLyrics(service, "server://1/x")).toMatchObject({ text: "online", source: "online" })
  })

  it("retries with the first artist when the joined artist string finds nothing", async () => {
    fetchLyricsFromLrclib.mockResolvedValueOnce({ lyrics: null, reason: "not-found" })
    const joined = { ...target(), track: { remoteId: "x", title: "T", artist: "A/ B • A" } }
    expect(await getServerLyrics({ streamTarget: () => joined }, "server://1/x")).toMatchObject({ source: "online" })
    expect(fetchLyricsFromLrclib).toHaveBeenLastCalledWith(expect.objectContaining({ artist: "A" }))
  })
})

describe("a FLAC with an embedded picture Chromium cannot read", () => {
  const block = (type, body, last = false) =>
    Buffer.concat([Buffer.from([(last ? 0x80 : 0) | type, body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body])
  const info = Buffer.alloc(34, 1)
  const frames = Buffer.from("0123456789".repeat(50))
  const file = Buffer.concat([Buffer.from("fLaC"), block(0, info), block(6, Buffer.alloc(200_000), true), frames])
  const clean = Buffer.concat([Buffer.from("fLaC"), block(0, info, true), frames])

  const upstream = vi.fn(async (url, { headers }) => {
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(headers.Range ?? "bytes=0-")
    const end = Math.min(to ? Number(to) : file.length - 1, file.length - 1)
    return new Response(file.subarray(Number(from), end + 1), {
      status: headers.Range ? 206 : 200,
      headers: { "content-type": "audio/flac", "content-range": `bytes ${from}-${end}/${file.length}` },
    })
  })
  const resolve = () => ({
    adapter: { streamRequest: () => ({ url: "http://h/x", headers: {}, converted: false }) },
    account: {},
    track: { container: "flac", file_size: file.length },
  })
  const get = async (range) => {
    const res = await buildServerStreamResponse("echovault-audio://server/1/pic", range, { resolve, fetchImpl: upstream })
    return { res, body: Buffer.from(await res.arrayBuffer()) }
  }

  it("is served without the picture", async () => {
    const { res, body } = await get(null)
    expect(res.status).toBe(200)
    expect(res.headers.get("content-length")).toBe(String(clean.length))
    expect(body.equals(clean)).toBe(true)
  })

  it("answers ranges in the cleaned file's positions", async () => {
    for (const [from, to] of [[0, 9], [30, 60], [100, 120]]) {
      const { res, body } = await get(`bytes=${from}-${to}`)
      expect(res.status).toBe(206)
      expect(res.headers.get("content-range")).toBe(`bytes ${from}-${to}/${clean.length}`)
      expect(body.equals(clean.subarray(from, to + 1))).toBe(true)
    }
  })
})
