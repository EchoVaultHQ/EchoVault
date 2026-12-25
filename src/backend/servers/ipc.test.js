// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp", getAppPath: () => "/tmp" },
  ipcMain: { handle: vi.fn() },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { createTestDb } from "../db/testDb.js"
import { createServerService } from "./ipc.js"
import { createCredentials } from "./credentials.js"
import { ServerError } from "./errors.js"

const track = { remoteId: "a", title: "T", artist: "Ar", album: "Al", albumId: "al", duration: 10, container: "flac", codec: "flac", coverId: "c" }
let db, send, fail, service
const adapter = {
  normalizeUrl: (u) => u.replace(/\/$/, ""),
  signIn: async (_url, _user, password) => {
    if (password !== "pw") throw new ServerError("auth")
    return { secret: { t: "TOKEN", s: "SALT" }, userId: null, serverName: "Navidrome" }
  },
  coverRequest: () => ({ url: "http://h/cover", headers: {} }),
  async *listTracks() {
    if (fail) throw new ServerError(fail)
    yield [track]
  },
}
const input = { type: "navidrome", url: "http://h/", username: "me", password: "pw" }
const connect = async (over) => {
  const result = await service.connect({ ...input, ...over })
  if (result.ok) await service.sync(result.server.id)
  return result
}

beforeEach(() => {
  fail = null
  db = createTestDb()
  send = vi.fn()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ev-srv-"))
  service = createServerService({
    db,
    send,
    adapters: { navidrome: adapter },
    credentials: createCredentials({ safeStorage: { isEncryptionAvailable: () => false }, filePath: path.join(dir, "s.json") }),
    coverDir: dir,
    fetchImpl: async () => new Response("img", { headers: { "content-type": "image/jpeg" } }),
  })
})

describe("server service", () => {
  it("connects, syncs and reports without secrets", async () => {
    const { ok, server } = await connect()
    expect(ok).toBe(true)
    const [info] = service.list()
    expect(info).toMatchObject({ id: server.id, type: "navidrome", name: "Navidrome", url: "http://h", username: "me", songCount: 1, status: "ok", error: null })
    expect(JSON.stringify([service.list(), send.mock.calls])).not.toMatch(/TOKEN|SALT/)
    const { cover } = db.prepare("SELECT cover FROM tracks").get()
    expect(fs.readFileSync(cover, "utf-8")).toBe("img")
    expect(send).toHaveBeenCalledWith("library:changed")
  })

  it("stores the address the adapter ended up at", async () => {
    const signIn = adapter.signIn
    adapter.signIn = async (...args) => ({ ...(await signIn(...args)), url: "https://h" })
    await connect()
    adapter.signIn = signIn
    expect(service.list()[0].url).toBe("https://h")
  })

  it("reuses the row when connecting to the same address again", async () => {
    await connect()
    await connect({ url: "http://h" })
    expect(service.list()).toHaveLength(1)
    expect(service.list()[0].songCount).toBe(1)
  })

  it("inserts nothing for a wrong password or unknown type", async () => {
    expect(await connect({ password: "no" })).toEqual({ ok: false, error: "auth" })
    expect((await connect({ type: "nope" })).ok).toBe(false)
    expect(service.list()).toEqual([])
  })

  it.each([
    ["unreachable", "offline"],
    ["auth", "signed-out"],
  ])("keeps rows when a sync fails with %s", async (code, status) => {
    const { server } = await connect()
    fail = code
    await service.sync(server.id)
    expect(service.list()[0]).toMatchObject({ status, error: code, songCount: 1 })
  })

  it("counts what disconnecting removes, then removes it", async () => {
    const { server } = await connect()
    db.prepare("UPDATE tracks SET isLiked = 1").run()
    db.prepare("INSERT INTO playlists (id, name) VALUES (1, 'P')").run()
    db.prepare("INSERT INTO playlist_tracks (playlist_id, track_id) SELECT 1, id FROM tracks").run()
    expect(service.impact(server.id)).toEqual({ songs: 1, liked: 1, inPlaylists: 1 })
    send.mockClear()
    service.disconnect(server.id)
    expect(service.list()).toEqual([])
    expect(db.prepare("SELECT COUNT(*) AS n FROM tracks").get().n).toBe(0)
    expect(service.accountFor(server.id)).toBeNull()
    expect(send).toHaveBeenCalledWith("library:changed")
  })

  it("moves an existing server to a new address instead of adding a second one", async () => {
    const { server } = await connect()
    db.prepare("UPDATE tracks SET isLiked = 1").run()
    const moved = await connect({ id: server.id, url: "http://new" })
    expect(moved.server.id).toBe(server.id)
    expect(service.list()).toHaveLength(1)
    expect(service.list()[0]).toMatchObject({ url: "http://new", songCount: 1 })
    expect(db.prepare("SELECT isLiked FROM tracks").get().isLiked).toBe(1)
  })
})
