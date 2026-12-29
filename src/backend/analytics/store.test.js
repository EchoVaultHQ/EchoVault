import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it } from "vitest"
import { createStore, SCHEMA } from "./store.js"

// better-sqlite3 is built for Electron; node:sqlite has the same calls the store uses.
let db, store
beforeEach(() => {
  db = new DatabaseSync(":memory:")
  db.exec(SCHEMA)
  store = createStore(db)
})

describe("lookup queue", () => {
  it("lists artists never looked up, and retries failures after a day", () => {
    db.exec("INSERT INTO library_artists (name) VALUES ('A'), ('B')")
    store.saveArtist({ name: "B", status: "error" })
    expect(store.pendingArtists()).toEqual(["A"])
    db.exec("UPDATE artists SET checked_at = checked_at - 90000")
    expect(store.pendingArtists().sort()).toEqual(["A", "B"])
  })

  it("asks again for artists saved before genres were kept", () => {
    db.exec("INSERT INTO library_artists (name) VALUES ('A')")
    db.exec("INSERT INTO artists (name, country, status) VALUES ('A', 'GB', 'found')")
    expect(store.pendingArtists()).toEqual(["A"])
    store.saveArtist({ name: "A", country: "GB", status: "found", genres: ["Pop"] })
    expect(store.pendingArtists()).toEqual([])
    expect(store.artistGenres().get("a")).toEqual(["Pop"])
  })

  it("is on until the user turns it off", () => {
    expect(store.lookupEnabled()).toBe(true)
    store.setLookupEnabled(false)
    expect(store.lookupEnabled()).toBe(false)
  })
})
