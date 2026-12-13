import { describe, it, expect, beforeEach, vi } from "vitest"
import { createTestDb } from "../db/testDb.js"
import { LOUDNESS_COLUMNS } from "../db/migrations.js"
import { createLoudnessStore } from "./loudnessStore.js"
import { createLoudnessScan } from "./loudnessScan.js"

vi.mock("../../logger", () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

let db
let store
let folderId

function addTrack(filePath, album, over = {}) {
  const r = db
    .prepare("INSERT INTO tracks (folder_id, file_path, title, album, artist) VALUES (?, ?, ?, ?, ?)")
    .run(over.folder_id ?? folderId, filePath, over.title ?? filePath, album, "Artist")
  return Number(r.lastInsertRowid)
}
const row = (id) => db.prepare("SELECT * FROM tracks WHERE id = ?").get(id)

beforeEach(() => {
  db = createTestDb()
  folderId = Number(db.prepare("INSERT INTO folders (path) VALUES ('/music')").run().lastInsertRowid)
  store = createLoudnessStore(db)
})

describe("loudness columns", () => {
  it("are added to the tracks table, empty for existing and new tracks", () => {
    const names = db.prepare("PRAGMA table_info(tracks)").all().map((c) => c.name)
    for (const ddl of LOUDNESS_COLUMNS) expect(names).toContain(ddl.match(/ADD COLUMN (\w+)/)[1])
    const id = addTrack("/music/a.flac", "A")
    expect(row(id)).toMatchObject({ loudness_lufs: null, track_gain_db: null, album_gain_db: null, loudness_scanned_at: null })
  })
})

describe("candidates and counts", () => {
  it("lists every track with whether it was scanned, and counts them", () => {
    const a = addTrack("/music/a.flac", "A")
    addTrack("/music/b.flac", "A")
    store.saveTrack(a, { lufs: -14, gainDb: -4, peak: 0.9 })
    const rows = store.candidates()
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.id === a).loudness_scanned_at).not.toBeNull()
    expect(store.counts()).toEqual({ total: 2, scanned: 1, measured: 1 })
  })

  it("counts nothing on an empty library", () => {
    expect(store.counts()).toEqual({ total: 0, scanned: 0, measured: 0 })
  })
})

describe("saving", () => {
  it("stores a track's loudness, gain and peak and stamps the scan time", () => {
    const id = addTrack("/music/a.flac", "A")
    store.saveTrack(id, { lufs: -9.5, gainDb: -8.5, peak: 1.02 })
    expect(row(id)).toMatchObject({ loudness_lufs: -9.5, track_gain_db: -8.5, track_peak: 1.02 })
    expect(row(id).loudness_scanned_at).toBeTruthy()
  })

  it("marks an unmeasurable track as scanned with no numbers, clearing old ones", () => {
    const id = addTrack("/music/a.flac", "A")
    store.saveTrack(id, { lufs: -9, gainDb: -9, peak: 1 })
    store.saveTrack(id, null)
    expect(row(id)).toMatchObject({ loudness_lufs: null, track_gain_db: null, track_peak: null })
    expect(row(id).loudness_scanned_at).toBeTruthy()
  })

  it("stores the album numbers on every track given, and only those", () => {
    const a = addTrack("/music/a.flac", "A")
    const b = addTrack("/music/b.flac", "A")
    const c = addTrack("/music/c.flac", "B")
    store.saveAlbum([a, b], { gainDb: -6, peak: 0.97 })
    expect(row(a)).toMatchObject({ album_gain_db: -6, album_peak: 0.97 })
    expect(row(b)).toMatchObject({ album_gain_db: -6, album_peak: 0.97 })
    expect(row(c).album_gain_db).toBeNull()
  })

  it("reset forgets everything", () => {
    const id = addTrack("/music/a.flac", "A")
    store.saveTrack(id, { lufs: -9, gainDb: -9, peak: 1 })
    store.saveAlbum([id], { gainDb: -6, peak: 1 })
    store.reset()
    expect(row(id)).toMatchObject({ loudness_lufs: null, track_gain_db: null, album_gain_db: null, album_peak: null, loudness_scanned_at: null })
    expect(store.counts().scanned).toBe(0)
  })
})

describe("replayGainFor", () => {
  it("returns only the numbers that exist, in the engine's field names", () => {
    const id = addTrack("/music/a.flac", "A")
    store.saveTrack(id, { lufs: -14, gainDb: -4, peak: 0.9 })
    expect(store.replayGainFor("/music/a.flac")).toEqual({ track_gain_db: -4, track_peak: 0.9 })
    store.saveAlbum([id], { gainDb: -5, peak: 0.95 })
    expect(store.replayGainFor("/music/a.flac")).toEqual({ track_gain_db: -4, track_peak: 0.9, album_gain_db: -5, album_peak: 0.95 })
  })

  it("is null for an unmeasured, unmeasurable or unknown file", () => {
    const id = addTrack("/music/a.flac", "A")
    expect(store.replayGainFor("/music/a.flac")).toBeNull()
    store.saveTrack(id, null)
    expect(store.replayGainFor("/music/a.flac")).toBeNull()
    expect(store.replayGainFor("/music/nope.flac")).toBeNull()
  })

  it("finds a song by the path of a duplicate copy", () => {
    const id = addTrack("/music/a.flac", "A")
    store.saveTrack(id, { lufs: -14, gainDb: -4, peak: 0.9 })
    db.prepare("INSERT INTO track_locations (track_id, folder_id, file_path) VALUES (?, ?, ?)").run(id, folderId, "/backup/a.flac")
    expect(store.replayGainFor("/backup/a.flac")).toEqual({ track_gain_db: -4, track_peak: 0.9 })
  })
})

describe("a scan through the real store", () => {
  it("measures an album, then scans only what is new (rescanning its album) and nothing else", async () => {
    const a = addTrack("/music/a.flac", "Album")
    const b = addTrack("/music/b.flac", "Album")
    const solo = addTrack("/music/solo.flac", "")
    const engine = {
      scan: vi.fn(async (paths, { onFile }) => {
        paths.forEach((p, i) => onFile({ path: p, loudness: { integrated_lufs: -14 - i, replaygain_gain_db: -4 + i, true_peak: 0.9 } }))
        return { files: [], album: { replaygain_gain_db: -3, peak: 0.95 } }
      }),
    }
    const job = createLoudnessScan({ store, leaseEngine: async () => engine, releaseEngine: async () => {}, log: { warn() {} } })

    await job.start()
    await job.whenIdle()
    expect(engine.scan).toHaveBeenCalledTimes(2)
    expect(row(a)).toMatchObject({ track_gain_db: -4, album_gain_db: -3, album_peak: 0.95 })
    expect(row(b)).toMatchObject({ track_gain_db: -3, album_gain_db: -3 })
    expect(row(solo).loudness_scanned_at).toBeTruthy()
    expect(store.counts()).toEqual({ total: 3, scanned: 3, measured: 3 })

    // nothing new: nothing to do
    engine.scan.mockClear()
    expect(await job.start()).toMatchObject({ ok: true, started: false, total: 0 })
    expect(engine.scan).not.toHaveBeenCalled()

    // a new track joins the album: the whole album is measured again, the solo track is not
    addTrack("/music/c.flac", "Album")
    await job.start()
    await job.whenIdle()
    expect(engine.scan).toHaveBeenCalledTimes(1)
    expect(engine.scan.mock.calls[0][0]).toEqual(["/music/a.flac", "/music/b.flac", "/music/c.flac"])
  })
})
