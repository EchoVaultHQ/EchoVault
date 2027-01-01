import { describe, it, expect, vi } from "vitest"
import { createTestDb } from "../db/testDb.js"
import * as playlistsApi from "./playlists.js"
import { buildBackup, restoreBackup } from "./backup.js"

const { createPlaylist, addTrackToPlaylist, getPlaylistTracks } = playlistsApi

const add = (db, file_path, title) =>
  db.prepare("INSERT INTO tracks (file_path, title, artist, duration) VALUES (?,?,'X',10)").run(file_path, title).lastInsertRowid

function source() {
  const db = createTestDb()
  db.prepare("INSERT INTO folders (path) VALUES ('/m')").run()
  const a = add(db, "/m/a.mp3", "A")
  const b = add(db, "/m/b.mp3", "B")
  db.prepare("UPDATE tracks SET isLiked = 1, noOfPlays = 5, last_played_at = '2026-01-02 00:00:00' WHERE id = ?").run(a)
  const mix = createPlaylist(db, "Mix")
  addTrackToPlaylist(db, mix.id, b)
  createPlaylist(db, "Mix")
  createPlaylist(db, "Empty")
  return db
}

const likeIn = (db) => vi.fn(async (id) => db.prepare("UPDATE tracks SET isLiked = 1 WHERE id = ?").run(id))
const snapshot = (db) => ({
  tracks: db.prepare("SELECT title, isLiked, noOfPlays, last_played_at FROM tracks ORDER BY title").all(),
  playlists: db.prepare("SELECT name FROM playlists ORDER BY id").all(),
  entries: db.prepare("SELECT * FROM playlist_tracks ORDER BY playlist_id, track_id").all(),
})

describe("backup", () => {
  it("restores into a fresh library, and a second restore changes nothing", async () => {
    const data = JSON.parse(JSON.stringify(buildBackup(source())))
    const db = createTestDb()
    add(db, "/m/a.mp3", "A")
    add(db, "/m/b.mp3", "B")
    const first = await restoreBackup(db, data, likeIn(db))
    expect(first).toMatchObject({ likes: 1, playlists: 3, added: 1, unmatched: [], missingFolders: ["/m"] })
    expect(snapshot(db).tracks[0]).toMatchObject({ isLiked: 1, noOfPlays: 5, last_played_at: "2026-01-02 00:00:00" })
    const after = snapshot(db)
    const like = likeIn(db)
    expect(await restoreBackup(db, data, like)).toMatchObject({ likes: 0, playlists: 0, added: 0 })
    expect(like).not.toHaveBeenCalled()
    expect(snapshot(db)).toEqual(after)
  })

  it("only adds: keeps higher plays and existing likes, and reports unknown songs", async () => {
    const data = buildBackup(source())
    const db = createTestDb()
    const a = add(db, "/m/a.mp3", "A")
    db.prepare("UPDATE tracks SET noOfPlays = 9, last_played_at = '2026-05-05 00:00:00', isLiked = 1 WHERE id = ?").run(a)
    const result = await restoreBackup(db, data, likeIn(db))
    expect(result.unmatched.map((r) => r.title)).toEqual(["B"])
    expect(snapshot(db).tracks[0]).toMatchObject({ isLiked: 1, noOfPlays: 9, last_played_at: "2026-05-05 00:00:00" })
  })

  it("leaves a same-named server playlist alone", async () => {
    const data = buildBackup(source())
    const db = createTestDb()
    const s = db.prepare("INSERT INTO servers (type, url) VALUES ('navidrome', 'u')").run().lastInsertRowid
    db.prepare("INSERT INTO playlists (name, server_id, remote_id) VALUES ('Empty', ?, 'r')").run(s)
    data.playlists.find((p) => p.name === "Empty").server = true
    await restoreBackup(db, data, likeIn(db))
    expect(db.prepare("SELECT COUNT(*) n FROM playlists WHERE name = 'Empty'").get().n).toBe(1)
  })

  it("still restores a local playlist that only a server playlist shares a name with", async () => {
    const data = buildBackup(source())
    const db = createTestDb()
    add(db, "/m/b.mp3", "B")
    const s = db.prepare("INSERT INTO servers (type, url) VALUES ('navidrome', 'u')").run().lastInsertRowid
    db.prepare("INSERT INTO playlists (name, server_id, remote_id) VALUES ('Mix', ?, 'r')").run(s)
    expect(await restoreBackup(db, data, likeIn(db))).toMatchObject({ added: 1 })
    expect(db.prepare("SELECT COUNT(*) n FROM playlists WHERE name = 'Mix' AND server_id IS NULL").get().n).toBe(2)
  })

  it("counts a like that a server refuses and carries on", async () => {
    const data = buildBackup(source())
    const db = createTestDb()
    add(db, "/m/a.mp3", "A")
    const result = await restoreBackup(db, data, async () => {
      throw new Error("offline")
    })
    expect(result).toMatchObject({ likes: 0, failedLikes: 1 })
  })

  it.each([
    [null],
    [{ app: "Other", version: 1, folders: [], playlists: [], songs: [] }],
    [{ app: "EchoVault", version: 2, folders: [], playlists: [], songs: [] }],
    [{ app: "EchoVault", version: 1, folders: [], playlists: [{ name: "P" }], songs: [] }],
    [{ app: "EchoVault", version: 1, folders: [], playlists: [], songs: [null] }],
    [{ app: "EchoVault", version: 1, folders: [], playlists: [], songs: [{ title: {} }] }],
  ])("rejects %j before changing anything", async (bad) => {
    const db = createTestDb()
    await expect(restoreBackup(db, bad, likeIn(db))).rejects.toThrow(/backup-/)
    expect(db.prepare("SELECT COUNT(*) n FROM playlists").get().n).toBe(0)
  })
})

