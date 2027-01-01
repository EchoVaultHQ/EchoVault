// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("electron", () => ({ app: { getPath: () => "/tmp", getAppPath: () => "/tmp" }, ipcMain: { handle: vi.fn() } }))

import { createTestDb } from "../db/testDb.js"
import * as q from "../db/queries.js"
import { searchTracks } from "../main/search.js"
import { markDuplicates } from "./duplicates.js"

let db
let n
const add = (over = {}) => {
  const row = { server_id: null, title: "Song", album: "Al", artist: "A. R. Rahman", duration: 200, isLiked: 0, noOfPlays: 0, artist_id: 1, ...over }
  row.file_path = row.server_id ? `server://${row.server_id}/${++n}` : `/m/${++n}.flac`
  return Number(
    db
      .prepare(
        `INSERT INTO tracks (server_id, file_path, title, album, artist, duration, isLiked, noOfPlays, artist_id)
         VALUES (@server_id, @file_path, @title, @album, @artist, @duration, @isLiked, @noOfPlays, @artist_id)`
      )
      .run(row).lastInsertRowid
  )
}
const get = (id) => db.prepare("SELECT * FROM tracks WHERE id = ?").get(id)
const inPlaylist = () => db.prepare("SELECT track_id FROM playlist_tracks").all().map((r) => r.track_id)

beforeEach(() => {
  n = 0
  db = createTestDb()
  db.prepare("INSERT INTO artists (id, name) VALUES (1, 'A. R. Rahman')").run()
  db.prepare("INSERT INTO servers (id, type, url) VALUES (1, 'navidrome', 'http://a'), (2, 'jellyfin', 'http://b')").run()
  db.prepare("INSERT INTO playlists (id, name) VALUES (1, 'P')").run()
})

describe("markDuplicates", () => {
  it("lets the local copy win over a server copy", () => {
    const remote = add({ server_id: 1, duration: 201.5, artist: "a.r. rahman" })
    const local = add()
    markDuplicates(db)
    expect(get(remote).shadowed_by).toBe(local)
    expect(get(local).shadowed_by).toBeNull()
  })

  it("lets the first-connected server win between two servers", () => {
    const second = add({ server_id: 2 })
    const first = add({ server_id: 1 })
    markDuplicates(db)
    expect(get(second).shadowed_by).toBe(first)
  })

  it("moves likes, plays and playlist entries to the winner, once", () => {
    const local = add({ noOfPlays: 1 })
    const remote = add({ server_id: 1, isLiked: 1, noOfPlays: 3 })
    db.prepare("INSERT INTO playlist_tracks (playlist_id, track_id) VALUES (1, ?)").run(remote)
    markDuplicates(db)
    markDuplicates(db)
    expect(get(local)).toMatchObject({ isLiked: 1, noOfPlays: 4 })
    expect(get(remote)).toMatchObject({ isLiked: 1, noOfPlays: 0 }) // the server still has it starred
    expect(inPlaylist()).toEqual([local])
  })

  it.each([
    ["title", { title: "" }],
    ["artist", { artist: "Unknown Artist" }],
    ["album", { album: null }],
    ["duration", { duration: 0 }],
  ])("does not merge songs without a %s", (_name, over) => {
    add(over)
    const remote = add({ server_id: 1, ...over })
    markDuplicates(db)
    expect(get(remote).shadowed_by).toBeNull()
  })

  it("does not merge when durations differ by more than 2 s", () => {
    add()
    const remote = add({ server_id: 1, duration: 202.1 })
    markDuplicates(db)
    expect(get(remote).shadowed_by).toBeNull()
  })

  it("leaves two copies in the same source alone", () => {
    add({ server_id: 1 })
    const second = add({ server_id: 1 })
    markDuplicates(db)
    expect(get(second).shadowed_by).toBeNull()
  })

  it("hands likes, plays and playlists back when the winner is deleted", () => {
    const local = add()
    const remote = add({ server_id: 1, isLiked: 1, noOfPlays: 2 })
    db.prepare("INSERT INTO playlist_tracks (playlist_id, track_id) VALUES (1, ?)").run(remote)
    markDuplicates(db)
    db.prepare("DELETE FROM tracks WHERE id = ?").run(local)
    expect(get(remote)).toMatchObject({ shadowed_by: null, isLiked: 1, noOfPlays: 2 })
    expect(inPlaylist()).toEqual([remote])
  })

  it("skips hidden rows in list, search and artist queries", () => {
    add()
    add({ server_id: 1 })
    markDuplicates(db)
    expect(db.prepare(q.GET_TRACKS).all()).toHaveLength(1)
    expect(searchTracks(db, "song")).toHaveLength(1)
    expect(searchTracks(db, "")).toHaveLength(1)
    expect(searchTracks(db, { query: "", artistId: 1 })).toHaveLength(1)
    expect(db.prepare(q.GET_ARTISTS).all()[0].track_count).toBe(1)
    expect(db.prepare(q.GET_TRACKS_BY_ARTIST).all({ id: 1 })).toHaveLength(1)
    expect(db.prepare(q.GET_TOTAL_TRACK_COUNT).get().total).toBe(1)
  })
})
