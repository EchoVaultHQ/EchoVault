import { describe, it, expect, beforeEach } from "vitest"
import { createTestDb } from "../db/testDb.js"
import {
  getPlaylists,
  saveSmartPlaylist,
  createPlaylist,
  getPlaylistTracks,
  addTrackToPlaylist,
  removeTrackFromPlaylist,
  deletePlaylist,
  updatePlaylist,
  getPlaylistIdsForTrack,
  reorderPlaylist,
} from "./playlists.js"

let db

beforeEach(() => {
  db = createTestDb()
})

describe("createPlaylist / getPlaylists", () => {
  it("creates a playlist and returns it with a zero track count", () => {
    const created = createPlaylist(db, "Road Trip")
    expect(created.name).toBe("Road Trip")
    expect(created.track_count).toBe(0)
    expect(created.id).toBeTypeOf("number")
  })

  it("lists playlists with an accurate track_count", () => {
    const playlist = createPlaylist(db, "Road Trip")
    const trackId = db
      .prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)")
      .run("/a.mp3", "A").lastInsertRowid
    addTrackToPlaylist(db, playlist.id, trackId)

    const result = getPlaylists(db)

    expect(result).toHaveLength(1)
    expect(result[0].track_count).toBe(1)
  })
})

describe("getPlaylistTracks", () => {
  it("returns tracks belonging to the playlist, most recently added first", () => {
    const playlist = createPlaylist(db, "Road Trip")
    const trackA = db.prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)").run("/a.mp3", "A").lastInsertRowid
    const trackB = db.prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)").run("/b.mp3", "B").lastInsertRowid
    // Explicit, distinct added_at values — datetime('now') only has second
    // precision, so two inserts in the same test tick would tie and make
    // the DESC ordering assertion non-deterministic.
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, added_at) VALUES (?, ?, ?)"
    ).run(playlist.id, trackA, "2024-01-01 00:00:00")
    db.prepare(
      "INSERT INTO playlist_tracks (playlist_id, track_id, added_at) VALUES (?, ?, ?)"
    ).run(playlist.id, trackB, "2024-01-02 00:00:00")

    const result = getPlaylistTracks(db, playlist.id)

    expect(result.map((t) => t.title)).toEqual(["B", "A"])
  })
})

describe("addTrackToPlaylist", () => {
  it("copies the track's cover onto the playlist when the playlist has none", () => {
    const playlist = createPlaylist(db, "Road Trip")
    const trackId = db
      .prepare("INSERT INTO tracks (file_path, title, cover) VALUES (?, ?, ?)")
      .run("/a.mp3", "A", "/covers/a.jpg").lastInsertRowid

    addTrackToPlaylist(db, playlist.id, trackId)

    expect(db.prepare("SELECT cover FROM playlists WHERE id = ?").get(playlist.id).cover).toBe(
      "/covers/a.jpg"
    )
  })

  it("is idempotent — adding the same track twice does not duplicate the row", () => {
    const playlist = createPlaylist(db, "Road Trip")
    const trackId = db
      .prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)")
      .run("/a.mp3", "A").lastInsertRowid

    addTrackToPlaylist(db, playlist.id, trackId)
    addTrackToPlaylist(db, playlist.id, trackId)

    expect(getPlaylistTracks(db, playlist.id)).toHaveLength(1)
  })
})

describe("removeTrackFromPlaylist", () => {
  it("removes the track from the playlist", () => {
    const playlist = createPlaylist(db, "Road Trip")
    const trackId = db
      .prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)")
      .run("/a.mp3", "A").lastInsertRowid
    addTrackToPlaylist(db, playlist.id, trackId)

    removeTrackFromPlaylist(db, playlist.id, trackId)

    expect(getPlaylistTracks(db, playlist.id)).toHaveLength(0)
  })
})

describe("deletePlaylist", () => {
  it("deletes the playlist", () => {
    const playlist = createPlaylist(db, "Road Trip")

    deletePlaylist(db, playlist.id)

    expect(getPlaylists(db)).toHaveLength(0)
  })
})

describe("updatePlaylist", () => {
  it("renames the playlist", () => {
    const playlist = createPlaylist(db, "Road Trip")

    updatePlaylist(db, playlist.id, "Summer Road Trip")

    expect(getPlaylists(db)[0].name).toBe("Summer Road Trip")
  })
})

describe("getPlaylistIdsForTrack", () => {
  it("returns the ids of every playlist containing the track, and none for others", () => {
    const a = createPlaylist(db, "A")
    const b = createPlaylist(db, "B")
    createPlaylist(db, "C")
    const t1 = db.prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)").run("/1.mp3", "One").lastInsertRowid
    const t2 = db.prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)").run("/2.mp3", "Two").lastInsertRowid
    addTrackToPlaylist(db, a.id, t1)
    addTrackToPlaylist(db, b.id, t1)
    addTrackToPlaylist(db, a.id, t2)
    expect(getPlaylistIdsForTrack(db, t1).sort()).toEqual([a.id, b.id].sort())
    expect(getPlaylistIdsForTrack(db, t2)).toEqual([a.id])
    expect(getPlaylistIdsForTrack(db, 9999)).toEqual([])
  })
})

describe("reorderPlaylist", () => {
  it("keeps the dragged order, with songs added later on top", () => {
    const { id } = createPlaylist(db, "Mix")
    const add = (title) => {
      const track = db.prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)").run(`/m/${title}`, title).lastInsertRowid
      addTrackToPlaylist(db, id, track)
      return track
    }
    const [a, b] = [add("a"), add("b")]
    reorderPlaylist(db, id, [a, b])
    expect(getPlaylistTracks(db, id).map((t) => t.title)).toEqual(["a", "b"])
    add("c")
    expect(getPlaylistTracks(db, id).map((t) => t.title)).toEqual(["c", "a", "b"])
  })
})

describe("smart playlists", () => {
  it("counts and lists what the rules match, and takes no hand-added songs", () => {
    const db = createTestDb()
    const trackId = db.prepare("INSERT INTO tracks (file_path, title, genre) VALUES ('/a', 'a', 'Jazz')").run().lastInsertRowid
    const rules = { rules: [{ field: "genre", op: "is", value: "Jazz" }] }
    const { id } = saveSmartPlaylist(db, { name: " Jazz ", rules })

    expect(getPlaylists(db)).toMatchObject([{ id, name: "Jazz", track_count: 1 }])
    expect(getPlaylistTracks(db, id).map((t) => t.title)).toEqual(["a"])
    expect(() => addTrackToPlaylist(db, id, trackId)).toThrow()

    saveSmartPlaylist(db, { id, name: "None", rules: { rules: [{ field: "year", op: "gte", value: 2000 }] } })
    expect(getPlaylists(db)).toMatchObject([{ id, name: "None", track_count: 0 }])
    expect(() => saveSmartPlaylist(db, { name: "x", rules: { rules: [{ field: "nope" }] } })).toThrow()
  })
})
