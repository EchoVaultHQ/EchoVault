// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

vi.mock("electron", () => ({ app: { getPath: () => "/tmp", getAppPath: () => "/tmp" } }))

import { createTestDb } from "./testDb.js"
import { initDB } from "./index.js"
import * as q from "./queries.js"
import { mergeMetadataDuplicates } from "../main/trackDedupe.js"

function seed(db) {
  db.prepare("INSERT INTO servers (id, type, url, username) VALUES (1, 'navidrome', 'http://s', 'u')").run()
  db.prepare(
    "INSERT INTO tracks (server_id, remote_id, file_path, title, album, artist) VALUES (1, 'a', 'server://1/a', 'T', 'Al', 'Ar')"
  ).run()
  return db
}
const count = (db) => db.prepare("SELECT COUNT(*) AS n FROM tracks").get().n

describe("server rows", () => {
  it("keeps server rows when orphan cleanup runs with no folders", () => {
    const db = seed(createTestDb())
    db.prepare(q.CLEAN_ORPHAN_TRACKS).run()
    expect(count(db)).toBe(1)
  })

  it("never merges a server row by metadata", () => {
    const db = seed(createTestDb())
    db.prepare("INSERT INTO tracks (file_path, title, album, artist) VALUES ('/m/t.flac', 'T', 'Al', 'Ar')").run()
    mergeMetadataDuplicates(db)
    expect(count(db)).toBe(2)
  })

  it("scanner, probe and loudness queries skip server rows", () => {
    const db = seed(createTestDb())
    expect(db.prepare(q.GET_KNOWN_TRACKS).all()).toEqual([])
    expect(db.prepare(q.GET_UNPROBED_PATHS).all()).toEqual([])
    expect(db.prepare(q.GET_LOUDNESS_CANDIDATES).all()).toEqual([])
    expect(db.prepare(q.GET_LOUDNESS_COUNTS).get().total).toBe(0)
  })

  it("deleting a server removes its rows", () => {
    const db = seed(createTestDb())
    db.prepare("DELETE FROM servers").run()
    expect(count(db)).toBe(0)
  })

  it("migrates an existing database", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ev-db-")), "t.db")
    initDB(file).close()
    expect(() => initDB(file).close()).not.toThrow()
  })
})
