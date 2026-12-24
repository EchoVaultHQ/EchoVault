import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "node:fs"
import { dialog } from "electron"
import { createTestDb } from "../db/testDb.js"
import { syncRoots } from "./scanner.js"
import { watchFolders } from "./watcher.js"
import {
  addFolder,
  getFolders,
  removeFolder,
  getFolderRemovalImpact,
  syncOnLaunch,
  rescanLibrary,
  getLastScanned,
  incrementPlayCount,
  getTopPlayedTracks,
  getRecentlyPlayed,
  getTopPlayedArtists,
  getTotalPlays,
  getArtistByName,
} from "./library.js"

vi.mock("./scanner.js", () => ({ syncRoots: vi.fn() }))
vi.mock("./watcher.js", () => ({ watchFolders: vi.fn() }))

let db
let fakeMainWindow

beforeEach(() => {
  db = createTestDb()
  vi.clearAllMocks()
  // folders in these tests don't exist on disk; the health check must not skip them
  vi.spyOn(fs, "accessSync").mockImplementation(() => {})
  fakeMainWindow = { isDestroyed: () => false, webContents: { send: vi.fn() } }
})

describe("addFolder", () => {
  it("scans each selected folder and starts watching", async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/music/a", "/music/b"] })

    await addFolder(fakeMainWindow, db)

    expect(syncRoots).toHaveBeenCalledWith(expect.anything(), ["/music/a", "/music/b"], expect.any(Object))
    expect(watchFolders).toHaveBeenCalledWith(db)
  })

  it("does nothing but return the current folders when the dialog is canceled", async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })

    const result = await addFolder(fakeMainWindow, db)

    expect(syncRoots).not.toHaveBeenCalled()
    expect(watchFolders).not.toHaveBeenCalled()
    expect(result).toEqual([])
  })

  it("merges same-metadata duplicates left behind by the scan, not just at app launch", async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/music/a"] })
    // scanFolder is mocked (it doesn't touch the DB here), so pre-seed the
    // rows it would otherwise have inserted: same title/album/artist, but
    // different content_hash, i.e. the case scanning by hash alone can't merge.
    db.prepare("INSERT INTO tracks (file_path, title, album, content_hash) VALUES (?, ?, ?, ?)").run(
      "/music/a/song-v1.flac",
      "Song",
      "Album",
      "hash-1"
    )
    db.prepare("INSERT INTO tracks (file_path, title, album, content_hash) VALUES (?, ?, ?, ?)").run(
      "/music/a/song-v2.flac",
      "Song",
      "Album",
      "hash-2"
    )

    await addFolder(fakeMainWindow, db)

    expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(1)
  })

  it("streams scan-progress events as the mocked scan reports files processed", async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/music/a"] })
    syncRoots.mockImplementation(async (_db, _roots, { onTotal, onFile }) => {
      onTotal(2)
      onFile({ filePath: "/music/a/one.mp3" })
      onFile({ filePath: "/music/a/two.mp3" })
    })

    await addFolder(fakeMainWindow, db)

    expect(fakeMainWindow.webContents.send).toHaveBeenCalledWith("library:scan-progress", {
      phase: "add",
      current: 1,
      total: 2,
      pct: 50,
      message: "one.mp3",
      folderPath: "/music/a",
    })
    expect(fakeMainWindow.webContents.send).toHaveBeenCalledWith("library:scan-progress", {
      phase: "add",
      current: 2,
      total: 2,
      pct: 100,
      message: "two.mp3",
      folderPath: "/music/a",
    })
  })
})

describe("getFolders", () => {
  it("returns folders with their track count", () => {
    db.prepare("INSERT INTO folders (path) VALUES (?)").run("/music")
    expect(getFolders(db)).toEqual([expect.objectContaining({ path: "/music", trackCount: 0 })])
  })
})

describe("removeFolder", () => {
  it("deletes the folder, its orphaned tracks and artists, and restarts the watcher", () => {
    const folderId = db.prepare("INSERT INTO folders (path) VALUES (?)").run("/music").lastInsertRowid
    const artistId = db.prepare("INSERT INTO artists (name) VALUES (?)").run("Solo Artist").lastInsertRowid
    db.prepare(
      "INSERT INTO tracks (folder_id, artist_id, file_path, title) VALUES (?, ?, ?, ?)"
    ).run(folderId, artistId, "/music/a.mp3", "A")

    removeFolder(db, "/music")

    expect(getFolders(db)).toEqual([])
    expect(db.prepare("SELECT * FROM tracks").all()).toEqual([])
    expect(db.prepare("SELECT * FROM artists").all()).toEqual([])
    expect(watchFolders).toHaveBeenCalledWith(db)
  })

  it("promotes a surviving location instead of deleting the track when its primary copy's folder is removed", () => {
    const removedFolderId = db.prepare("INSERT INTO folders (path) VALUES (?)").run("/music").lastInsertRowid
    db.prepare("INSERT INTO folders (path) VALUES (?)").run("/backup")
    const trackId = db
      .prepare("INSERT INTO tracks (folder_id, file_path, title, noOfPlays) VALUES (?, ?, ?, ?)")
      .run(removedFolderId, "/music/a.mp3", "A", 4).lastInsertRowid
    db.prepare("INSERT INTO track_locations (track_id, file_path) VALUES (?, ?)").run(trackId, "/backup/a.mp3")

    removeFolder(db, "/music")

    const tracks = db.prepare("SELECT * FROM tracks").all()
    expect(tracks).toEqual([expect.objectContaining({ id: trackId, file_path: "/backup/a.mp3", noOfPlays: 4 })])
    expect(db.prepare("SELECT * FROM track_locations").all()).toEqual([])
  })
})

