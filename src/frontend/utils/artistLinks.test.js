import { describe, it, expect, vi } from "vitest"
import { artistEntries, showArtists } from "./artistLinks.js"
import { albumFormat } from "./album.js"

describe("artist links", () => {
  it("shows and reaches every credited artist", async () => {
    const router = { push: vi.fn() }
    window.api = { getArtists: async () => [{ id: 7, name: "Anitta" }] }
    const track = { artist: "The Weeknd;Anitta", artist_id: 3, file_path: "/a.mp3" }
    const entries = artistEntries((key, p) => p?.name ?? key, router, track)

    expect(showArtists(track.artist)).toBe("The Weeknd, Anitta")
    expect(entries.map((e) => e.label)).toEqual(["The Weeknd", "Anitta"])
    await entries[0].run()
    await entries[1].run()
    expect(router.push.mock.calls).toEqual([["/artists/3"], ["/artists/7"]])
  })
})

describe("albumFormat", () => {
  it("does not let one song speak for a mixed album", () => {
    expect(albumFormat([{ file_path: "/a.mp3" }, { file_path: "/b.flac" }], "Mixed")).toBe("Mixed")
  })
})
