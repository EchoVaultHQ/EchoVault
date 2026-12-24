import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import chokidar from "chokidar"
import { watchFolders } from "./watcher.js"
import { runLibraryScan } from "./engineScan.js"
import { fakeEngine } from "./fakeEngine.js"
import { parseAudioFile } from "../utils/audioMeta.js"
import { createTestDb } from "../db/testDb.js"

const send = vi.hoisted(() => vi.fn())
vi.mock("electron", () => ({
  app: { getPath: vi.fn(() => "/tmp/echovault-watcher-covers"), getAppPath: vi.fn(() => process.cwd()) },
  BrowserWindow: { getAllWindows: () => [{ webContents: { send } }] },
}))

vi.mock("chokidar", () => ({
  default: { watch: vi.fn() },
}))

vi.mock("./engineScan.js", () => ({ runLibraryScan: vi.fn() }))
vi.mock("../utils/audioMeta.js", () => ({ parseAudioFile: vi.fn() }))

function createFakeWatcher() {
  const handlers = {}
  const watcher = {
    on: vi.fn((event, cb) => {
      handlers[event] = cb
      return watcher
    }),
    close: vi.fn(),
  }
  return { watcher, handlers }
}

let db
let tmpDir
let handlers

beforeEach(() => {
  db = createTestDb()
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-watcher-test-"))
  vi.clearAllMocks()
  runLibraryScan.mockImplementation(fakeEngine)
  parseAudioFile.mockResolvedValue({ common: { title: "Song", artist: "Artist", album: "Album" }, format: { duration: 100 } })

  const fake = createFakeWatcher()
  handlers = fake.handlers
  chokidar.watch.mockReturnValue(fake.watcher)

  db.prepare("INSERT INTO folders (path) VALUES (?)").run(tmpDir)
  watchFolders(db)
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe("add handler", () => {
  it("parses metadata and inserts a new track when the content hash is unseen", async () => {
    const filePath = path.join(tmpDir, "song.mp3")
    fs.writeFileSync(filePath, "brand-new-bytes")

    await handlers.add(filePath)

    const tracks = db.prepare("SELECT * FROM tracks").all()
    expect(tracks).toEqual([expect.objectContaining({ file_path: filePath, title: "Song" })])
    expect(tracks[0].content_hash).toBeTruthy()
  })

  it("does not create two tracks when two identical-content files are added concurrently (chokidar doesn't await handlers)", async () => {
    const pathA = path.join(tmpDir, "a.mp3")
    const pathB = path.join(tmpDir, "b.mp3")
    fs.writeFileSync(pathA, "shared-bytes")
    fs.writeFileSync(pathB, "shared-bytes")

    // Fire both "add" events back-to-back without awaiting the first, exactly
    // like chokidar does - this is what used to race two inserts into two rows.
    await Promise.all([handlers.add(pathA), handlers.add(pathB)])

    expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(1)
    expect(db.prepare("SELECT * FROM track_locations").all()).toHaveLength(1)
  })

  it("records a second path with the same content as a location instead of a duplicate track", async () => {
    const pathA = path.join(tmpDir, "a.mp3")
    const pathB = path.join(tmpDir, "b.mp3")
    fs.writeFileSync(pathA, "shared-bytes")
    fs.writeFileSync(pathB, "shared-bytes")

    await handlers.add(pathA)
    await handlers.add(pathB)

    const tracks = db.prepare("SELECT * FROM tracks").all()
    expect(tracks).toHaveLength(1)
    const locations = db.prepare("SELECT * FROM track_locations").all()
    expect(locations).toEqual([expect.objectContaining({ track_id: tracks[0].id, file_path: pathB })])
  })

  it("does not resurrect a path that's already a location of another track (e.g. merged in by mergeMetadataDuplicates)", async () => {
    const canonicalId = db
      .prepare("INSERT INTO tracks (file_path, title, content_hash) VALUES (?, ?, ?)")
      .run(path.join(tmpDir, "canonical.mp3"), "Song", "hash-1").lastInsertRowid
    const locationPath = path.join(tmpDir, "already-merged.mp3")
    fs.writeFileSync(locationPath, "different-bytes-same-song")
    db.prepare("INSERT INTO track_locations (track_id, file_path, file_size) VALUES (?, ?, ?)").run(
      canonicalId,
      locationPath,
      fs.statSync(locationPath).size
    )

    await handlers.add(locationPath)

    expect(parseAudioFile).not.toHaveBeenCalled()
    expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(1)
    expect(db.prepare("SELECT * FROM track_locations").all()).toHaveLength(1)
  })
})

describe("unlink handler", () => {
  it("just drops the location row when a secondary copy's path disappears", async () => {
    const pathA = path.join(tmpDir, "a.mp3")
    const pathB = path.join(tmpDir, "b.mp3")
    fs.writeFileSync(pathA, "shared-bytes")
    fs.writeFileSync(pathB, "shared-bytes")

    await handlers.add(pathA)
    await handlers.add(pathB)

    handlers.unlink(pathB)

    expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(1)
    expect(db.prepare("SELECT * FROM track_locations").all()).toEqual([])
  })

  it("deletes the track when its only path disappears", async () => {
    const filePath = path.join(tmpDir, "song.mp3")
    fs.writeFileSync(filePath, "solo-bytes")

    await handlers.add(filePath)
    handlers.unlink(filePath)

    expect(db.prepare("SELECT * FROM tracks").all()).toEqual([])
  })
})

describe("watching", () => {
  it("does not replay existing files on start", () => {
    expect(chokidar.watch).toHaveBeenCalledWith([tmpDir], { ignoreInitial: true })
  })

  it("watches only top folders", () => {
    db.prepare("INSERT INTO folders (path) VALUES (?)").run(path.join(tmpDir, "sub"))
    watchFolders(db)
    expect(chokidar.watch.mock.calls.at(-1)[0]).toEqual([tmpDir])
  })

  it("registers a new subfolder and imports its file", async () => {
    const filePath = path.join(tmpDir, "new", "deeper", "song.mp3")
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, "bytes")

    await handlers.add(filePath)

    const track = db.prepare("SELECT t.title, f.path FROM tracks t JOIN folders f ON f.id = t.folder_id").get()
    expect(track).toEqual({ title: "Song", path: path.dirname(filePath) })
  })

  it("hands a burst of new files to the engine in one scan", async () => {
    const files = ["a.mp3", "b.mp3", "c.mp3"].map((name) => path.join(tmpDir, name))
    files.forEach((file) => fs.writeFileSync(file, file))

    await Promise.all(files.map((file) => handlers.add(file)))

    expect(runLibraryScan).toHaveBeenCalledTimes(1)
    expect(runLibraryScan.mock.calls[0][0].roots).toEqual(files)
    expect(db.prepare("SELECT * FROM tracks").all()).toHaveLength(3)
  })

  it("leaves out a file deleted before its scan starts", async () => {
    const file = path.join(tmpDir, "gone.mp3")
    fs.writeFileSync(file, "bytes")
    const added = handlers.add(file)
    fs.rmSync(file)
    handlers.unlink(file)
    await added

    expect(runLibraryScan).not.toHaveBeenCalled()
    expect(db.prepare("SELECT * FROM tracks").all()).toEqual([])
  })
})

describe("telling the window", () => {
  const changes = () => send.mock.calls.filter(([channel]) => channel === "library:changed")

  it("says the library changed once new files are recorded", async () => {
    const file = path.join(tmpDir, "song.mp3")
    fs.writeFileSync(file, "bytes")
    await handlers.add(file)
    await vi.waitFor(() => expect(changes()).toHaveLength(1))
  })

  it("says it once for a burst of deletions", async () => {
    for (const name of ["a.mp3", "b.mp3", "c.mp3"]) handlers.unlink(path.join(tmpDir, name))
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(changes()).toHaveLength(1)
  })
})
