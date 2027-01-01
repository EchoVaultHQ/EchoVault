import fs from "fs"
import os from "os"
import path from "path"
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const handlers = {}
const dialog = { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() }
vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir(), getAppPath: () => process.cwd() },
  ipcMain: { handle: (channel, fn) => (handlers[channel] = fn) },
  dialog,
}))
vi.mock("../servers/ipc.js", () => ({ serverService: () => null }))

const { createTestDb } = await import("../db/testDb.js")
const { registerTransferHandlers } = await import("./transfer.js")

let db, dir
const call = (channel, ...args) => handlers[channel]({}, ...args)
beforeEach(() => {
  db = createTestDb()
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "transfer-"))
  registerTransferHandlers({}, db)
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("transfer handlers", () => {
  it("does nothing when a dialog is cancelled", async () => {
    dialog.showSaveDialog.mockResolvedValue({ canceled: true })
    dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] })
    for (const channel of ["transfer:export-backup", "transfer:restore-backup", "transfer:import-playlist"]) {
      expect(await call(channel)).toEqual({ canceled: true })
    }
    expect(await call("transfer:export-playlist", "liked")).toEqual({ canceled: true })
  })

  it("writes a backup and restores it, restoring likes", async () => {
    db.prepare("INSERT INTO tracks (file_path, title, isLiked) VALUES ('/a.mp3', 'A', 1)").run()
    const file = path.join(dir, "b.json")
    dialog.showSaveDialog.mockResolvedValue({ filePath: file })
    expect(await call("transfer:export-backup")).toEqual({ songs: 1, playlists: 0 })
    db.prepare("UPDATE tracks SET isLiked = 0").run()
    dialog.showOpenDialog.mockResolvedValue({ filePaths: [file] })
    expect(await call("transfer:restore-backup")).toMatchObject({ likes: 1 })
    expect(db.prepare("SELECT isLiked FROM tracks").get().isLiked).toBe(1)
  })

  it("rejects a file that is not JSON", async () => {
    const file = path.join(dir, "x.json")
    fs.writeFileSync(file, "nope")
    dialog.showOpenDialog.mockResolvedValue({ filePaths: [file] })
    await expect(call("transfer:restore-backup")).rejects.toThrow("backup-invalid")
  })

  it("keeps a playlist name usable as a file name", async () => {
    const { lastInsertRowid } = db.prepare("INSERT INTO playlists (name) VALUES ('a/b: c?')").run()
    dialog.showSaveDialog.mockResolvedValue({ canceled: true })
    await call("transfer:export-playlist", lastInsertRowid)
    expect(dialog.showSaveDialog.mock.lastCall[1].defaultPath).toBe("a_b_ c_.m3u8")
  })
})
