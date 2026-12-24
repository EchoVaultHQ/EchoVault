import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "node:fs"
import { dialog } from "electron"
import { syncRoots } from "./scanner.js"
import { watchFolders } from "./watcher.js"
import { mergeMetadataDuplicates } from "./trackDedupe.js"
import {
  addFolder,
  rescanLibrary,
  rescanFolder,
  cancelScan,
  checkFolderOverlap,
  folderHealth,
  getFolders,
  getFolderRemovalImpact,
} from "./library.js"

vi.mock("electron", () => ({
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: { handle: vi.fn() },
  shell: { openPath: vi.fn() },
}))
vi.mock("./scanner.js", () => ({ syncRoots: vi.fn() }))
vi.mock("./watcher.js", () => ({ watchFolders: vi.fn() }))
vi.mock("./trackDedupe.js", () => ({ promoteLocationOrDeleteTrack: vi.fn(), mergeMetadataDuplicates: vi.fn() }))

// A db stand-in that routes by SQL fragment; no native module needed.
function fakeDb({ folders = [], total = 0, impact } = {}) {
  const state = { total, folders }
  return {
    state,
    prepare(sql) {
      return {
        all: () => (/FROM folders f/.test(sql) ? state.folders.map((p) => ({ id: 1, path: p, trackCount: 0 })) : state.folders.map((p) => ({ path: p }))),
        get: () => (/COUNT\(\*\) AS total/.test(sql) ? { total: state.total } : /noOfPlays/.test(sql) ? impact : undefined),
        run: () => {},
      }
    },
  }
}

let win
beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(fs, "accessSync").mockImplementation(() => {})
  win = { isDestroyed: () => false, webContents: { send: vi.fn() } }
})

const sent = (channel) => win.webContents.send.mock.calls.filter((c) => c[0] === channel).map((c) => c[1])

describe("checkFolderOverlap", () => {
  it("flags exact duplicates, folders inside an existing one, and folders that contain one", () => {
    const w = checkFolderOverlap(["/music/FLAC"], ["/music/FLAC", "/music/FLAC/rock", "/music", "/other"])
    expect(w.map((x) => [x.path, x.kind])).toEqual([
      ["/music/FLAC", "duplicate"],
      ["/music/FLAC/rock", "inside"],
      ["/music", "contains"],
    ])
  })

  it("does not confuse siblings that merely share a prefix", () => {
    expect(checkFolderOverlap(["/music/FLAC"], ["/music/FLAC-songs"])).toEqual([])
  })
})

describe("folderHealth", () => {
  it("reports ok, missing and unreadable", () => {
    fs.accessSync.mockImplementationOnce(() => {})
    expect(folderHealth("/a")).toBe("ok")
    fs.accessSync.mockImplementationOnce(() => { throw Object.assign(new Error("x"), { code: "ENOENT" }) })
    expect(folderHealth("/a")).toBe("missing")
    fs.accessSync.mockImplementationOnce(() => { throw Object.assign(new Error("x"), { code: "EACCES" }) })
    expect(folderHealth("/a")).toBe("unreadable")
  })

  it("getFolders attaches health to every folder", () => {
    fs.accessSync.mockImplementationOnce(() => { throw Object.assign(new Error("x"), { code: "ENOENT" }) })
    expect(getFolders(fakeDb({ folders: ["/gone"] }))[0].health).toBe("missing")
  })
})

describe("scans", () => {
  it("rescan skips unreachable folders and reports them in the result", async () => {
    fs.accessSync.mockImplementation((p) => {
      if (p === "/unplugged") throw Object.assign(new Error("x"), { code: "ENOENT" })
    })
    const db = fakeDb({ folders: ["/music", "/unplugged"] })
    await rescanLibrary(win, db)
    expect(syncRoots).toHaveBeenCalledTimes(1)
    expect(syncRoots).toHaveBeenCalledWith(db, ["/music"], expect.any(Object))
    const [result] = sent("library:scan-result")
    expect(result.unreachable).toEqual([{ path: "/unplugged", health: "missing" }])
    expect(result.canceled).toBe(false)
    expect(mergeMetadataDuplicates).toHaveBeenCalled()
    expect(watchFolders).toHaveBeenCalled()
  })

  it("reports how many tracks were added", async () => {
    const db = fakeDb({ folders: ["/music"], total: 10 })
    syncRoots.mockImplementation(async () => { db.state.total = 14 })
    await rescanLibrary(win, db)
    expect(sent("library:scan-result")[0].added).toBe(4)
  })

  it("rescanFolder scans only that folder", async () => {
    const db = fakeDb({ folders: ["/a", "/b"] })
    await rescanFolder(win, db, "/b")
    expect(syncRoots).toHaveBeenCalledTimes(1)
    expect(syncRoots.mock.calls[0][1]).toEqual(["/b"])
  })

  it("reports the engine's total, and cancel aborts the scan", async () => {
    const db = fakeDb({ folders: ["/a", "/b"] })
    syncRoots.mockImplementation(async (_db, _roots, { onTotal, onFile, signal }) => {
      onTotal(2)
      onFile({ filePath: "/a/1.flac" })
      expect(cancelScan()).toEqual({ success: true, scanning: true })
      expect(signal.aborted).toBe(true)
      throw new Error("scan canceled")
    })
    await rescanLibrary(win, db)
    expect(sent("library:scan-progress")[0]).toMatchObject({ current: 1, total: 2, pct: 50, folderPath: "/a" })
    expect(sent("library:scan-result")[0]).toMatchObject({ canceled: true, checked: 1, total: 2 })
  })

  it("cancel with nothing running is a harmless no-op", () => {
    expect(cancelScan()).toEqual({ success: true, scanning: false })
  })

  it("addFolder skips exact duplicates and warns about nested folders", async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/music", "/music/sub"] })
    const db = fakeDb({ folders: ["/music"] })
    await addFolder(win, db)
    expect(syncRoots.mock.calls.map((c) => c[1])).toEqual([["/music/sub"]])
    const warnings = sent("library:folder-warnings")[0]
    expect(warnings.map((w) => w.kind)).toEqual(["duplicate", "inside"])
  })

  it("addFolder with only duplicates scans nothing", async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ["/music"] })
    await addFolder(win, fakeDb({ folders: ["/music"] }))
    expect(syncRoots).not.toHaveBeenCalled()
    expect(sent("library:scan-result")).toEqual([])
  })
})

describe("getFolderRemovalImpact", () => {
  it("returns tracks, plays and playlist membership, defaulting to zero", () => {
    expect(getFolderRemovalImpact(fakeDb({ impact: { tracks: 78, plays: 40, inPlaylists: 5 } }), "/m")).toEqual({ tracks: 78, plays: 40, inPlaylists: 5 })
    expect(getFolderRemovalImpact(fakeDb({}), "/m")).toEqual({ tracks: 0, plays: 0, inPlaylists: 0 })
  })
})
