// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { createTestDb } from "../db/testDb.js"
import { markDuplicates } from "./duplicates.js"
import { syncServer } from "./sync.js"
import { createLibraryWriter } from "./library.js"

let db, adapter, writer, server, remote

const song = (remoteId, over = {}) => ({ remoteId, title: remoteId, album: "Al", artist: "Ar", duration: 10, liked: false, plays: 0, ...over })
const idOf = (remoteId) => db.prepare("SELECT id FROM tracks WHERE remote_id = ?").get(remoteId).id
const row = (id) => db.prepare("SELECT * FROM tracks WHERE id = ?").get(id)
const lists = () => db.prepare("SELECT * FROM playlists ORDER BY id").all()
const members = (playlistId) =>
  db.prepare("SELECT t.remote_id r, t.file_path p FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id WHERE pt.playlist_id = ? ORDER BY pt.added_at DESC").all(playlistId).map((x) => x.r || x.p)
const sync = () => syncServer(db, { server: db.prepare("SELECT * FROM servers").get(), account: {}, adapter, saveCover: async () => null })

beforeEach(() => {
  db = createTestDb()
  db.prepare("INSERT INTO servers (id, type, url) VALUES (1, 'navidrome', 'http://a')").run()
  server = { id: 1 }
  remote = { songs: [song("a"), song("b")], playlists: [] }
  adapter = {
    async *listTracks() { yield remote.songs },
    playlists: vi.fn(async () => remote.playlists),
    setStar: vi.fn(async () => {}),
    scrobble: vi.fn(async () => {}),
    createPlaylist: vi.fn(async () => "new"),
    renamePlaylist: vi.fn(async () => {}),
    deletePlaylist: vi.fn(async () => {}),
    addToPlaylist: vi.fn(async () => {}),
    removeFromPlaylist: vi.fn(async () => {}),
  }
  writer = createLibraryWriter(db, (id) => (id === 1 ? { server, adapter, account: {} } : null))
})

describe("what the server holds comes down", () => {
  it("takes stars and play counts from the server", async () => {
    remote.songs = [song("a", { liked: true, plays: 4 })]
    await sync()
    expect(row(idOf("a"))).toMatchObject({ isLiked: 1, noOfPlays: 4 })
    remote.songs = [song("a", { liked: false, plays: 4 })]
    await sync()
    expect(row(idOf("a"))).toMatchObject({ isLiked: 0, noOfPlays: 4 })
  })

  it("shows the server's playlists in order, and drops ones deleted there", async () => {
    remote.playlists = [{ id: "p", name: "Road", songIds: ["b", "a", "gone"] }]
    await sync()
    expect(lists()).toMatchObject([{ name: "Road", server_id: 1, remote_id: "p" }])
    expect(members(lists()[0].id)).toEqual(["b", "a"])
    remote.playlists = []
    await sync()
    expect(lists()).toEqual([])
  })

  it("keeps local playlists, and keeps server ones when they cannot be listed", async () => {
    db.prepare("INSERT INTO playlists (name) VALUES ('mine')").run()
    remote.playlists = [{ id: "p", name: "Road", songIds: ["a"] }]
    await sync()
    adapter.playlists.mockRejectedValueOnce(new Error("no"))
    await sync()
    expect(lists().map((p) => p.name)).toEqual(["mine", "Road"])
  })

  it("sends likes made before the server owned them, once", async () => {
    await sync()
    db.prepare("UPDATE servers SET owns_likes = 0").run()
    db.prepare("UPDATE tracks SET isLiked = 1 WHERE remote_id = 'a'").run()
    await sync()
    await sync()
    expect(adapter.setStar.mock.calls).toEqual([[{}, ["a"], true]])
  })

  it("follows a star on the server through to the local copy that stands in for it", async () => {
    db.prepare("INSERT INTO tracks (file_path, title, album, artist, duration) VALUES ('/m/a.flac', 'a', 'Al', 'Ar', 10)").run()
    const local = db.prepare("SELECT id FROM tracks WHERE server_id IS NULL").get().id
    remote.songs = [song("a", { liked: true })]
    await sync()
    expect(row(local).isLiked).toBe(1)
    remote.songs = [song("a", { liked: false })]
    await sync()
    markDuplicates(db)
    expect(row(local).isLiked).toBe(0)
  })
})

describe("changes go to the server first", () => {
  beforeEach(() => sync())

  it("stars the song, and keeps the old state when the server refuses", async () => {
    await writer.setLike(idOf("a"), true)
    expect(adapter.setStar).toHaveBeenCalledWith({}, ["a"], true)
    expect(row(idOf("a")).isLiked).toBe(1)
    adapter.setStar.mockRejectedValueOnce(new Error("offline"))
    await expect(writer.setLike(idOf("a"), false)).rejects.toThrow()
    expect(row(idOf("a")).isLiked).toBe(1)
  })

  it("scrobbles a play without failing when the server is away", async () => {
    adapter.scrobble.mockRejectedValueOnce(new Error("offline"))
    await writer.scrobble(idOf("a"))
    expect(adapter.scrobble).toHaveBeenCalledWith({}, "a")
  })

  it("creates, fills, renames, empties and deletes a playlist there", async () => {
    const made = await writer.createPlaylist(1, "Mix")
    expect(made).toMatchObject({ name: "Mix", server_id: 1, track_count: 0 })
    await writer.addTrack(made.id, idOf("a"))
    expect(adapter.addToPlaylist).toHaveBeenCalledWith({}, "new", "a")
    await writer.addTrack(made.id, idOf("a"))
    expect(adapter.addToPlaylist).toHaveBeenCalledTimes(1)
    expect(members(made.id)).toEqual(["a"])
    await writer.renamePlaylist(made.id, "Mix 2")
    expect(adapter.renamePlaylist).toHaveBeenCalledWith({}, "new", "Mix 2")
    await writer.removeTrack(made.id, idOf("a"))
    expect(adapter.removeFromPlaylist).toHaveBeenCalledWith({}, "new", "a")
    expect(members(made.id)).toEqual([])
    await writer.deletePlaylist(made.id)
    expect(adapter.deletePlaylist).toHaveBeenCalledWith({}, "new")
    expect(lists()).toEqual([])
  })

  it("refuses a song the server does not have", async () => {
    db.prepare("INSERT INTO tracks (file_path, title) VALUES ('/m/only.flac', 'only')").run()
    const made = await writer.createPlaylist(1, "Mix")
    const only = db.prepare("SELECT id FROM tracks WHERE file_path = '/m/only.flac'").get().id
    await expect(writer.addTrack(made.id, only)).rejects.toThrow("not-on-server")
    expect(members(made.id)).toEqual([])
  })

  it("leaves a local playlist and a local like alone", async () => {
    db.prepare("INSERT INTO playlists (name) VALUES ('mine')").run()
    expect(writer.isRemotePlaylist(lists()[0].id)).toBe(false)
    db.prepare("INSERT INTO tracks (file_path, title) VALUES ('/m/only.flac', 'only')").run()
    const only = db.prepare("SELECT id FROM tracks WHERE file_path = '/m/only.flac'").get().id
    await writer.setLike(only, true)
    expect(row(only).isLiked).toBe(1)
    expect(adapter.setStar).not.toHaveBeenCalled()
  })
})
