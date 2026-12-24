import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { app } from "electron"
import { extractMetadata, scanFolder, syncRoots } from "./scanner.js"
import { runLibraryScan } from "./engineScan.js"
import crypto from "node:crypto"
import { createTestDb } from "../db/testDb.js"
import { parseAudioFile } from "../utils/audioMeta.js"

vi.mock("../utils/audioMeta.js", () => ({
  parseAudioFile: vi.fn(),
}))

vi.mock("./engineScan.js", () => ({ runLibraryScan: vi.fn() }))

/** Stands in for the engine: walks the real folders and reports like it does, with tags it "cannot read". */
async function fakeEngine({ roots, extensions, known }, { onMessage, signal }) {
  const have = new Map(known.map((k) => [k.path, k]))
  const dirs = []
  const files = []
  const walk = (dir) => {
    dirs.push(dir)
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (extensions.includes(path.extname(p).toLowerCase()) || have.has(p)) files.push([p, dir])
    }
  }
  roots.forEach(walk)
  await onMessage({ type: "total", total: files.length })
  for (const d of dirs) await onMessage({ type: "dir", path: d })
  for (const [p, dir] of files.sort()) {
    if (signal?.aborted) throw new Error("scan canceled")
    const { size, mtimeMs: exact } = fs.statSync(p)
    const mtimeMs = Math.floor(exact)
    const k = have.get(p)
    const unchanged = Boolean(k) && k.size === size && (k.mtimeMs == null || k.mtimeMs === mtimeMs)
    const hash = unchanged ? undefined : crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex")
    await onMessage({ type: "file", path: p, dir, size, mtimeMs, unchanged, hash, tags: null })
  }
}

let tmpDir

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-test-"))
  app.getPath.mockReturnValue(tmpDir)
  vi.clearAllMocks()
  runLibraryScan.mockImplementation(fakeEngine)
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe("extractMetadata", () => {
  it("returns title/artist/album/duration from the parsed tags", async () => {
    parseAudioFile.mockResolvedValue({
      common: { title: "Song", artist: "Artist", album: "Album" },
      format: { duration: 180 },
    })

    const result = await extractMetadata("/music/song.mp3")

    expect(result).toEqual({
      title: "Song",
      artist: "Artist",
      album: "Album",
      duration: 180,
      cover: null,
      audio: { bitDepth: 0, sampleRate: 0, bitrate: 0 },
    })
  })

  it("falls back to the filename and 'Unknown' when tags are missing", async () => {
    parseAudioFile.mockResolvedValue({ common: {}, format: {} })

    const result = await extractMetadata("/music/untitled.mp3")

    expect(result).toEqual({
      title: "untitled.mp3",
      artist: "Unknown",
      album: "Unknown",
      duration: 0,
      cover: null,
      audio: { bitDepth: 0, sampleRate: 0, bitrate: 0 },
    })
  })

  it("writes an embedded cover image to the covers dir and returns its path", async () => {
    parseAudioFile.mockResolvedValue({
      common: { title: "Song", picture: [{ data: Buffer.from("fake-jpeg-bytes") }] },
      format: { duration: 180 },
    })

    const result = await extractMetadata("/music/song.mp3")

    expect(result.cover).toBe(path.join(tmpDir, "covers", "song.mp3.jpg"))
    expect(fs.readFileSync(result.cover).toString()).toBe("fake-jpeg-bytes")
  })

  it("returns null when parsing the file throws", async () => {
    parseAudioFile.mockRejectedValue(new Error("corrupt file"))

    expect(await extractMetadata("/music/broken.mp3")).toBeNull()
  })
})

