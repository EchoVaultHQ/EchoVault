import fs from "fs"
import os from "os"
import path from "path"
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { createTestDb } from "../db/testDb.js"
import { createPlaylist, addTrackToPlaylist, getPlaylistTracks, reorderPlaylist } from "./playlists.js"
import { exportPlaylist, importPlaylist } from "./playlistFiles.js"

let db, dir
const add = (file_path, title, extra = {}) => {
  const id = db.prepare("INSERT INTO tracks (file_path, title, artist, duration) VALUES (?,?,?,?)").run(file_path, title, "X", 10).lastInsertRowid
  for (const [column, value] of Object.entries(extra)) db.prepare(`UPDATE tracks SET ${column} = ? WHERE id = ?`).run(value, id)
  return id
}
const server = () => db.prepare("INSERT INTO servers (type, url) VALUES ('navidrome', 'u')").run().lastInsertRowid
const titles = (id) => getPlaylistTracks(db, id).map((t) => t.title)

beforeEach(() => {
  db = createTestDb()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "m3u-"))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("playlist files", () => {
  it("round-trips a playlist in order under a new name", () => {
    const a = add(path.join(dir, "a.mp3"), "A")
    const b = add(path.join(dir, "b.mp3"), "B")
    const { id } = createPlaylist(db, "Mix")
    addTrackToPlaylist(db, id, a)
    addTrackToPlaylist(db, id, b)
    reorderPlaylist(db, id, [b, a])
    const file = path.join(dir, "mix.m3u8")
    expect(exportPlaylist(db, id, file)).toEqual({ written: 2, skipped: 0 })
    const result = importPlaylist(db, file)
    expect(result).toMatchObject({ name: "Mix (2)", added: 2, unmatched: [] })
    expect(titles(result.playlistId)).toEqual(["B", "A"])
  })

  it("uses the local copy of a server song and counts one without", () => {
    const s = server()
    const shown = add("server://1/x", "Shown", { server_id: s, remote_id: "x", isLiked: 1 })
    add(path.join(dir, "local.mp3"), "Shown", { shadowed_by: shown })
    add("server://1/y", "Only", { server_id: s, remote_id: "y", isLiked: 1 })
    const file = path.join(dir, "liked.m3u8")
    expect(exportPlaylist(db, "liked", file)).toEqual({ written: 1, skipped: 1 })
    const text = fs.readFileSync(file, "utf8")
    expect(text).toContain("\nlocal.mp3\n")
    expect(text).toContain("# Not a local file: X - Only")
    expect(fs.readdirSync(dir)).toEqual(["liked.m3u8"])
  })

  it("creates nothing when no song matches", () => {
    const file = path.join(dir, "none.m3u")
    fs.writeFileSync(file, "ghost.mp3\n")
    expect(importPlaylist(db, file)).toMatchObject({ playlistId: null, added: 0 })
    expect(db.prepare("SELECT COUNT(*) n FROM playlists").get().n).toBe(0)
  })
})
