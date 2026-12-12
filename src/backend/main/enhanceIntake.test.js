import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { collectInputs } from "./enhanceIntake.js"
import { GET_TRACK_BY_ID, GET_TRACK_BY_PATH } from "../db/queries.js"

let root
let outDir

function touch(p, bytes = 4) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, Buffer.alloc(bytes, 1))
  return p
}

function makeDb({ byId = {}, byPath = {} } = {}) {
  return {
    prepare(sql) {
      return {
        get(param) {
          if (sql === GET_TRACK_BY_ID) return byId[param]
          if (sql === GET_TRACK_BY_PATH) return byPath[param]
          return undefined
        },
      }
    },
  }
}

function deps(over = {}) {
  return { fs, db: makeDb(), existingInputs: new Set(), outputDir: outDir, ...over }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "intake-"))
  outDir = path.join(root, "out")
})
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe("collectInputs", () => {
  it("expands folders keeping only mp3s without reporting noise", async () => {
    const dir = path.join(root, "music")
    touch(path.join(dir, "a.mp3"))
    touch(path.join(dir, "B.MP3"))
    touch(path.join(dir, "c.flac"))
    touch(path.join(dir, "notes.txt"))
    touch(path.join(dir, "nested", "d.mp3"))
    const r = await collectInputs({ paths: [dir] }, deps())
    expect(r.accepted.map((c) => path.basename(c.inputPath)).sort()).toEqual(["B.MP3", "a.mp3", "d.mp3"])
    expect(r.rejected).toEqual([])
    expect(r.accepted[0]).toMatchObject({ trackId: null, sizeBytes: 4 })
  })

  it("rejects explicit non-mp3 files with a reason", async () => {
    const flac = touch(path.join(root, "x.flac"))
    const txt = touch(path.join(root, "x.txt"))
    const r = await collectInputs({ paths: [flac, txt] }, deps())
    expect(r.accepted).toEqual([])
    expect(r.rejected).toEqual([
      { name: "x.flac", reason: "lossless" },
      { name: "x.txt", reason: "not-mp3" },
    ])
  })

  it("flags the same path twice as duplicate", async () => {
    const f = touch(path.join(root, "a.mp3"))
    const r = await collectInputs({ paths: [f, f] }, deps())
    expect(r.accepted).toHaveLength(1)
    expect(r.rejected).toEqual([{ name: "a.mp3", reason: "duplicate" }])
  })

  it("dedupes case-insensitively on win32 but not linux", async () => {
    const f = touch(path.join(root, "a.mp3"))
    const upper = path.join(root, "A.mp3")
    const win = await collectInputs({ paths: [f, upper] }, deps(), "win32")
    expect(win.rejected.map((x) => x.reason)).toContain("duplicate")
    const lin = await collectInputs({ paths: [f, upper] }, deps(), "linux")
    expect(lin.rejected.map((x) => x.reason)).not.toContain("duplicate")
  })

  it("reports missing paths", async () => {
    const r = await collectInputs({ paths: [path.join(root, "nope.mp3")] }, deps())
    expect(r.rejected).toEqual([{ name: "nope.mp3", reason: "missing" }])
  })

  it("rejects inputs already in existingInputs as duplicate", async () => {
    const f = touch(path.join(root, "a.mp3"))
    const r = await collectInputs({ paths: [f] }, deps({ existingInputs: new Set([path.resolve(f)]) }))
    expect(r.accepted).toEqual([])
    expect(r.rejected).toEqual([{ name: "a.mp3", reason: "duplicate" }])
  })

  it("accepts unicode and spaced file names", async () => {
    const f = touch(path.join(root, "my song – 日本語.mp3"))
    const r = await collectInputs({ paths: [f] }, deps())
    expect(r.accepted).toHaveLength(1)
    expect(r.accepted[0].title).toBe("my song – 日本語")
  })

  it("caps folder expansion at 500 files", async () => {
    const dir = path.join(root, "big")
    for (let i = 0; i < 600; i++) touch(path.join(dir, `t${i}.mp3`), 1)
    const r = await collectInputs({ paths: [dir] }, deps())
    expect(r.accepted).toHaveLength(500)
  })

  it("resolves trackIds and keeps trackId and row metadata", async () => {
    const f = touch(path.join(root, "lib.mp3"))
    const db = makeDb({ byId: { 7: { id: 7, file_path: f, title: "T", artist: "A" } } })
    const r = await collectInputs({ trackIds: [7, 8] }, deps({ db }))
    expect(r.accepted).toEqual([{ inputPath: path.resolve(f), title: "T", artist: "A", sizeBytes: 4, trackId: 7 }])
    expect(r.rejected).toEqual([{ name: "8", reason: "missing" }])
  })

  it("flags tracks whose _reconstructed.flac is already in the library", async () => {
    const f = touch(path.join(root, "song.mp3"))
    const out = path.join(outDir, "song_reconstructed.flac")
    const db = makeDb({ byPath: { [out]: { id: 1, file_path: out } } })
    const r = await collectInputs({ paths: [f] }, deps({ db }))
    expect(r.accepted).toEqual([])
    expect(r.rejected).toEqual([{ name: "song.mp3", reason: "already-enhanced" }])

    const sibling = path.join(root, "song_reconstructed.flac")
    const db2 = makeDb({ byPath: { [sibling]: { id: 2 } } })
    const r2 = await collectInputs({ paths: [f] }, deps({ db: db2 }))
    expect(r2.rejected).toEqual([{ name: "song.mp3", reason: "already-enhanced" }])
  })
})
