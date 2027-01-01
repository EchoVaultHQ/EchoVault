import { describe, it, expect, beforeEach } from "vitest"
import { createTestDb } from "../db/testDb.js"
import { matchTracks } from "./matchTracks.js"

let db
const add = (file_path, title, artist, duration, content_hash = null) =>
  db
    .prepare("INSERT INTO tracks (file_path, title, artist, duration, content_hash) VALUES (?,?,?,?,?)")
    .run(file_path, title, artist, duration, content_hash).lastInsertRowid

beforeEach(() => (db = createTestDb()))

describe("matchTracks", () => {
  it("matches by path (NFC), duplicate copy, hash, then artist+title+duration", () => {
    const a = add("/m/cafe\u0301.mp3", "A", "X", 100)
    const b = add("/m/b.mp3", "B", "X", 100, "h1")
    const c = add("/m/c.mp3", "Song", "Y", 200)
    db.prepare("INSERT INTO track_locations (track_id, file_path) VALUES (?, ?)").run(a, "/copy/a.mp3")
    const { matched, unmatched } = matchTracks(db, [
      { path: "/m/caf\u00e9.mp3" },
      { path: "/copy/a.mp3" },
      { path: "/gone/b.mp3", hash: "h1" },
      { path: "/gone/c.mp3", title: "song", artist: "y", duration: 201 },
      { path: "/gone/c.mp3", title: "Song", artist: "Y", duration: 250 },
    ])
    expect(matched.map((m) => m.trackId)).toEqual([a, a, b, c])
    expect(unmatched).toHaveLength(1)
  })

  it("leaves an ambiguous title unmatched", () => {
    add("/m/1.mp3", "Song", "Y", 200)
    add("/m/2.mp3", "Song", "Y", 200)
    expect(matchTracks(db, [{ title: "Song", artist: "Y", duration: 200 }]).matched).toEqual([])
  })

  it("returns the shown copy for a hidden one", () => {
    const shown = add("/m/s.mp3", "S", "Z", 1)
    const hidden = add("/m/h.mp3", "S", "Z", 1)
    db.prepare("UPDATE tracks SET shadowed_by = ? WHERE id = ?").run(shown, hidden)
    expect(matchTracks(db, [{ path: "/m/h.mp3" }]).matched[0].trackId).toBe(shown)
  })
})