// runs once smart playlists are in the build
describe.skipIf(!playlistsApi.saveSmartPlaylist)("backup of smart playlists", () => {
  const rules = { rules: [{ field: "plays", op: "gte", value: 3 }] }
  const smart = (db) => playlistsApi.saveSmartPlaylist(db, { name: "Often", rules })
  const plays = (db, title) =>
    db.prepare("UPDATE tracks SET noOfPlays = 9 WHERE id = ?").run(add(db, `/m/${title}.mp3`, title))

  it("keeps the rules, so the list still updates, and does not double on a second restore", async () => {
    const from = createTestDb()
    smart(from)
    const data = JSON.parse(JSON.stringify(buildBackup(from)))
    const db = createTestDb()
    await restoreBackup(db, data, likeIn(db))
    expect(await restoreBackup(db, data, likeIn(db))).toMatchObject({ playlists: 0 })
    plays(db, "B")
    const [p, ...rest] = db.prepare("SELECT * FROM playlists").all()
    expect(rest).toEqual([])
    expect(getPlaylistTracks(db, p.id).map((t) => t.title)).toEqual(["B"])
  })

  it("never merges a normal playlist into a smart one", async () => {
    const from = createTestDb()
    addTrackToPlaylist(from, createPlaylist(from, "Often").id, add(from, "/m/a.mp3", "A"))
    const db = createTestDb()
    add(db, "/m/a.mp3", "A")
    smart(db)
    expect(await restoreBackup(db, buildBackup(from), likeIn(db))).toMatchObject({ playlists: 1, added: 1 })
  })

  it("keeps the saved songs when the rules cannot be run", async () => {
    const data = {
      app: "EchoVault",
      version: 1,
      folders: [],
      songs: [],
      playlists: [{ name: "Often", rules: '{"rules":[{"field":"nope"}]}', tracks: [{ path: "/m/a.mp3" }] }],
    }
    const db = createTestDb()
    add(db, "/m/a.mp3", "A")
    expect(await restoreBackup(db, data, likeIn(db))).toMatchObject({ playlists: 1, added: 1 })
    expect(db.prepare("SELECT rules FROM playlists").get().rules).toBeNull()
  })
})
