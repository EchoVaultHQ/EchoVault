// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

vi.mock("electron", () => ({ app: { getPath: () => "/tmp", getAppPath: () => "/tmp" } }))

import { createTestDb } from "../db/testDb.js"
import { syncServer } from "./sync.js"
import { createCredentials } from "./credentials.js"

const remote = (id, over = {}) => ({ remoteId: id, title: `T${id}`, artist: "Ar", album: "Al", albumId: "al1", duration: 100, container: "flac", codec: "flac", coverId: "c1", ...over })
const adapterOf = (...pages) => ({
  coverRequest: (_a, id) => ({ url: id }),
  async *listTracks() {
    for (const page of pages) {
      if (page instanceof Error) throw page
      yield page
    }
  },
})

let db
const server = { id: 1 }
const run = (adapter, saveCover = async () => null) => syncServer(db, { server, account: {}, adapter, saveCover })
const rows = () => db.prepare("SELECT * FROM tracks ORDER BY remote_id").all()
const like = (remoteId) => {
  db.prepare("UPDATE tracks SET isLiked = 1, noOfPlays = 5 WHERE remote_id = ?").run(remoteId)
  db.prepare("INSERT INTO playlist_tracks (playlist_id, track_id) SELECT 1, id FROM tracks WHERE remote_id = ?").run(remoteId)
}
const listed = () => db.prepare("SELECT t.remote_id FROM playlist_tracks p JOIN tracks t ON t.id = p.track_id").all().map((r) => r.remote_id)

beforeEach(() => {
  db = createTestDb()
  db.prepare("INSERT INTO servers (id, type, url) VALUES (1, 'navidrome', 'http://a')").run()
  db.prepare("INSERT INTO playlists (id, name) VALUES (1, 'P')").run()
})

describe("syncServer", () => {
  it("adds rows addressed by server and remote id", async () => {
    expect(await run(adapterOf([remote("a")]))).toEqual({ added: 1, updated: 0, removed: 0, total: 1 })
    expect(rows()[0]).toMatchObject({ file_path: "server://1/a", folder_id: null, server_id: 1, title: "Ta", container: "flac" })
    expect(db.prepare("SELECT name FROM artists WHERE id = ?").get(rows()[0].artist_id).name).toBe("Ar")
    expect(db.prepare("SELECT last_synced_at FROM servers").get().last_synced_at).toBeTruthy()
  })

  it("updates tags, keeps what the listener did, and never doubles", async () => {
    await run(adapterOf([remote("a")]))
    like("a")
    expect(await run(adapterOf([remote("a", { title: "New" })]))).toEqual({ added: 0, updated: 1, removed: 0, total: 1 })
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ title: "New", isLiked: 1, noOfPlays: 5 })
    expect(listed()).toEqual(["a"])
  })

  it("removes songs the server no longer lists", async () => {
    await run(adapterOf([remote("a"), remote("b")]))
    expect((await run(adapterOf([remote("a")]))).removed).toBe(1)
    expect(rows().map((r) => r.remote_id)).toEqual(["a"])
  })

  it("removes nothing when a later page fails", async () => {
    await run(adapterOf([remote("a"), remote("b")]))
    await expect(run(adapterOf([remote("a")], new Error("boom")))).rejects.toThrow("boom")
    expect(rows()).toHaveLength(2)
  })

  it("removes nothing when the server suddenly lists nothing", async () => {
    await run(adapterOf([remote("a")]))
    await expect(run(adapterOf())).rejects.toMatchObject({ code: "failed" })
    expect(rows()).toHaveLength(1)
  })

  it("carries likes, plays and playlists over to a new id for the same song", async () => {
    await run(adapterOf([remote("a", { title: "Same" })]))
    like("a")
    await run(adapterOf([remote("z", { title: "Same", duration: 101 })]))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ remote_id: "z", isLiked: 1, noOfPlays: 5 })
    expect(listed()).toEqual(["z"])
  })

  it("fetches one cover per album and survives a failing one", async () => {
    const saveCover = vi.fn(async (_req, key) => {
      if (key === "al2") throw new Error("no cover")
      return "/c/al1.jpg"
    })
    await run(adapterOf([remote("a"), remote("b")], [remote("c"), remote("d", { albumId: "al2" })]), saveCover)
    expect(saveCover).toHaveBeenCalledTimes(2)
    expect(rows().map((r) => r.cover)).toEqual(["/c/al1.jpg", "/c/al1.jpg", "/c/al1.jpg", null])
  })

  it("runs one sync per server at a time", async () => {
    const adapter = adapterOf([remote("a")])
    const first = run(adapter)
    expect(run(adapter)).toBe(first)
    await first
    const next = run(adapter)
    expect(next).not.toBe(first)
    await next
  })

  it("keeps likes when an earlier sync stopped after adding the new ids", async () => {
    await run(adapterOf([remote("a", { title: "Same" })]))
    like("a")
    await expect(run(adapterOf([remote("z", { title: "Same" })], new Error("boom")))).rejects.toThrow()
    await run(adapterOf([remote("z", { title: "Same" })]))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ remote_id: "z", isLiked: 1, noOfPlays: 5 })
    expect(listed()).toEqual(["z"])
  })

  it("folds a deleted copy's likes and plays into the identical one that stays", async () => {
    await run(adapterOf([remote("a", { title: "Same" }), remote("b", { title: "Same" })]))
    like("a")
    db.prepare("UPDATE tracks SET noOfPlays = 2 WHERE remote_id = 'b'").run()
    await run(adapterOf([remote("b", { title: "Same" })]))
    expect(rows()[0]).toMatchObject({ isLiked: 1, noOfPlays: 7 })
  })

  it("never hands likes to a different song that lacks tags", async () => {
    await run(adapterOf([remote("a", { title: "", artist: "" })]))
    like("a")
    await run(adapterOf([remote("z", { title: "", artist: "" })]))
    expect(rows()[0]).toMatchObject({ remote_id: "z", isLiked: 0 })
  })

  it("lists every page before fetching covers, so paging offsets stay true", async () => {
    const order = []
    const adapter = {
      coverRequest: () => ({}),
      async *listTracks() {
        order.push("page1")
        yield [remote("a")]
        order.push("page2")
        yield [remote("b", { albumId: "al2" })]
      },
    }
    await run(adapter, async () => void order.push("cover"))
    expect(order).toEqual(["page1", "page2", "cover", "cover"])
  })
})

describe("credentials", () => {
  const safeStorage = (available) => ({
    isEncryptionAvailable: () => available,
    encryptString: (v) => Buffer.from([...v].reverse().join("")),
    decryptString: (b) => [...b.toString()].reverse().join(""),
  })
  const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ev-cred-")), "servers.json")

  it("round-trips through encryption", () => {
    const filePath = file()
    createCredentials({ safeStorage: safeStorage(true), filePath }).save(1, { t: "TOKEN", s: "SALT" })
    expect(fs.readFileSync(filePath, "utf-8")).not.toContain("TOKEN")
    const again = createCredentials({ safeStorage: safeStorage(true), filePath })
    expect(again.load(1)).toEqual({ t: "TOKEN", s: "SALT" })
    again.remove(1)
    expect(again.load(1)).toBeNull()
  })

  it("keeps the secret in memory only without OS encryption", () => {
    const filePath = file()
    const store = createCredentials({ safeStorage: safeStorage(false), filePath })
    store.save(1, { t: "TOKEN", s: "SALT" })
    expect(fs.existsSync(filePath)).toBe(false)
    expect(store.load(1)).toEqual({ t: "TOKEN", s: "SALT" })
  })
})