describe("scanFolder", () => {
  it("inserts a track for each audio file found in the folder", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-music-"))
    fs.writeFileSync(path.join(musicDir, "a.mp3"), "")
    fs.writeFileSync(path.join(musicDir, "notes.txt"), "")

    parseAudioFile.mockResolvedValue({
      common: { title: "A", artist: "Artist A", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()

    try {
      await scanFolder(db, musicDir)

      const tracks = db.prepare("SELECT title, artist FROM tracks").all()
      expect(tracks).toEqual([{ title: "A", artist: "Artist A" }])
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("stores bit depth, sample rate and bitrate from the parsed format", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-audio-"))
    fs.writeFileSync(path.join(musicDir, "hi.flac"), "")
    parseAudioFile.mockResolvedValue({
      common: { title: "Hi", artist: "A", album: "B" },
      format: { duration: 100, bitsPerSample: 24, sampleRate: 96000, bitrate: 2304000 },
    })
    const db = createTestDb()
    try {
      await scanFolder(db, musicDir)
      expect(db.prepare("SELECT bitDepth, sampleRate, bitrate FROM tracks").get()).toEqual({
        bitDepth: 24,
        sampleRate: 96000,
        bitrate: 2304000,
      })
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("backfills audio facts once for tracks scanned before they were stored", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-backfill-"))
    const file = path.join(musicDir, "old.flac")
    fs.writeFileSync(file, "")
    parseAudioFile.mockResolvedValue({
      common: { title: "Old", artist: "A", album: "B" },
      format: { duration: 100, bitsPerSample: 16, sampleRate: 44100, bitrate: 900000 },
    })
    const db = createTestDb()
    try {
      await scanFolder(db, musicDir)
      // simulate a pre-migration row: audio columns never probed
      db.prepare("UPDATE tracks SET bitDepth=NULL, sampleRate=NULL, bitrate=NULL").run()
      parseAudioFile.mockClear()

      await scanFolder(db, musicDir)
      expect(parseAudioFile).toHaveBeenCalledTimes(1)
      expect(db.prepare("SELECT bitDepth, sampleRate FROM tracks").get()).toEqual({ bitDepth: 16, sampleRate: 44100 })

      parseAudioFile.mockClear()
      await scanFolder(db, musicDir)
      expect(parseAudioFile).not.toHaveBeenCalled()
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("marks a track probed (zeros) when the backfill parse fails, so it is not retried every scan", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-backfill-fail-"))
    fs.writeFileSync(path.join(musicDir, "bad.flac"), "")
    parseAudioFile.mockResolvedValue({ common: { title: "Bad", artist: "A", album: "B" }, format: { duration: 1 } })
    const db = createTestDb()
    try {
      await scanFolder(db, musicDir)
      db.prepare("UPDATE tracks SET bitDepth=NULL, sampleRate=NULL, bitrate=NULL").run()
      parseAudioFile.mockRejectedValue(new Error("corrupt"))
      await scanFolder(db, musicDir)
      expect(db.prepare("SELECT bitDepth, sampleRate, bitrate FROM tracks").get()).toEqual({ bitDepth: 0, sampleRate: 0, bitrate: 0 })
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("does not re-parse a file that's already in the db", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-music-"))
    fs.writeFileSync(path.join(musicDir, "a.mp3"), "")

    parseAudioFile.mockResolvedValue({
      common: { title: "A", artist: "Artist A", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()

    try {
      await scanFolder(db, musicDir)
      parseAudioFile.mockClear()
      await scanFolder(db, musicDir)

      expect(parseAudioFile).not.toHaveBeenCalled()
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("same content in two different folders becomes one track plus a location, not two tracks", async () => {
    const musicDirA = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-music-a-"))
    const musicDirB = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-music-b-"))
    fs.writeFileSync(path.join(musicDirA, "song.mp3"), "identical-bytes")
    fs.writeFileSync(path.join(musicDirB, "song.mp3"), "identical-bytes")

    parseAudioFile.mockResolvedValue({
      common: { title: "Song", artist: "Artist", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()

    try {
      await scanFolder(db, musicDirA)
      await scanFolder(db, musicDirB)

      const tracks = db.prepare("SELECT * FROM tracks").all()
      expect(tracks).toHaveLength(1)
      expect(tracks[0].content_hash).toBeTruthy()

      const locations = db.prepare("SELECT * FROM track_locations").all()
      expect(locations).toEqual([
        expect.objectContaining({
          track_id: tracks[0].id,
          file_path: path.join(musicDirB, "song.mp3"),
        }),
      ])
    } finally {
      fs.rmSync(musicDirA, { recursive: true, force: true })
      fs.rmSync(musicDirB, { recursive: true, force: true })
    }
  })

  it("does not create two tracks when identical-content files sit in two subfolders scanned concurrently", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-nested-"))
    const sub1 = fs.mkdtempSync(path.join(rootDir, "sub1-"))
    const sub2 = fs.mkdtempSync(path.join(rootDir, "sub2-"))
    fs.writeFileSync(path.join(sub1, "song.mp3"), "identical-bytes")
    fs.writeFileSync(path.join(sub2, "song.mp3"), "identical-bytes")

    parseAudioFile.mockResolvedValue({
      common: { title: "Song", artist: "Artist", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()

    try {
      // scanFolder walks sub1/sub2 concurrently (Promise.all internally) -
      // this used to be able to race and insert two tracks for one song.
      await scanFolder(db, rootDir)

      expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(1)
      expect(db.prepare("SELECT * FROM track_locations").all()).toHaveLength(1)
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true })
    }
  })

  it("merges a pre-existing legacy duplicate (two rows, identical bytes) into one track with summed stats", async () => {
    const musicDirA = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-legacy-a-"))
    const musicDirB = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-legacy-b-"))
    const pathA = path.join(musicDirA, "song.mp3")
    const pathB = path.join(musicDirB, "song.mp3")
    fs.writeFileSync(pathA, "identical-bytes")
    fs.writeFileSync(pathB, "identical-bytes")

    parseAudioFile.mockResolvedValue({
      common: { title: "Song", artist: "Artist", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()
    // Simulate two rows created before content hashing existed: no content_hash,
    // no file_size, differing noOfPlays.
    db.prepare("INSERT INTO tracks (file_path, title, noOfPlays) VALUES (?, ?, ?)").run(pathA, "Song", 2)
    db.prepare("INSERT INTO tracks (file_path, title, noOfPlays) VALUES (?, ?, ?)").run(pathB, "Song", 5)

    try {
      await scanFolder(db, musicDirA)
      await scanFolder(db, musicDirB)

      const tracks = db.prepare("SELECT * FROM tracks").all()
      expect(tracks).toHaveLength(1)
      expect(tracks[0].noOfPlays).toBe(7)

      const locations = db.prepare("SELECT * FROM track_locations").all()
      expect(locations).toHaveLength(1)
      expect(locations[0].track_id).toBe(tracks[0].id)
    } finally {
      fs.rmSync(musicDirA, { recursive: true, force: true })
      fs.rmSync(musicDirB, { recursive: true, force: true })
    }
  })

  it("promotes a surviving location to primary instead of deleting the track when the primary file is removed", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-promote-"))
    fs.writeFileSync(path.join(musicDir, "a.mp3"), "identical-bytes")
    fs.writeFileSync(path.join(musicDir, "b.mp3"), "identical-bytes")

    parseAudioFile.mockResolvedValue({
      common: { title: "Song", artist: "Artist", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()

    try {
      await scanFolder(db, musicDir)

      const before = db.prepare("SELECT * FROM tracks").all()
      expect(before).toHaveLength(1)
      const location = db.prepare("SELECT * FROM track_locations").get()
      expect(location).toBeTruthy()

      fs.rmSync(before[0].file_path)
      await scanFolder(db, musicDir)

      const after = db.prepare("SELECT * FROM tracks").all()
      expect(after).toHaveLength(1)
      expect(after[0].file_path).toBe(location.file_path)
      expect(db.prepare("SELECT * FROM track_locations").all()).toEqual([])
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("does not resurrect a path already recorded as a location of another track on rescan", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-relocated-"))
    const locationPath = path.join(musicDir, "already-merged.mp3")
    fs.writeFileSync(locationPath, "different-bytes-same-song")

    parseAudioFile.mockResolvedValue({
      common: { title: "Song", artist: "Artist", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()
    const canonicalId = db
      .prepare("INSERT INTO tracks (file_path, title, content_hash, file_size, sampleRate) VALUES (?, ?, ?, ?, ?)")
      .run(path.join(musicDir, "canonical.mp3"), "Song", "hash-1", 4, 44100).lastInsertRowid
    fs.writeFileSync(path.join(musicDir, "canonical.mp3"), "song")
    db.prepare("INSERT INTO track_locations (track_id, file_path, file_size) VALUES (?, ?, ?)").run(
      canonicalId,
      locationPath,
      fs.statSync(locationPath).size
    )

    try {
      await scanFolder(db, musicDir)

      expect(parseAudioFile).not.toHaveBeenCalled()
      expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(1)
      expect(db.prepare("SELECT * FROM track_locations").all()).toHaveLength(1)
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })

  it("calls onFile once per real audio file on disk", async () => {
    const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-scanner-onfile-"))
    fs.writeFileSync(path.join(musicDir, "a.mp3"), "")
    fs.writeFileSync(path.join(musicDir, "b.mp3"), "")
    fs.writeFileSync(path.join(musicDir, "notes.txt"), "")

    parseAudioFile.mockResolvedValue({
      common: { title: "A", artist: "Artist", album: "Album" },
      format: { duration: 100 },
    })

    const db = createTestDb()
    const onFile = vi.fn()

    try {
      await scanFolder(db, musicDir, onFile)

      expect(onFile).toHaveBeenCalledTimes(2)
      expect(onFile).toHaveBeenCalledWith({ filePath: path.join(musicDir, "a.mp3") })
      expect(onFile).toHaveBeenCalledWith({ filePath: path.join(musicDir, "b.mp3") })
    } finally {
      fs.rmSync(musicDir, { recursive: true, force: true })
    }
  })
})

describe("syncRoots", () => {
  let db
  let music
  const put = (rel, bytes = rel) => {
    const file = path.join(music, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, bytes)
    return file
  }
  const rows = () => db.prepare("SELECT * FROM tracks ORDER BY file_path").all()
  const send = (messages) => async (_req, { onMessage }) => {
    for (const m of messages) await onMessage(m)
  }

  beforeEach(() => {
    db = createTestDb()
    music = path.join(tmpDir, "music")
    fs.mkdirSync(music)
    parseAudioFile.mockResolvedValue({ common: { title: "Parsed" }, format: { duration: 1, sampleRate: 44100 } })
  })

  it("finds files at any depth and records a folder row for each directory", async () => {
    put("a/b/c/d/e/f/deep.flac")
    await syncRoots(db, [music])
    expect(rows()).toHaveLength(1)
    expect(rows()[0].file_mtime).toBeGreaterThan(0)
    expect(db.prepare("SELECT COUNT(*) AS n FROM folders").get().n).toBe(7)
  })

  it("uses the engine's tags without parsing again", async () => {
    const file = put("a.flac")
    runLibraryScan.mockImplementation(send([{
      type: "file", path: file, dir: music, size: 6, mtimeMs: 5, unchanged: false, hash: "h",
      tags: { title: "T", artist: "Ar", album: "Al", duration: 3, bitDepth: 24, sampleRate: 96000, bitrate: 1, cover: "/c/h.jpg" },
    }]))
    await syncRoots(db, [music])
    expect(rows()[0]).toMatchObject({ title: "T", artist: "Ar", album: "Al", duration: 3, bitDepth: 24, sampleRate: 96000, cover: "/c/h.jpg", file_mtime: 5, content_hash: "h" })
    expect(parseAudioFile).not.toHaveBeenCalled()
  })

  it("only records the mtime for a library imported by the old scanner", async () => {
    const file = put("a.flac")
    await syncRoots(db, [music])
    db.prepare("UPDATE tracks SET file_mtime = NULL, noOfPlays = 7, isLiked = 1, title = 'Mine'").run()
    parseAudioFile.mockClear()
    await syncRoots(db, [music])
    expect(rows()[0]).toMatchObject({ file_path: file, title: "Mine", noOfPlays: 7, isLiked: 1 })
    expect(rows()[0].file_mtime).toBeGreaterThan(0)
    expect(parseAudioFile).not.toHaveBeenCalled()
  })

  it("re-reads changed content and keeps plays and likes", async () => {
    const file = put("a.flac")
    await syncRoots(db, [music])
    db.prepare("UPDATE tracks SET noOfPlays = 7, isLiked = 1").run()
    fs.writeFileSync(file, "different content")
    parseAudioFile.mockResolvedValue({ common: { title: "New" }, format: {} })
    await syncRoots(db, [music])
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ title: "New", noOfPlays: 7, isLiked: 1 })
  })

  it("keeps a track the scan missed while it is still on disk", async () => {
    put("a.flac")
    await syncRoots(db, [music])
    runLibraryScan.mockImplementation(send([]))
    await syncRoots(db, [music])
    expect(rows()).toHaveLength(1)
  })

  it("keeps tracks under a folder that could not be read", async () => {
    const file = put("locked/a.flac")
    await syncRoots(db, [music])
    fs.rmSync(file)
    runLibraryScan.mockImplementation(send([{ type: "error", path: path.join(music, "locked"), message: "denied" }]))
    await syncRoots(db, [music])
    expect(rows()).toHaveLength(1)
  })

  it("deletes nothing when the scan fails or is cancelled", async () => {
    const file = put("a.flac")
    await syncRoots(db, [music])
    fs.rmSync(file)
    runLibraryScan.mockRejectedValue(new Error("scan canceled"))
    await expect(syncRoots(db, [music])).rejects.toThrow("scan canceled")
    expect(rows()).toHaveLength(1)
  })

  it("probes unprobed audio without having the file hashed again", async () => {
    put("a.flac")
    await syncRoots(db, [music])
    db.prepare("UPDATE tracks SET sampleRate = NULL").run()
    await syncRoots(db, [music])
    expect(runLibraryScan.mock.calls.at(-1)[0].known[0].size).toBe(6)
    expect(rows()[0].sampleRate).toBe(44100)
  })

  it("forwards the total", async () => {
    put("a.flac")
    const onTotal = vi.fn()
    await syncRoots(db, [music], { onTotal })
    expect(onTotal).toHaveBeenCalledWith(1)
  })

  it("removes the row of a subfolder deleted from disk", async () => {
    put("gone/a.flac")
    put("stays.flac")
    await syncRoots(db, [music])
    fs.rmSync(path.join(music, "gone"), { recursive: true })
    await syncRoots(db, [music])
    expect(rows()).toHaveLength(1)
    expect(db.prepare("SELECT path FROM folders").all().map((f) => f.path)).toEqual([music])
  })

  it("writes nothing once aborted, even with files already reported", async () => {
    const file = put("a.flac")
    const abort = new AbortController()
    runLibraryScan.mockImplementation(async (_req, { onMessage }) => {
      await onMessage({ type: "file", path: file, dir: music, size: 6, mtimeMs: 5, unchanged: false, hash: "h", tags: { title: "T" } })
      abort.abort()
    })
    await syncRoots(db, [music], { signal: abort.signal })
    expect(rows()).toHaveLength(0)
  })

  it("keeps the library when a folder comes up empty, as an unmounted drive does", async () => {
    put("sub/a.flac")
    await syncRoots(db, [music])
    fs.rmSync(path.join(music, "sub"), { recursive: true })
    await syncRoots(db, [music])
    expect(rows()).toHaveLength(1)
  })

  it("has the fallback parser measure the whole file for its duration", async () => {
    put("a.mp3")
    await syncRoots(db, [music])
    expect(parseAudioFile).toHaveBeenCalledWith(expect.any(String), { duration: true })
  })
})
