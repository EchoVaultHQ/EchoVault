import { describe, it, expect, vi } from "vitest"
import { addColumnIfMissing, AUDIO_COLUMNS } from "./migrations.js"
import { UPDATE_TRACK_AUDIO } from "./queries.js"

describe("addColumnIfMissing", () => {
  it("runs the ALTER statement", () => {
    const db = { exec: vi.fn() }
    addColumnIfMissing(db, "ALTER TABLE tracks ADD COLUMN x INTEGER")
    expect(db.exec).toHaveBeenCalledWith("ALTER TABLE tracks ADD COLUMN x INTEGER")
  })

  it("swallows 'duplicate column' (already migrated) but rethrows anything else", () => {
    const dup = { exec: vi.fn(() => { throw new Error("duplicate column name: x") }) }
    expect(() => addColumnIfMissing(dup, "ALTER ...")).not.toThrow()
    const bad = { exec: vi.fn(() => { throw new Error("disk I/O error") }) }
    expect(() => addColumnIfMissing(bad, "ALTER ...")).toThrow("disk I/O error")
  })

  it("defines the three audio columns as nullable integers (NULL = not probed yet)", () => {
    expect(AUDIO_COLUMNS).toHaveLength(3)
    for (const [name, ddl] of [["bitDepth", AUDIO_COLUMNS[0]], ["sampleRate", AUDIO_COLUMNS[1]], ["bitrate", AUDIO_COLUMNS[2]]]) {
      expect(ddl).toBe(`ALTER TABLE tracks ADD COLUMN ${name} INTEGER`)
    }
  })
})

describe("UPDATE_TRACK_AUDIO", () => {
  it("updates exactly the three audio columns by path", () => {
    expect(UPDATE_TRACK_AUDIO.replace(/\s+/g, " ").trim()).toBe(
      "UPDATE tracks SET bitDepth = ?, sampleRate = ?, bitrate = ? WHERE file_path = ?"
    )
  })
})