describe("rescanLibrary", () => {
  it("scans every known folder and restarts the watcher", async () => {
    db.prepare("INSERT INTO folders (path) VALUES (?)").run("/music/a")
    db.prepare("INSERT INTO folders (path) VALUES (?)").run("/music/b")

    await rescanLibrary(fakeMainWindow, db)

    expect(syncRoots).toHaveBeenCalledWith(expect.anything(), ["/music/a", "/music/b"], expect.any(Object))
    expect(watchFolders).toHaveBeenCalledWith(db)
  })

  it("streams scan-progress events with phase 'rescan'", async () => {
    db.prepare("INSERT INTO folders (path) VALUES (?)").run("/music/a")
    syncRoots.mockImplementation(async (_db, _roots, { onTotal, onFile }) => {
      onTotal(1)
      onFile({ filePath: "/music/a/one.mp3" })
    })

    await rescanLibrary(fakeMainWindow, db)

    expect(fakeMainWindow.webContents.send).toHaveBeenCalledWith("library:scan-progress", {
      phase: "rescan",
      current: 1,
      total: 1,
      pct: 100,
      message: "one.mp3",
      folderPath: "/music/a",
    })
  })
})

describe("getLastScanned", () => {
  it("returns null when no folder has been scanned", () => {
    expect(getLastScanned(db)).toBeNull()
  })
})

describe("incrementPlayCount", () => {
  it("increments noOfPlays and sets last_played_at", () => {
    const trackId = db
      .prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)")
      .run("/a.mp3", "A").lastInsertRowid

    const result = incrementPlayCount(db, trackId)

    expect(result).toEqual({ success: true })
    const row = db.prepare("SELECT noOfPlays, last_played_at FROM tracks WHERE id = ?").get(trackId)
    expect(row.noOfPlays).toBe(1)
    expect(row.last_played_at).not.toBeNull()
  })
})

describe("getTopPlayedTracks / getRecentlyPlayed", () => {
  it("attaches an echovault:// cover URL derived from the stored cover path", async () => {
    const trackId = db
      .prepare(
        "INSERT INTO tracks (file_path, title, cover, noOfPlays, last_played_at) VALUES (?, ?, ?, ?, datetime('now'))"
      )
      .run("/a.mp3", "A", "/covers/a.jpg", 5).lastInsertRowid

    const top = await getTopPlayedTracks(db)
    const recent = await getRecentlyPlayed(db)

    expect(top).toEqual([expect.objectContaining({ id: trackId, coverDataUrl: "echovault:///covers/a.jpg" })])
    expect(recent).toEqual([expect.objectContaining({ id: trackId, coverDataUrl: "echovault:///covers/a.jpg" })])
  })

  it("returns null coverDataUrl when the track has no cover", async () => {
    db.prepare(
      "INSERT INTO tracks (file_path, title, noOfPlays, last_played_at) VALUES (?, ?, ?, datetime('now'))"
    ).run("/a.mp3", "A", 5)

    expect((await getTopPlayedTracks(db))[0].coverDataUrl).toBeNull()
  })
})

describe("getTopPlayedArtists", () => {
  it("sums plays per artist name, ordered highest first", () => {
    db.prepare("INSERT INTO tracks (file_path, title, artist, noOfPlays) VALUES (?, ?, ?, ?)").run(
      "/a.mp3",
      "A",
      "Artist A",
      3
    )
    db.prepare("INSERT INTO tracks (file_path, title, artist, noOfPlays) VALUES (?, ?, ?, ?)").run(
      "/b.mp3",
      "B",
      "Artist B",
      10
    )

    const result = getTopPlayedArtists(db)

    expect(result.map((a) => a.artist)).toEqual(["Artist B", "Artist A"])
  })
})

describe("getTotalPlays", () => {
  it("sums noOfPlays across all tracks", () => {
    db.prepare("INSERT INTO tracks (file_path, title, noOfPlays) VALUES (?, ?, ?)").run("/a.mp3", "A", 3)
    db.prepare("INSERT INTO tracks (file_path, title, noOfPlays) VALUES (?, ?, ?)").run("/b.mp3", "B", 4)

    expect(getTotalPlays(db)).toEqual({ totalPlays: 7 })
  })

  it("returns 0 when there are no tracks", () => {
    expect(getTotalPlays(db)).toEqual({ totalPlays: 0 })
  })
})

