import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { app } from "electron"
import { editTags } from "./trackEditor.js"
import { scanFolder } from "./scanner.js"
import { runLibraryScan } from "./engineScan.js"
import { fakeEngine } from "./fakeEngine.js"
import { createTestDb } from "../db/testDb.js"

vi.mock("./engineScan.js", () => ({ runLibraryScan: vi.fn() }))

const fixture = path.join(import.meta.dirname, "../utils/__fixtures__/silence.flac")

let dir, db, file
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-editor-"))
  app.getPath.mockReturnValue(dir)
  runLibraryScan.mockImplementation(fakeEngine)
  file = path.join(dir, "music", "a.flac")
  fs.mkdirSync(path.dirname(file))
  fs.copyFileSync(fixture, file)
  db = createTestDb()
  await scanFolder(db, path.dirname(file))
})
afterEach(() => {
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})

const row = () => db.prepare("SELECT * FROM tracks").get()

describe("editTags", () => {
  it("rewrites the row in place, keeping likes, plays and one artist row", async () => {
    db.prepare("UPDATE tracks SET isLiked = 1, noOfPlays = 7").run()
    const before = row()

    const result = await editTags(db, [before.id], { title: "New", artist: "Someone", genre: "Jazz", year: 1959 })

    expect(result.failed).toEqual([])
    expect(db.prepare("SELECT COUNT(*) AS n FROM tracks").get().n).toBe(1)
    expect(row()).toMatchObject({ id: before.id, title: "New", artist: "Someone", genre: "Jazz", year: 1959, isLiked: 1, noOfPlays: 7 })
    expect(row().content_hash).toBeTruthy()
    expect(row().content_hash).not.toBe(before.content_hash)
    expect(db.prepare("SELECT name FROM artists").all()).toEqual([{ name: "Someone" }])
  })

  it("reports songs it cannot edit and carries on", async () => {
    const result = await editTags(db, [999, row().id], { album: "B" })
    expect(result.failed).toMatchObject([{ id: 999 }])
    expect(result.updated).toMatchObject([{ album: "B" }])
  })
})
