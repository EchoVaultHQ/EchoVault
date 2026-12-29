import { describe, expect, it } from "vitest"
import { albumsOf, byCountry, byGenre, formatsOf, playOrder, summarise, topPlayed, yearColumns } from "./library.js"

const track = (over) => ({ file_path: "/m/a/1.flac", artist: "Björk", album: "Post", duration: 100, genres: [], year: null, ...over })
const tracks = [
  track({ genres: ["Pop"], year: 1995, artist_cover: "artist.jpg" }),
  track({ file_path: "/m/a/2.flac", artist: "Björk;Guest", genres: ["Pop", "IDM"], duration: 300 }),
  track({ file_path: "/m/b/1.flac", artist: "Nobody" }),
]

describe("library figures", () => {
  it("groups tracks by the country of the first credited artist", () => {
    const groups = byCountry(tracks, { "björk": "IS" })
    expect([...groups.keys()]).toEqual(["IS"])
    expect(groups.get("IS")).toHaveLength(2)
  })

  it("counts genres, albums and artists", () => {
    expect(byGenre(tracks).map((g) => [g.name, g.count])).toEqual([["Pop", 2], ["IDM", 1]])
    expect(albumsOf(tracks)).toHaveLength(2)
    expect(albumsOf(tracks)[0]).toMatchObject({ title: "Post", artist: "Björk", year: 1995, cover: "artist.jpg" })
    expect(summarise(tracks)).toMatchObject({ tracks: 3, albums: 2, artists: 2, genres: 2, longest: tracks[1] })
  })
})

describe("stats helpers", () => {
  const at = (year) => ({ year })

  it("uses single years when they fit and wider spans when they don't", () => {
    const albums = [at(1958), at(1959), at(2024)]
    expect(yearColumns(albums, 4000)).toHaveLength(67)
    const tight = yearColumns(albums, 700)
    expect(tight).toHaveLength(14)
    expect(tight[0]).toMatchObject({ from: 1955, to: 1959, albums: [at(1958), at(1959)] })
    expect(yearColumns([at(2020)], 700)).toHaveLength(1)
    expect(yearColumns([], 700)).toEqual([])
  })

  it("orders an album by disc and track, not by file name or guest credit", () => {
    const song = (file, track, disc = 1, artist = "A") => ({ file_path: `/m/x/${file}`, album: "X", artist, disc, track })
    const list = [song("10.flac", 3), song("2.flac", 2, 1, "Z"), song("b.flac", 1, 2), song("a.flac", 1)]
    expect(playOrder(list).map((s) => s.file_path.slice(5))).toEqual(["a.flac", "2.flac", "10.flac", "b.flac"])
  })

  it("ranks plays and counts formats", () => {
    const list = [
      { title: "a", file_path: "/a.flac", noOfPlays: 2 },
      { title: "b", file_path: "/b.flac", noOfPlays: 5 },
      { title: "c", file_path: "youtube://c", source: "youtube" },
    ]
    expect(topPlayed(list).map((s) => s.title)).toEqual(["b", "a"])
    expect(formatsOf(list)).toEqual([{ name: "FLAC", count: 2 }, { name: "streamed", count: 1 }])
  })
})
