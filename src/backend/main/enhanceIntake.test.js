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
  const body = Buffer.alloc(Math.max(bytes, 4), 1)
  // real MP3s start with an ID3 tag; the intake sniffs for it
  if (/\.mp3$/i.test(p)) body.write("ID3", 0, "latin1")
  fs.writeFileSync(p, body)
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
    // create it for real: on a case-sensitive filesystem (Linux CI) "A.mp3" is a different file
    const upper = touch(path.join(root, "A.mp3"))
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

  it("flags a library track whose enhanced copy in the output folder derives from it", async () => {
    const f = touch(path.join(root, "song.mp3"))
    const out = path.join(outDir, "song_reconstructed.flac")
    const db = makeDb({
      byId: { 5: { id: 5, file_path: f, title: "Song", artist: "Ann", album: "LP" } },
      byPath: { [out]: { id: 1, file_path: out, title: "Song (Enhanced)", artist: "Ann", album: "LP" } },
    })
    const r = await collectInputs({ trackIds: [5] }, deps({ db }))
    expect(r.accepted).toEqual([])
    expect(r.rejected).toEqual([{ name: "song.mp3", reason: "already-enhanced" }])
  })

  it("flags a source whose sibling _reconstructed.flac already exists", async () => {
    const f = touch(path.join(root, "song.mp3"))
    const sibling = path.join(root, "song_reconstructed.flac")
    const db = makeDb({ byPath: { [sibling]: { id: 2 } } })
    const r = await collectInputs({ paths: [f] }, deps({ db }))
    expect(r.rejected).toEqual([{ name: "song.mp3", reason: "already-enhanced" }])
  })

  it("does not mistake a same-named file from another album for already enhanced", async () => {
    const a = touch(path.join(root, "Album A", "01 Intro.mp3"))
    const b = touch(path.join(root, "Album B", "01 Intro.mp3"))
    const out = path.join(outDir, "01 Intro_reconstructed.flac")
    const enhancedA = { id: 1, file_path: out, title: "Intro (Enhanced)", artist: "Ann", album: "A" }
    const db = makeDb({
      byId: { 9: { id: 9, file_path: b, title: "Intro", artist: "Bob", album: "B" } },
      byPath: { [out]: enhancedA },
    })
    const viaPath = await collectInputs({ paths: [b] }, deps({ db }))
    expect(viaPath.accepted).toHaveLength(1)
    const viaLibrary = await collectInputs({ trackIds: [9] }, deps({ db }))
    expect(viaLibrary.accepted).toHaveLength(1)
    expect(a).toBeTruthy()
  })

  it("reports a truncated folder expansion but keeps explicit files", async () => {
    const dir = path.join(root, "big")
    for (let i = 0; i < 502; i++) touch(path.join(dir, `t${i}.mp3`), 1)
    const extra = touch(path.join(root, "extra.mp3"))
    const r = await collectInputs({ paths: [dir, extra] }, deps())
    expect(r.accepted).toHaveLength(501)
    expect(r.rejected).toEqual([{ name: "big", reason: "truncated" }])
  })

  it("stops at the depth limit", async () => {
    const deep = path.join(root, "d1", "d2", "d3", "d4", "d5", "d6", "deep.mp3")
    touch(deep)
    touch(path.join(root, "d1", "d2", "ok.mp3"))
    const r = await collectInputs({ paths: [path.join(root, "d1")] }, deps())
    expect(r.accepted.map((c) => path.basename(c.inputPath))).toEqual(["ok.mp3"])
  })

  it("skips symlinks inside a folder but accepts a symlinked top-level folder", async () => {
    const real = path.join(root, "real")
    touch(path.join(real, "a.mp3"))
    const link = path.join(root, "link")
    const inner = path.join(root, "outer")
    fs.mkdirSync(inner, { recursive: true })
    try {
      fs.symlinkSync(real, link, "junction")
      fs.symlinkSync(real, path.join(inner, "sub"), "junction")
    } catch {
      return // symlinks unavailable on this machine
    }
    const top = await collectInputs({ paths: [link] }, deps())
    expect(top.accepted).toHaveLength(1)
    const nested = await collectInputs({ paths: [inner] }, deps())
    expect(nested.accepted).toEqual([])
  })

  it("rejects a .mp3 whose content is not MP3 (renamed or damaged) as unreadable", async () => {
    const bad = path.join(root, "fake.mp3")
    fs.writeFileSync(bad, Buffer.from("RIFF....WAVE"))
    const good = touch(path.join(root, "real.mp3"))
    const frame = path.join(root, "frame.mp3")
    fs.writeFileSync(frame, Buffer.from([0xff, 0xfb, 0x90, 0x00]))
    const { accepted, rejected } = await collectInputs({ paths: [bad, good, frame] }, deps())
    expect(accepted.map((a) => path.basename(a.inputPath)).sort()).toEqual(["frame.mp3", "real.mp3"])
    expect(rejected).toEqual([{ name: "fake.mp3", reason: "unreadable" }])
  })
})
