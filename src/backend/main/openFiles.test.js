import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { app } from "electron"
import { audioArgs, openPaths, takeOpenedTracks } from "./openFiles.js"
import { syncRoots } from "./scanner.js"
import { runLibraryScan } from "./engineScan.js"
import { fakeEngine } from "./fakeEngine.js"
import { createTestDb } from "../db/testDb.js"
import { CLEAN_ORPHAN_TRACKS, GET_FOLDER_PATHS } from "../db/queries.js"

vi.mock("./engineScan.js", () => ({ runLibraryScan: vi.fn() }))

let dir
let song
let db

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-"))
  song = path.join(dir, "song.wav")
  // one second of 8 kHz mono 8-bit silence
  const header = Buffer.from("RIFF....WAVEfmt ....................data....")
  header.writeUInt32LE(8036, 4)
  ;[16, 0x10001, 8000, 8000, 0x80001].forEach((value, i) => header.writeUInt32LE(value, 16 + i * 4))
  header.writeUInt32LE(8000, 40)
  fs.writeFileSync(song, Buffer.concat([header, Buffer.alloc(8000, 128)]))
  app.getPath.mockReturnValue(dir)
  runLibraryScan.mockReset().mockImplementation(fakeEngine)
  db = createTestDb()
})

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const open = (...files) => {
  openPaths(files)
  return takeOpenedTracks(db)
}

describe("opening files from the OS", () => {
  it("keeps only existing audio files from a command line", () => {
    fs.writeFileSync(path.join(dir, "notes.txt"), "")
    const argv = ["echovault", "--flag", ".", "notes.txt", "song.wav", "gone.flac"]
    expect(audioArgs(argv, dir)).toEqual([song])
  })

  it("imports a new file without making its directory a library folder", async () => {
    const [track] = await open(song)
    expect(track).toMatchObject({ file_path: song, folder_id: null, duration: 1, sampleRate: 8000 })
    expect(track.id).toBeDefined()
    expect(db.prepare(GET_FOLDER_PATHS).all()).toEqual([])
    // removing the last library folder must leave it alone
    db.prepare(CLEAN_ORPHAN_TRACKS).run()
    expect((await open(song))[0].id).toBe(track.id)
    expect(await takeOpenedTracks(db)).toEqual([])
  })

  it("hands an opened file to the folder that is later added around it", async () => {
    const [track] = await open(song)
    await syncRoots(db, [dir])
    const [after] = await open(song)
    expect(after.id).toBe(track.id)
    expect(after.folder_id).not.toBeNull()
  })

  it("still plays a file that cannot be imported", async () => {
    runLibraryScan.mockRejectedValue(new Error("no engine"))
    const [track] = await open(song)
    expect(track).toMatchObject({ file_path: song, title: "song", duration: 1 })
    expect(track.id).toBeUndefined()
  })
})
