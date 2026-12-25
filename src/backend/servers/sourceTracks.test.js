// @vitest-environment node
import { describe, it, expect, vi } from "vitest"

vi.mock("electron", () => ({ app: { getPath: () => "/tmp", getAppPath: () => "/tmp" }, ipcMain: { handle: vi.fn() } }))

import { createTestDb } from "../db/testDb.js"
import { getSourceTracks } from "../main/tracks.js"
import { markDuplicates } from "./duplicates.js"

describe("getSourceTracks", () => {
  it("lists what a source has, showing the winning copy", () => {
    const db = createTestDb()
    db.prepare("INSERT INTO servers (id, type, url) VALUES (1, 'navidrome', 'http://a'), (2, 'jellyfin', 'http://b')").run()
    const add = db.prepare("INSERT INTO tracks (server_id, file_path, title, album, artist, duration) VALUES (?, ?, ?, 'Al', 'Ar', 10)")
    add.run(null, "/m/both.flac", "Both")
    add.run(null, "/m/local.flac", "Local")
    add.run(1, "server://1/both", "Both")
    add.run(1, "server://1/shared", "Shared")
    add.run(2, "server://2/shared", "Shared")
    markDuplicates(db)
    const paths = (id) => getSourceTracks(db, id).map((t) => t.file_path)
    expect(paths("local")).toEqual(["/m/both.flac", "/m/local.flac"])
    expect(paths("1")).toEqual(["/m/both.flac", "server://1/shared"])
    expect(paths("2")).toEqual(["server://1/shared"])
    expect(paths("nope")).toEqual([])
  })
})
