import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { defaultOutputCandidates, resolveOutputFolder } from "./enhanceOutput.js"

function fakeDb() {
  const rows = new Map()
  let next = 1
  return {
    prepare(sql) {
      if (/INSERT/i.test(sql)) {
        return {
          run(p) {
            if (rows.has(p)) return { changes: 0 }
            rows.set(p, next++)
            return { changes: 1 }
          },
        }
      }
      return { get: (p) => (rows.has(p) ? { id: rows.get(p) } : undefined) }
    },
    rows,
  }
}

describe("enhanceOutput", () => {
  let tmp, db, scanFolder, watchFolders, getPath
  const mk = (over = {}) => ({
    app: { getPath: (k) => getPath(k) },
    fs,
    scanFolder,
    watchFolders,
    ...over,
  })

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ev-out-"))
    db = fakeDb()
    scanFolder = vi.fn(async () => {})
    watchFolders = vi.fn()
    getPath = (k) => path.join(tmp, k)
    for (const k of ["music", "home", "userData"]) fs.mkdirSync(path.join(tmp, k))
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it("creates a missing default folder", async () => {
    const r = await resolveOutputFolder(db, null, mk())
    expect(r.created).toBe(true)
    expect(r.fellBack).toBe(false)
    expect(fs.existsSync(r.path)).toBe(true)
    expect(path.basename(r.path)).toBe("EchoVault Enhanced")
    expect(r.path).toBe(path.join(tmp, "music", "EchoVault Enhanced"))
  })

  it("existing registered folder is not created or rescanned", async () => {
    await resolveOutputFolder(db, null, mk())
    scanFolder.mockClear()
    watchFolders.mockClear()
    const r = await resolveOutputFolder(db, null, mk())
    expect(r.created).toBe(false)
    expect(scanFolder).not.toHaveBeenCalled()
    expect(watchFolders).not.toHaveBeenCalled()
  })

  it("falls back when requested is not writable", async () => {
    const file = path.join(tmp, "afile")
    fs.writeFileSync(file, "x")
    const r = await resolveOutputFolder(db, path.join(file, "sub"), mk())
    expect(r.fellBack).toBe(true)
    expect(r.path).toBe(path.join(tmp, "music", "EchoVault Enhanced"))
  })

  it("skips a throwing music getter", async () => {
    getPath = (k) => {
      if (k === "music") throw new Error("nope")
      return path.join(tmp, k)
    }
    const r = await resolveOutputFolder(db, null, mk())
    expect(r.path).toBe(path.join(tmp, "home", "EchoVault Enhanced"))
  })

  it("scans and watches once when newly inserted", async () => {
    const r = await resolveOutputFolder(db, null, mk())
    expect(scanFolder).toHaveBeenCalledTimes(1)
    expect(scanFolder.mock.calls[0][1]).toBe(r.path)
    expect(watchFolders).toHaveBeenCalledTimes(1)
  })

  it("rejects when nothing is writable", async () => {
    const file = path.join(tmp, "afile")
    fs.writeFileSync(file, "x")
    getPath = () => file
    await expect(resolveOutputFolder(db, null, mk())).rejects.toThrow(/No writable output folder/)
  })

  it("defaultOutputCandidates uses path.join", () => {
    const c = defaultOutputCandidates((k) => path.join("base", k))
    expect(c).toEqual([
      path.join("base", "music", "EchoVault Enhanced"),
      path.join("base", "home", "EchoVault Enhanced"),
      path.join("base", "userData", "enhanced"),
    ])
  })
})
