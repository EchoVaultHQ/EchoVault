import { fetchWithRedirects } from "./appleClient.js"
import { describe, expect, it, vi } from "vitest"
import { buildAppleEncResponse, createApplePlayback, parsePlaylist } from "./applePlayback.js"

const KEY = "data:;base64,AAAAABozqhkAHa+aTGXMNg=="
const BASE = "https://aod.itunes.apple.com/a/b/playlist.m3u8"
const PLAYLIST = `#EXTM3U
#EXT-X-MAP:URI="audio.mp4"
#EXT-X-KEY:METHOD=ISO-23001-7,URI="${KEY}"
audio.mp4
`
const FAIRPLAY = `#EXTM3U
#EXT-X-MAP:URI="audio.mp4"
#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://itunes.apple.com/P0/s1/e1",KEYFORMAT="com.apple.streamingkeydelivery"
`

const asset = (flavor, URL = BASE) => ({ flavor, URL })
const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } })

function setup({ assets = [asset("28:ctrp256")], songId = "999", license = { license: "AQID" }, playlist = PLAYLIST } = {}) {
  const calls = []
  const fetchImpl = vi.fn(async (url, options) => {
    calls.push({ url, ...options })
    if (url.endsWith("/webPlayback")) return json({ songList: [{ songId, assets }] })
    if (url.endsWith("/acquireWebPlaybackLicense")) return json(license)
    return new Response(playlist)
  })
  const client = { getCredentials: async () => ({ devToken: "dev", mediaUserToken: "mut" }) }
  return { playback: createApplePlayback({ client, fetchImpl }), calls }
}

describe("parsePlaylist", () => {
  it("takes the CENC key and resolves the mapped file", () => {
    const parsed = parsePlaylist(PLAYLIST, BASE)
    expect(parsed.fileUrl).toBe("https://aod.itunes.apple.com/a/b/audio.mp4")
    expect(parsed.keyUri).toBe(KEY)
    expect(parsed.keyId).toHaveLength(16)
  })

  it("refuses a FairPlay-only playlist", () => {
    expect(parsePlaylist(FAIRPLAY, BASE)).toBeNull()
  })
})

describe("createApplePlayback", () => {
  it("prefers 28:ctrp256", async () => {
    const { playback } = setup({ assets: [asset("32:ctrp64"), asset("28:ctrp256")] })
    const info = await playback.resolve("123")
    expect(info).toMatchObject({ kbps: 256, codec: "aac", mime: 'audio/mp4; codecs="mp4a.40.2"' })
    expect(info.keyId).toBeInstanceOf(Uint8Array)
    expect(playback.assetUrl("123")).toBe("https://aod.itunes.apple.com/a/b/audio.mp4")
  })

  it("falls back to 32:ctrp64", async () => {
    const { playback } = setup({ assets: [asset("32:ctrp64")] })
    await expect(playback.resolve("123")).resolves.toMatchObject({ kbps: 64, codec: "he-aac" })
  })

  it("throws when only FairPlay flavours exist", async () => {
    const { playback } = setup({ assets: [asset("32:cbcp64")] })
    await expect(playback.resolve("123")).rejects.toThrow()
  })

  it("licenses under the songId web playback named", async () => {
    const { playback, calls } = setup()
    await playback.resolve("123")
    const license = await playback.license("123", new Uint8Array([9, 9]))
    expect([...license]).toEqual([1, 2, 3])
    const sent = JSON.parse(calls.at(-1).body)
    expect(sent).toEqual({
      challenge: "CQk=",
      "key-system": "com.widevine.alpha",
      uri: KEY,
      adamId: "999",
      isLibrary: false,
      "user-initiated": true,
    })
    expect(calls.at(-1).headers["X-Apple-Music-User-Token"]).toBe("mut")
  })

  it("reports a refused license", async () => {
    const { playback } = setup({ license: { errorCode: -1002 } })
    await playback.resolve("123")
    await expect(playback.license("123", new Uint8Array([1]))).rejects.toMatchObject({ code: "LICENSE_REFUSED" })
  })

  it.each(["http://aod.itunes.apple.com/p.m3u8", "https://evil.example/p.m3u8"])(
    "refuses the asset url %s",
    async (url) => {
      const { playback, calls } = setup({ assets: [asset("28:ctrp256", url)] })
      await expect(playback.resolve("123")).rejects.toThrow("refused")
      expect(calls.map((c) => c.url)).not.toContain(url)
    }
  )

  it("refuses a playlist that maps to a foreign file", async () => {
    const { playback } = setup({ playlist: PLAYLIST.replace('URI="audio.mp4"', 'URI="https://evil.example/a.mp4"') })
    await expect(playback.resolve("123")).rejects.toThrow("refused")
  })

  it("rejects ids and challenges it should not forward", async () => {
    const { playback, calls } = setup()
    await expect(playback.resolve("../1")).rejects.toThrow()
    await expect(playback.license("123", new Uint8Array([1]))).rejects.toThrow()
    await playback.resolve("123")
    await expect(playback.license("123", "text")).rejects.toThrow()
    expect(calls.filter((c) => c.url.endsWith("License"))).toHaveLength(0)
  })

  it("keeps only the last four tracks", async () => {
    const { playback } = setup()
    for (const id of ["1", "2", "3", "4", "5"]) await playback.resolve(id)
    expect(() => playback.assetUrl("1")).toThrow()
    expect(playback.assetUrl("5")).toContain("audio.mp4")
  })
})

describe("buildAppleEncResponse", () => {
  const playback = { assetUrl: () => "https://aod.itunes.apple.com/a/b/audio.mp4" }
  const upstream = () =>
    vi.fn(async () => new Response("abcd", { status: 206, headers: { "content-range": "bytes 0-3/10", "content-length": "4" } }))

  it("forwards the range and exposes the total size to the renderer", async () => {
    const fetchImpl = upstream()
    const res = await buildAppleEncResponse("echovault-audio://apple-enc/123", "bytes=0-3", { playback, fetchImpl })
    expect(fetchImpl.mock.calls[0][1].headers.Range).toBe("bytes=0-3")
    expect(res.status).toBe(206)
    expect(res.headers.get("content-range")).toBe("bytes 0-3/10")
    expect(res.headers.get("access-control-allow-origin")).toBe("*")
    expect(res.headers.get("access-control-expose-headers")).toBe("Content-Range")
    expect(await res.text()).toBe("abcd")
  })

  it("answers 404 for a track that was not resolved", async () => {
    const fetchImpl = upstream()
    const unknown = { assetUrl: () => { throw new Error("apple :: track was not resolved") } }
    const res = await buildAppleEncResponse("echovault-audio://apple-enc/9", null, { playback: unknown, fetchImpl })
    expect(res.status).toBe(404)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("answers 502 when the CDN cannot be reached", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("offline") })
    const res = await buildAppleEncResponse("echovault-audio://apple-enc/123", null, { playback, fetchImpl })
    expect(res.status).toBe(502)
  })
})

describe("refused hosts", () => {
  it("never puts the signed URL into the error", async () => {
    const url = "https://evil.example/asset.m4a?token=SECRET"
    const failure = await fetchWithRedirects(vi.fn(), url, {}, new Set()).catch((err) => err)
    expect(failure.message).toContain("evil.example")
    expect(failure.message).not.toContain("SECRET")
  })
})
