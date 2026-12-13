import { describe, it, expect } from "vitest"
import {
  artistFacts,
  formatTier,
  sortArtists,
  letterOf,
  letterIndex,
  albumsFromTracks,
  gridWindow,
  columnsFor,
} from "./artistFacts.js"

describe("formatTier", () => {
  it("is empty without tracks, lossless without lossy files, mixed or lossy otherwise", () => {
    expect(formatTier({ track_count: 0 })).toBe("")
    expect(formatTier({ track_count: 5, lossy_count: 0 })).toBe("lossless")
    expect(formatTier({ track_count: 5, lossy_count: 2 })).toBe("mixed")
    expect(formatTier({ track_count: 5, lossy_count: 5 })).toBe("lossy")
  })
})

describe("artistFacts", () => {
  it("defaults missing numbers to zero", () => {
    expect(artistFacts({})).toEqual({ tracks: 0, albums: 0, duration: 0, tier: "" })
    expect(artistFacts({ track_count: 3, album_count: 2, total_duration: 90, lossy_count: 0 })).toEqual({
      tracks: 3,
      albums: 2,
      duration: 90,
      tier: "lossless",
    })
  })
})

describe("sortArtists", () => {
  const list = [
    { name: "beta", track_count: 3, last_track_id: 9 },
    { name: "Alpha", track_count: 9, last_track_id: 2 },
    { name: "Gamma", track_count: 9, last_track_id: 5 },
  ]
  it("sorts by name ignoring case", () => {
    expect(sortArtists(list, "name").map((a) => a.name)).toEqual(["Alpha", "beta", "Gamma"])
  })
  it("sorts by most tracks, ties by name", () => {
    expect(sortArtists(list, "tracks").map((a) => a.name)).toEqual(["Alpha", "Gamma", "beta"])
  })
  it("sorts by most recently added track", () => {
    expect(sortArtists(list, "recent").map((a) => a.name)).toEqual(["beta", "Gamma", "Alpha"])
  })
  it("does not mutate its input", () => {
    const copy = [...list]
    sortArtists(list, "name")
    expect(list).toEqual(copy)
  })
})

describe("letters", () => {
  it("maps names to A-Z or #, folding accents", () => {
    expect(letterOf("Åsa")).toBe("A")
    expect(letterOf("  zeta")).toBe("Z")
    expect(letterOf("2Pac")).toBe("#")
    expect(letterOf("")).toBe("#")
    expect(letterOf("宇多田")).toBe("#")
  })
  it("indexes the first artist of each letter", () => {
    expect(letterIndex([{ name: "Abba" }, { name: "Adele" }, { name: "Bjork" }, { name: "4 Non" }])).toEqual({
      A: 0,
      B: 2,
      "#": 3,
    })
  })
})

describe("albumsFromTracks", () => {
  it("groups by album in order of first appearance and skips untitled ones", () => {
    const tracks = [
      { album: "Blue", coverDataUrl: "c1", title: "a" },
      { album: "Hejira", title: "b" },
      { album: "Blue", title: "c" },
      { album: "", title: "d" },
    ]
    const albums = albumsFromTracks(tracks)
    expect(albums.map((a) => [a.name, a.count])).toEqual([["Blue", 2], ["Hejira", 1]])
    expect(albums[0].coverDataUrl).toBe("c1")
    expect(albums[0].tracks.map((t) => t.title)).toEqual(["a", "c"])
  })
})

describe("gridWindow", () => {
  const base = { count: 100, columns: 4, rowHeight: 100, gap: 10, viewport: 440, overscan: 1 }
  it("renders the top rows plus overscan at the top of the page", () => {
    const w = gridWindow({ ...base, top: 0 })
    expect(w.start).toBe(0)
    expect(w.end).toBe(20) // rows 0..4: ceil(440/110)=4 visible, +1 overscan
    expect(w.padTop).toBe(0)
    expect(w.padBottom).toBe((25 - 5) * 110)
  })
  it("slides the window when scrolled, keeping padding consistent", () => {
    const w = gridWindow({ ...base, top: -1100 }) // 10 rows down
    expect(w.start).toBe(9 * 4)
    expect(w.padTop).toBe(9 * 110)
    expect(w.padTop + (w.end - w.start) / 4 * 110 + w.padBottom).toBe(25 * 110)
  })
  it("handles an empty list and a partial last row", () => {
    expect(gridWindow({ ...base, count: 0, top: 0 })).toMatchObject({ start: 0, end: 0, padTop: 0, padBottom: 0 })
    expect(gridWindow({ ...base, count: 6, top: 0 }).end).toBe(6)
  })
  it("never starts past the last row", () => {
    const w = gridWindow({ ...base, top: -999999 })
    expect(w.start).toBeLessThan(100)
    expect(w.end).toBe(100)
  })
})

describe("columnsFor", () => {
  it("fits as many minimum-width tiles as possible, at least one", () => {
    expect(columnsFor(1000, 180, 12)).toBe(5)
    expect(columnsFor(100, 180, 12)).toBe(1)
  })
})
