// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { getYouTubeLyrics } from "./lyrics.js"

const track = { title: "T", artist: "A • B", album: "Al", duration: 90 }

describe("getYouTubeLyrics", () => {
  it("retries with the first artist and marks the result online", async () => {
    const lookup = vi.fn(async ({ artist }) => ({ lyrics: artist === "A" ? { text: "la" } : null }))
    expect(await getYouTubeLyrics(track, {}, lookup)).toEqual({ text: "la", source: "online" })
    expect(lookup.mock.calls.map(([q]) => q.artist)).toEqual(["A • B", "A"])
  })

  it("looks nothing up when online lyrics are off", async () => {
    const lookup = vi.fn()
    expect((await getYouTubeLyrics(track, { fetchOnline: false }, lookup)).text).toBeNull()
    expect(lookup).not.toHaveBeenCalled()
  })

  it("answers empty when the lookup fails", async () => {
    const lookup = vi.fn().mockRejectedValue(new Error("down"))
    expect((await getYouTubeLyrics(track, {}, lookup)).text).toBeNull()
  })
})
