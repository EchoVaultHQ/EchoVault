// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { buildYouTubeStreamResponse } from "./stream.js"

vi.mock("../../logger.js", () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const MIB = 1024 * 1024
const file = Buffer.alloc(MIB * 2.5)
for (let i = 0; i < file.length; i++) file[i] = i % 251

const URL_ = "echovault-audio://youtube/abcdefghijk"
const CLIENTS = ["VISIONOS", "IOS"]
const resolver = (length = () => file.length) =>
  vi.fn(async (_id, { skip = [] } = {}) => {
    const client = CLIENTS.find((c) => !skip.includes(c))
    if (!client) throw Object.assign(new Error("none"), { code: "unavailable" })
    return { url: `https://cdn/${client}`, userAgent: `ua-${client}`, length: length(client), mime: "audio/mp4", client }
  })

// `refuse(start, url)` decides which requests the host answers with 403.
const host = (refuse = () => false) =>
  vi.fn(async (url, { headers }) => {
    const [, from, to] = headers.Range.match(/bytes=(\d+)-(\d+)/).map(Number)
    if (refuse(from, url)) return new Response(null, { status: 403 })
    return new Response(file.subarray(from, to + 1), { status: 206 })
  })

// a fresh id per test keeps the resolved-url cache out of the way
let n = 0
const next = () => `echovault-audio://youtube/vid${String(++n).padStart(8, "0")}`
const bytes = async (response) => Buffer.from(await response.arrayBuffer())
const asked = (fetchImpl) =>
  fetchImpl.mock.calls.map(([, { headers }]) => headers.Range.slice(6).split("-").map(Number))

describe("buildYouTubeStreamResponse", () => {
  it("reads the whole file in bounded chunks", async () => {
    const fetchImpl = host()
    const res = await buildYouTubeStreamResponse(next(), "bytes=0-", { resolve: resolver(), fetchImpl })
    expect(res.status).toBe(206)
    expect(res.headers.get("content-range")).toBe(`bytes 0-${file.length - 1}/${file.length}`)
    expect(res.headers.get("content-type")).toBe("audio/mp4")
    expect(res.headers.get("access-control-allow-origin")).toBe("*")
    expect((await bytes(res)).equals(file)).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(asked(fetchImpl).every(([from, to]) => to - from + 1 <= MIB)).toBe(true)
    expect(fetchImpl.mock.calls[0][1].headers["User-Agent"]).toBe("ua-VISIONOS")
    expect(fetchImpl.mock.calls[0][1].headers.Origin).toBe("https://www.youtube.com")
  })

  it("starts upstream where the seek lands", async () => {
    const fetchImpl = host()
    const res = await buildYouTubeStreamResponse(next(), "bytes=2000000-", { resolve: resolver(), fetchImpl })
    expect((await bytes(res)).equals(file.subarray(2000000))).toBe(true)
    expect(asked(fetchImpl)[0][0]).toBe(2000000)
  })

  it("moves to a fresh session when this one is capped at the first chunk", async () => {
    let sessions = 0
    const resolve = vi.fn(async (_id, { stale } = {}) => {
      if (stale === undefined || stale === sessions) sessions++
      return { url: `https://cdn/${sessions}`, userAgent: "ua", length: file.length, mime: "audio/mp4", client: "VISIONOS", session: sessions }
    })
    // the first three sessions only serve the first chunk
    const fetchImpl = host((from, url) => from >= MIB && Number(url.split("/").pop()) <= 3)
    const res = await buildYouTubeStreamResponse(next(), "bytes=0-", { resolve, fetchImpl })
    expect((await bytes(res)).equals(file)).toBe(true)
    expect(sessions).toBe(4)
    expect(resolve.mock.calls.every(([, o]) => !o?.skip?.length)).toBe(true)
  })

  it("asks fresh sessions of the same client, then the next one, from the same byte", async () => {
    const resolve = resolver()
    const fetchImpl = host((from, url) => from >= MIB && url.endsWith("VISIONOS"))
    const res = await buildYouTubeStreamResponse(next(), "bytes=0-", { resolve, fetchImpl })
    expect((await bytes(res)).equals(file)).toBe(true)
    expect(resolve.mock.calls.map(([, o]) => o?.skip ?? [])).toEqual([[], [], [], [], [], ["VISIONOS"]])
  })

  it("fails the stream when the renewed file differs", async () => {
    const resolve = resolver((c) => (c === "IOS" ? 5 : file.length))
    const fetchImpl = host((from, url) => from >= MIB && url.endsWith("VISIONOS"))
    const res = await buildYouTubeStreamResponse(next(), "bytes=0-", { resolve, fetchImpl })
    await expect(res.arrayBuffer()).rejects.toThrow()
  })

  it("gives up when every client refuses the same byte", async () => {
    const fetchImpl = host((from) => from >= MIB)
    const res = await buildYouTubeStreamResponse(next(), "bytes=0-", { resolve: resolver(), fetchImpl })
    await expect(res.arrayBuffer()).rejects.toThrow()
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(12)
  })

  it("answers 502 when nothing resolves", async () => {
    const resolve = vi.fn(async () => { throw new Error("gated") })
    expect((await buildYouTubeStreamResponse(next(), null, { resolve })).status).toBe(502)
  })

  it("rejects an id that is not a video id without resolving it", async () => {
    const resolve = resolver()
    const res = await buildYouTubeStreamResponse(`${URL_}%2F..`, null, { resolve })
    expect(res.status).toBe(404)
    expect(resolve).not.toHaveBeenCalled()
  })

  it("answers 416 past the end", async () => {
    const res = await buildYouTubeStreamResponse(next(), `bytes=${file.length}-`, { resolve: resolver(), fetchImpl: host() })
    expect(res.status).toBe(416)
  })
})
