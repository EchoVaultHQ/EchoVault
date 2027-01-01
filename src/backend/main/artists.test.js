import { describe, it, expect, beforeEach } from "vitest"
import { createTestDb } from "../db/testDb.js"
import { getArtists, getTracksByArtist } from "./artists.js"
import { LINK_ENHANCED_ORIGINS } from "../db/queries.js"
import { albumKey } from "../../frontend/utils/album.js"

let db

beforeEach(() => {
  db = createTestDb()
})

describe("getArtists", () => {
  it("returns artists ordered by name", () => {
    db.prepare("INSERT INTO artists (name) VALUES (?)").run("Zeta")
    db.prepare("INSERT INTO artists (name) VALUES (?)").run("Alpha")

    const result = getArtists(db)

    expect(result.map((a) => a.name)).toEqual(["Alpha", "Zeta"])
  })
})

describe("getArtists facts", () => {
  const add = (artistId, path, album, duration) =>
    db
      .prepare("INSERT INTO tracks (artist_id, file_path, title, album, artist, duration) VALUES (?, ?, ?, ?, ?, ?)")
      .run(artistId, path, path, album, "x", duration)

  it("counts tracks, albums and duration, and flags lossy files", () => {
    const id = db.prepare("INSERT INTO artists (name) VALUES (?)").run("Joni").lastInsertRowid
    add(id, "/m/a.flac", "Blue", 100)
    add(id, "/m/b.FLAC", "Blue", 50)
    add(id, "/m/c.mp3", "Hejira", 30)

    const [row] = getArtists(db)

    expect(row).toMatchObject({ track_count: 3, album_count: 2, total_duration: 180, lossy_count: 1 })
    expect(row.last_track_id).toBeGreaterThan(0)
  })

  it("keeps an artist without tracks, with zero counts", () => {
    db.prepare("INSERT INTO artists (name) VALUES (?)").run("Empty")
    const [row] = getArtists(db)
    expect(row).toMatchObject({ name: "Empty", track_count: 0, album_count: 0, total_duration: 0, lossy_count: 0 })
  })
})

describe("several artists in one tag", () => {
  it("lists the song under each and drops the combined artist", () => {
    const combined = db.prepare("INSERT INTO artists (name) VALUES ('The Weeknd;Anitta')").run().lastInsertRowid
    db.prepare("INSERT INTO tracks (artist_id, file_path, title, artist) VALUES (?, '/a.mp3', 'S', 'The Weeknd;Anitta')").run(combined)

    const artists = getArtists(db)

    expect(artists.map((a) => [a.name, a.track_count])).toEqual([["Anitta", 1], ["The Weeknd", 1]])
    for (const a of artists) expect(getTracksByArtist(db, a.id)).toHaveLength(1)
    expect(getArtists(db)).toHaveLength(2)
  })
})

describe("enhanced copies", () => {
  it("share the original's album", () => {
    const add = db.prepare("INSERT INTO tracks (file_path, title, album, artist) VALUES (?, ?, 'X', 'A')")
    add.run("/music/a.mp3", "S")
    add.run("/enhanced/a.flac", "S (Enhanced)")
    db.prepare(LINK_ENHANCED_ORIGINS).run()

    const [original, enhanced] = db.prepare("SELECT * FROM tracks ORDER BY id").all()

    expect(albumKey(enhanced)).toBe(albumKey(original))
  })
})

describe("getTracksByArtist", () => {
  it("returns only that artist's tracks, ordered by album then title", () => {
    const artistId = db.prepare("INSERT INTO artists (name) VALUES (?)").run("Artist A").lastInsertRowid
    const otherArtistId = db.prepare("INSERT INTO artists (name) VALUES (?)").run("Artist B").lastInsertRowid

    db.prepare(
      "INSERT INTO tracks (artist_id, file_path, title, album, artist) VALUES (?, ?, ?, ?, ?)"
    ).run(artistId, "/music/b.mp3", "Song B", "Album 1", "Artist A")
    db.prepare(
      "INSERT INTO tracks (artist_id, file_path, title, album, artist) VALUES (?, ?, ?, ?, ?)"
    ).run(artistId, "/music/a.mp3", "Song A", "Album 1", "Artist A")
    db.prepare(
      "INSERT INTO tracks (artist_id, file_path, title, album, artist) VALUES (?, ?, ?, ?, ?)"
    ).run(otherArtistId, "/music/c.mp3", "Song C", "Album 1", "Artist B")

    const result = getTracksByArtist(db, artistId)

    expect(result.map((t) => t.title)).toEqual(["Song A", "Song B"])
    expect(result.every((t) => t.artist_id === artistId)).toBe(true)
  })
})
