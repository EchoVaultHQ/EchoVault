import { app, ipcMain, safeStorage } from "electron"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import log from "../../logger.js"
import { DELETE_ARTIST_WITHOUT_TRACKS } from "../db/queries.js"
import { createCredentials } from "./credentials.js"
import { markDuplicates } from "./duplicates.js"
import { ADAPTERS } from "./registry.js"
import { syncServer } from "./sync.js"

const STATUS_BY_ERROR = { auth: "signed-out", unreachable: "offline" }

export function createServerService({ db, send, credentials, coverDir, adapters = ADAPTERS, fetchImpl = fetch }) {
  const state = new Map()
  const rowOf = (id) => db.prepare("SELECT * FROM servers WHERE id = ?").get(id)

  function info(server) {
    const signedIn = Boolean(credentials.load(server.id))
    const current = state.get(server.id) ?? { status: "ok", progress: 0, error: null }
    return {
      id: server.id,
      type: server.type,
      name: server.name,
      url: server.url,
      username: server.username,
      lastSyncedAt: server.last_synced_at,
      songCount: db.prepare("SELECT COUNT(*) AS n FROM tracks WHERE server_id = ?").get(server.id).n,
      ...current,
      status: signedIn ? current.status : "signed-out",
    }
  }

  function update(id, patch) {
    state.set(id, { status: "ok", progress: 0, error: null, ...state.get(id), ...patch })
    const server = rowOf(id)
    if (server) send("servers:status", info(server))
  }

  function accountFor(serverId) {
    const server = rowOf(serverId)
    const secret = server && credentials.load(server.id)
    const adapter = server && adapters[server.type]
    if (!secret || !adapter) return null
    return { server, adapter, account: { url: server.url, username: server.username, secret } }
  }

  // Only songs that are in the library can be asked for.
  function streamTarget(serverId, remoteId) {
    const found = accountFor(serverId)
    const row = found && db.prepare("SELECT * FROM tracks WHERE server_id = ? AND remote_id = ?").get(serverId, remoteId)
    return row ? { ...found, track: { ...row, remoteId: row.remote_id } } : null
  }

  const saveCover = (serverId) => async (request, key) => {
    const hash = crypto.createHash("sha1").update(String(key)).digest("hex")
    const file = path.join(coverDir, `server-${serverId}-${hash}.jpg`)
    if (fs.existsSync(file)) return file
    const response = await fetchImpl(request.url, { headers: request.headers, signal: AbortSignal.timeout(30_000) })
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null
    fs.mkdirSync(coverDir, { recursive: true })
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()))
    return file
  }

  async function sync(serverId) {
    const found = accountFor(serverId)
    if (!found) return update(serverId, { status: "signed-out" })
    update(serverId, { status: "syncing", error: null })
    try {
      await syncServer(db, {
        ...found,
        saveCover: saveCover(serverId),
        onProgress: (progress) => update(serverId, { progress }),
      })
      update(serverId, { status: "ok", progress: 0 })
    } catch (err) {
      const code = err.code && err.name === "ServerError" ? err.code : "failed"
      log.warn(`servers :: sync of ${serverId} failed ::`, err.message)
      update(serverId, { status: STATUS_BY_ERROR[code] ?? "ok", error: code, progress: 0 })
    }
    send("library:changed")
  }

  async function connect({ id, type, url, username, password } = {}) {
    const adapter = adapters[type]
    if (!adapter) return { ok: false, error: "failed" }
    let address
    try {
      address = adapter.normalizeUrl(url)
    } catch {
      return { ok: false, error: "unreachable" }
    }
    let signedIn
    try {
      signedIn = await adapter.signIn(address, String(username ?? ""), String(password ?? ""))
    } catch (err) {
      log.warn("servers :: sign-in failed ::", err.message)
      return { ok: false, error: err.code || "failed" }
    }
    address = signedIn.url ?? address
    // Signing in again from a server's card keeps its row, so songs, likes and
    // playlists survive an address change.
    const own = id && rowOf(id)
    const taken = db.prepare("SELECT id FROM servers WHERE type = ? AND url = ?").get(type, address)
    if (own && own.type === type && (!taken || taken.id === own.id)) {
      db.prepare("UPDATE servers SET url = ? WHERE id = ?").run(address, own.id)
    }
    db.prepare(
      `INSERT INTO servers (type, url, name, user_id, username) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(type, url) DO UPDATE SET name=excluded.name, user_id=excluded.user_id, username=excluded.username`
    ).run(type, address, signedIn.serverName, signedIn.userId, username)
    const server = db.prepare("SELECT * FROM servers WHERE type = ? AND url = ?").get(type, address)
    credentials.save(server.id, signedIn.secret)
    state.delete(server.id)
    void sync(server.id)
    return { ok: true, server: info(server) }
  }

  function disconnect(serverId) {
    db.prepare("DELETE FROM servers WHERE id = ?").run(serverId)
    db.prepare(DELETE_ARTIST_WITHOUT_TRACKS).run()
    credentials.remove(serverId)
    state.delete(serverId)
    markDuplicates(db)
    send("library:changed")
  }

  const impact = (serverId) =>
    db
      .prepare(
        `SELECT COUNT(*) AS songs,
           COALESCE(SUM(isLiked = 1), 0) AS liked,
           COALESCE(SUM(EXISTS (SELECT 1 FROM playlist_tracks p WHERE p.track_id = tracks.id)), 0) AS inPlaylists
         FROM tracks WHERE server_id = ?`
      )
      .get(serverId)

  const list = () => db.prepare("SELECT * FROM servers ORDER BY id").all().map(info)
  const syncAll = () => Promise.all(db.prepare("SELECT id FROM servers").all().map((s) => sync(s.id)))

  return { list, connect, disconnect, impact, sync, syncAll, accountFor, streamTarget }
}

let service = null
/** The running service, for the audio proxy and lyrics. Null before registration. */
export const serverService = () => service

export function registerServerHandlers(mainWindow, db) {
  service = createServerService({
    db,
    send: (channel, data) => {
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data)
    },
    credentials: createCredentials({ safeStorage, filePath: path.join(app.getPath("userData"), "servers-auth.json") }),
    coverDir: path.join(app.getPath("userData"), "covers"),
  })
  ipcMain.handle("servers:list", () => service.list())
  ipcMain.handle("servers:connect", (_e, input) => service.connect(input))
  ipcMain.handle("servers:disconnect", (_e, id) => service.disconnect(id))
  ipcMain.handle("servers:impact", (_e, id) => service.impact(id))
  ipcMain.handle("servers:sync", (_e, id) => service.sync(id))
  // Picks up what changed on the servers while the app was closed.
  service.syncAll().catch((err) => log.warn("servers :: launch sync failed ::", err.message))
}
