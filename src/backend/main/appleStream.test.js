import { describe, it, expect, vi } from "vitest"
import { buildAppleAudioResponse } from "./appleStream.js"

const URL_BASE = "echovault-audio://apple/"
const client = () => ({ getWebPlaybackUrl: vi.fn().mockResolvedValue("https://cdn.example/a.m4a") })

describe("buildAppleAudioResponse", () => {
  it("proxies a library upload with its byte range", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response("abcd", { status: 206, headers: { "content-type": "audio/mp4", "content-range": "bytes 0-3/10" } })
    )
    const res = await buildAppleAudioResponse(`${URL_BASE}i.abc`, "bytes=0-3", { getClient: client, fetchImpl })

    expect(res.status).toBe(206)
    expect(res.headers.get("content-range")).toBe("bytes 0-3/10")
    expect(fetchImpl).toHaveBeenCalledWith("https://cdn.example/a.m4a", { headers: { Range: "bytes=0-3" } })
  })

  it("serves nothing but library uploads", async () => {
    const fetchImpl = vi.fn()
    const res = await buildAppleAudioResponse(`${URL_BASE}123`, undefined, { getClient: client, fetchImpl })

    expect(res.status).toBe(400)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