describe("getArtistByName", () => {
  it("returns the artist row matching the given name", () => {
    db.prepare("INSERT INTO artists (name, cover) VALUES (?, ?)").run("Artist A", "/covers/artist-a.jpg")

    expect(getArtistByName(db, "Artist A")).toEqual({ id: 1, cover: "/covers/artist-a.jpg" })
  })

  it("returns null when no artist matches", () => {
    expect(getArtistByName(db, "Nobody")).toBeNull()
  })
})

describe("nested folders", () => {
  const addFolderRow = (p) => db.prepare("INSERT INTO folders (path) VALUES (?)").run(p).lastInsertRowid
  const addTrack = (folderId, file, size) =>
    db.prepare("INSERT INTO tracks (folder_id, file_path, title, file_size, noOfPlays) VALUES (?, ?, ?, ?, 2)").run(folderId, file, file, size).lastInsertRowid

  beforeEach(() => {
    const root = addFolderRow("/music/FLAC")
    const sub = addFolderRow("/music/FLAC/rock/90s")
    const sibling = addFolderRow("/music/FLAC-songs")
    addTrack(root, "/music/FLAC/a.flac", 10)
    addTrack(sub, "/music/FLAC/rock/90s/b.flac", 5)
    addTrack(sibling, "/music/FLAC-songs/c.mp3", 1)
  })

  it("lists only top folders, with subfolder counts rolled up", () => {
    const folders = getFolders(db).map((f) => [f.path, f.trackCount, f.totalSize, f.losslessCount])
    expect(folders).toEqual([["/music/FLAC", 2, 15, 2], ["/music/FLAC-songs", 1, 1, 0]])
  })

  it("counts the whole tree in the removal impact", () => {
    expect(getFolderRemovalImpact(db, "/music/FLAC")).toEqual({ tracks: 2, plays: 4, inPlaylists: 0 })
  })

  it("removes the whole tree, keeping a track that has a copy elsewhere", () => {
    const b = db.prepare("SELECT id FROM tracks WHERE file_path LIKE '%b.flac'").get().id
    const sibling = db.prepare("SELECT id FROM folders WHERE path = '/music/FLAC-songs'").get().id
    const root = db.prepare("SELECT id FROM folders WHERE path = '/music/FLAC'").get().id
    const copy = db.prepare("INSERT INTO track_locations (track_id, folder_id, file_path) VALUES (?, ?, ?)")
    copy.run(b, root, "/music/FLAC/b-copy.flac")
    copy.run(b, sibling, "/music/FLAC-songs/b.flac")
    removeFolder(db, "/music/FLAC")
    expect(db.prepare("SELECT path FROM folders").all()).toEqual([{ path: "/music/FLAC-songs" }])
    expect(db.prepare("SELECT file_path FROM tracks ORDER BY file_path").all().map((t) => t.file_path)).toEqual([
      "/music/FLAC-songs/b.flac",
      "/music/FLAC-songs/c.mp3",
    ])
  })

  it("rescans only the top folders", async () => {
    vi.spyOn(fs, "accessSync").mockImplementation(() => {})
    await rescanLibrary(fakeMainWindow, db)
    expect(syncRoots).toHaveBeenCalledWith(db, ["/music/FLAC", "/music/FLAC-songs"], expect.any(Object))
  })
})

describe("syncOnLaunch", () => {
  const add = (p) => db.prepare("INSERT INTO folders (path) VALUES (?)").run(p)

  it("syncs the reachable top folders only", async () => {
    add("/music")
    add("/music/sub")
    add("/unplugged")
    fs.accessSync.mockImplementation((p) => {
      if (p === "/unplugged") throw Object.assign(new Error("x"), { code: "ENOENT" })
    })
    await syncOnLaunch(db)
    expect(syncRoots).toHaveBeenCalledWith(db, ["/music"], expect.any(Object))
  })

  it("does nothing with no folders, and swallows a failed scan", async () => {
    await syncOnLaunch(db)
    expect(syncRoots).not.toHaveBeenCalled()
    add("/music")
    syncRoots.mockRejectedValue(new Error("no engine"))
    await expect(syncOnLaunch(db)).resolves.toBeUndefined()
  })

  it("is aborted when a folder is removed", async () => {
    add("/music")
    let signal
    syncRoots.mockImplementation(async (_db, _roots, opts) => {
      signal = opts.signal
      removeFolder(db, "/music")
    })
    await syncOnLaunch(db)
    expect(signal.aborted).toBe(true)
  })

  it("gives way to a scan the user starts, then picks up again", async () => {
    add("/music")
    syncRoots.mockReset() // earlier tests leave their own behaviour behind
    let launchSignal
    syncRoots.mockImplementationOnce(async (_db, _roots, { signal }) => {
      launchSignal = signal
      await rescanLibrary(fakeMainWindow, db)
    })
    await syncOnLaunch(db)
    await new Promise((resolve) => setImmediate(resolve))
    expect(launchSignal.aborted).toBe(true)
    expect(syncRoots).toHaveBeenCalledTimes(3)
  })
})
