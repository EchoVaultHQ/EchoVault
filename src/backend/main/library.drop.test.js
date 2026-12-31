import { describe, it, expect } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { dropPaths } from "./library.js"
import { createTestDb } from "../db/testDb.js"

describe("dropPaths", () => {
  it("returns songs already in the library and counts the rest", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-drop-"))
    const [known, loose] = ["a.flac", "b.flac"].map((name) => path.join(dir, name))
    fs.writeFileSync(known, "")
    fs.writeFileSync(loose, "")
    const db = createTestDb()
    db.prepare("INSERT INTO tracks (file_path, title) VALUES (?, ?)").run(known, "A")
    try {
      const result = await dropPaths(null, db, [known, loose, path.join(dir, "gone")])
      expect(result.tracks.map((t) => t.title)).toEqual(["A"])
      expect(result.unknown).toBe(1)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
