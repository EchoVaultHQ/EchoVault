import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createLibrary } from "./library.js"
import { createStore, SCHEMA } from "./store.js"

let db, libraryDb, store, parse, library
beforeEach(() => {
  db = new DatabaseSync(":memory:")
  db.exec(SCHEMA)
  store = createStore(db)
  libraryDb = new DatabaseSync(":memory:")
  libraryDb.exec("CREATE TABLE tracks (file_path TEXT, artist TEXT, server_id INTEGER, shadowed_by INTEGER, file_mtime INTEGER, artist_id INTEGER)")
  libraryDb.exec("CREATE TABLE artists (id INTEGER, cover TEXT); INSERT INTO artists VALUES (1, 'echovault://bjork.jpg')")
  const add = libraryDb.prepare("INSERT INTO tracks VALUES (?, ?, ?, ?, 1, ?)")
  add.run("/a.flac", "Björk;Guest", null, null, 1)
  add.run("server://1/x", "Unknown Artist", 1, null, null)
  add.run("/hidden.flac", "Hidden", null, 1, null)
  parse = vi.fn(async () => ({ common: { genre: ["Pop; Art Pop"], year: 1997 } }))
  library = createLibrary({ libraryDb, store, parse })
})

describe("library", () => {
  it("reads genre and year from local files, once", async () => {
    library.tracks()
    await library.settled()
    const [track, server] = library.tracks()
    expect(track).toMatchObject({ genres: ["Pop", "Art Pop"], year: 1997, artist_cover: "echovault://bjork.jpg" })
    expect(server).toMatchObject({ genres: [], year: null })
    expect(parse).toHaveBeenCalledTimes(1)
  })

  it("places a playing artist from any source, ahead of the library queue", () => {
    library.tracks()
    expect(library.playing("Rosalía • Guest", "youtube://x")).toMatchObject({ name: "Rosalía", country: null, checked: false })
    expect(store.pendingArtists()).toEqual(["Rosalía", "Björk"])
    store.saveArtist({ name: "Rosalía", country: "ES", status: "found" })
    expect(library.playing("Rosalía", "apple://1")).toMatchObject({ country: "ES", checked: true })
    expect(library.playing("Unknown Artist", "/b.flac")).toBe(null)
  })

  it("counts streamed songs, asking YouTube for the year once", async () => {
    const releaseOf = vi.fn(async () => ({ album: "Bad Newz", year: 2024 }))
    library = createLibrary({ libraryDb, store, parse, releaseOf })
    const song = { file_path: "youtube://x", source: "youtube", video_id: "x", title: "Tauba", artist: "Karan", album: "", coverDataUrl: "https://c" }
    await library.played(song)
    await library.played(song)
    await library.played({ file_path: "apple://1", source: "apple", title: "A", artist: "B", releaseDate: "2017-01-06", genres: ["Pop"] })
    await library.played({ file_path: "/local.flac", title: "no" })
    const streamed = library.tracks().filter((t) => t.source)
    expect(streamed).toMatchObject([
      { file_path: "youtube://x", year: 2024, album: "Bad Newz", cover: "https://c" },
      { file_path: "apple://1", year: 2017, album: "A", genres: ["Pop"] },
    ])
    expect(releaseOf).toHaveBeenCalledTimes(1)
  })

  it("falls back to the artist's genres only for songs without their own", async () => {
    store.saveArtist({ name: "Björk", country: "IS", status: "found", genres: ["Art Pop"] })
    store.saveArtist({ name: "Karan", status: "found", genres: ["Bhangra"] })
    await library.played({ file_path: "youtube://x", source: "youtube", title: "T", artist: "Karan • Other" })
    await library.played({ file_path: "apple://1", source: "apple", title: "A", artist: "Karan", genres: ["Pop"] })
    const genres = () => library.tracks().map((t) => t.genres)
    expect(genres()).toEqual([["Art Pop"], [], ["Bhangra"], ["Pop"]])
    await library.settled()
    expect(genres()[0]).toEqual(["Pop", "Art Pop"]) // its own tags, once read
  })

  it("queues library artists for lookup and maps their countries", () => {
    library.tracks()
    expect(store.pendingArtists()).toEqual(["Björk"])
    store.saveArtist({ name: "Björk", country: "IS", status: "found" })
    expect(library.status()).toMatchObject({ countries: { "björk": "IS" }, artists: 1, checked: 1 })
  })
})
