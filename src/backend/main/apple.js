import fs from "node:fs"
import path from "node:path"
import { app, ipcMain, safeStorage } from "electron"
import log from "../../logger.js"
import { createAppleClient, isValidAppleId } from "./appleClient.js"
import {
  appleSupport,
  checkFairPlayRuntime,
  installFairPlayRuntime,
} from "./appleDownloader.js"
import {
  createAppleSidecar,
  HELPER_STATES,
  resolveAppleHelperPath,
} from "./appleSidecar.js"

const VALID_QUALITIES = new Set(["hires", "lossless", "aac"])

let sidecarInstance = null
let activeClient = null
let activeDb = null
let activeWindow = null
let activeSupport = null
let installAbort = null

function getAppleDir() {
  return path.join(app.getPath("userData"), "apple")
}

function getAuthPath() {
  return path.join(getAppleDir(), "apple-auth.json")
}

function encryptSecret(value) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("OS credential encryption (safeStorage) unavailable")
  }
  return safeStorage.encryptString(value).toString("base64")
}

function decryptSecret(base64) {
  return safeStorage.decryptString(Buffer.from(base64, "base64"))
}

function readStoredAuth() {
  try {
    const raw = JSON.parse(fs.readFileSync(getAuthPath(), "utf-8"))
    if (raw?.forgotten) return null
    if (!raw?.encryptedMut) return null
    const mediaUserToken = safeStorage.isEncryptionAvailable()
      ? decryptSecret(raw.encryptedMut)
      : raw.plainMut || ""
    const devToken =
      raw.encryptedDevToken && safeStorage.isEncryptionAvailable()
        ? decryptSecret(raw.encryptedDevToken)
        : raw.plainDevToken || ""
    if (!mediaUserToken) return null
    return {
      mediaUserToken,
      devToken,
      storefront: raw.storefront || "",
      generation: raw.generation || 0,
    }
  } catch {
    return null
  }
}

function writeStoredAuth({ devToken = "", mediaUserToken = "", storefront = "", forgotten = false }) {
  const dir = getAppleDir()
  fs.mkdirSync(dir, { recursive: true })
  const generation = Date.now()
  const useSafeStorage = safeStorage.isEncryptionAvailable()
  const payload = {
    generation,
    forgotten,
    storefront,
    encrypted: useSafeStorage,
  }
  if (!forgotten && mediaUserToken) {
    if (useSafeStorage) {
      payload.encryptedMut = encryptSecret(mediaUserToken)
      if (devToken) payload.encryptedDevToken = encryptSecret(devToken)
    } else {
      // Fallback for Linux without Secret Service (0600 owner-only).
      payload.plainMut = mediaUserToken
      if (devToken) payload.plainDevToken = devToken
    }
  }
  const target = getAuthPath()
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload), { mode: 0o600 })
  fs.renameSync(tmp, target)
}

function getPref(key, fallback = null) {
  if (!activeDb) return fallback
  try {
    const row = activeDb.prepare("SELECT value FROM apple_prefs WHERE key = ?").get(key)
    return row?.value ?? fallback
  } catch {
    return fallback
  }
}

function setPref(key, value) {
  if (!activeDb) return
  activeDb
    .prepare(
      "INSERT INTO apple_prefs (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    )
    .run(key, String(value))
}

function emitAuthState(payload) {
  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.webContents.send("apple:auth-state", payload)
  }
}

export function emitAppleStreamInfo(info) {
  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.webContents.send("apple:stream-info", info)
  }
}

export function getAppleClient() {
  if (!activeClient) {
    const stored = readStoredAuth()
    activeClient = createAppleClient({
      cacheDir: getAppleDir(),
      coversDir: path.join(getAppleDir(), "covers"),
      devToken: stored?.devToken || "",
      mediaUserToken: stored?.mediaUserToken || "",
      storefront: stored?.storefront || "",
    })
  }
  return activeClient
}

export function getAppleSidecar() {
  return sidecarInstance
}

export function getAppleQualityPref() {
  const val = getPref("quality", "hires")
  return VALID_QUALITIES.has(val) ? val : "hires"
}

export async function stopAppleSidecar() {
  if (installAbort) {
    installAbort.abort()
    installAbort = null
  }
  if (sidecarInstance) {
    await sidecarInstance.stop().catch((err) => {
      log.warn("apple :: sidecar stop failed:", err.message)
    })
    sidecarInstance = null
  }
}

async function ensureSidecarStarted() {
  const sup = activeSupport || (await appleSupport())
  activeSupport = sup
  if (!sup.supported) return null
  if (sidecarInstance && sidecarInstance.getState() === HELPER_STATES.READY) {
    return sidecarInstance
  }
  const binaryPath = resolveAppleHelperPath({ appPath: app.getAppPath() })
  if (!binaryPath) {
    log.warn("apple :: echovault-apple-helper binary not found")
    return null
  }
  if (!sidecarInstance) {
    sidecarInstance = createAppleSidecar({
      mode: sup.mode,
      binaryPath,
      distro: sup.distro || null,
    })
    sidecarInstance.on("state", ({ state, reason }) => {
      emitAuthState({ helperState: state, helperReason: reason || null })
    })
    sidecarInstance.on("event", (msg) => {
      if (msg.event === "state") emitAuthState(msg)
    })
  }
  if (sidecarInstance.getState() === HELPER_STATES.STOPPED) {
    sidecarInstance.start()
  }
  // Wait briefly for ready handshake
  if (sidecarInstance.getState() !== HELPER_STATES.READY) {
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 6000)
      const onState = ({ state }) => {
        if (state === HELPER_STATES.READY || state === HELPER_STATES.FAILED || state === HELPER_STATES.UNAVAILABLE) {
          clearTimeout(t)
          sidecarInstance?.off("state", onState)
          resolve()
        }
      }
      sidecarInstance.on("state", onState)
    })
  }
  return sidecarInstance
}

async function linkDrmAccount() {
  const sidecar = await ensureSidecarStarted()
  if (!sidecar || sidecar.getState() !== HELPER_STATES.READY) {
    throw new Error("Apple Music helper is not ready")
  }
  const acct = await sidecar.send("get_account")
  const mut = acct?.media_user_token || acct?.mediaUserToken
  if (!mut) throw new Error("Apple Music helper returned no Media-User-Token")

  const client = getAppleClient()
  const devToken = await client.fetchDeveloperToken()
  client.setCredentials({ devToken, mediaUserToken: mut, storefront: "" })
  const storefront = await client.getAccountStorefront()
  writeStoredAuth({ devToken, mediaUserToken: mut, storefront })
  return { storefront }
}

function toCoverDataUrl(localPath) {
  if (!localPath) return null
  return localPath.startsWith("/") ? `echovault://${localPath}` : `echovault:///${localPath}`
}

async function attachLocalCovers(data) {
  const client = getAppleClient()
  const applyItem = async (item) => {
    if (!item?.coverUrl) return item
    const local = await client.cacheCoverArt(item.coverUrl)
    return local ? { ...item, cover: local, coverDataUrl: toCoverDataUrl(local) } : item
  }
  if (Array.isArray(data)) {
    return Promise.all(data.map(applyItem))
  }
  return applyItem(data)
}

async function ensureAppleSidecarReady({ waitForSession = true, timeoutMs = 20000 } = {}) {
  const sidecar = await ensureSidecarStarted()
  if (!sidecar || sidecar.getState() !== HELPER_STATES.READY) {
    return null
  }
  if (!waitForSession || !getAppleClient().getState().hasMediaUserToken) {
    return sidecar
  }
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const s = await sidecar.send("status", {}, 5000)
      if (s?.active) return sidecar
      if (!s?.restoring) return sidecar
    } catch {
      return sidecar
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  return sidecar
}

export { ensureAppleSidecarReady }

export function registerAppleHandlers(mainWindow, db) {
  activeWindow = mainWindow
  activeDb = db
  const client = getAppleClient()
  // Warm up the FairPlay sidecar in the background if the user already has a saved session
  // so catalog playback doesn't fail with 503 after restarting the app.
  if (client.getState().hasMediaUserToken) {
    ensureSidecarStarted().catch((err) => {
      log.warn("apple :: background sidecar warmup failed:", err.message)
    })
  }

  ipcMain.handle("apple:support", async () => {
    activeSupport = await appleSupport()
    const helperPath = resolveAppleHelperPath({ appPath: app.getAppPath() })
    return {
      ...activeSupport,
      helperPresent: Boolean(helperPath),
      secureStorageAvailable: safeStorage.isEncryptionAvailable(),
    }
  })

  ipcMain.handle("apple:recheck-env", async () => {
    activeSupport = await appleSupport()
    return checkFairPlayRuntime({ support: activeSupport })
  })

  ipcMain.handle("apple:check-runtime", async () => {
    activeSupport = await appleSupport()
    return checkFairPlayRuntime({ support: activeSupport })
  })

  ipcMain.handle("apple:install-runtime", async () => {
    if (installAbort) return { ok: false, error: "install-already-running" }
    activeSupport = await appleSupport()
    installAbort = new AbortController()
    try {
      const res = await installFairPlayRuntime({
        support: activeSupport,
        signal: installAbort.signal,
        onProgress: (progress) => {
          if (activeWindow && !activeWindow.isDestroyed()) {
            activeWindow.webContents.send("apple:setup-progress", progress)
          }
        },
      })
      return res
    } catch (err) {
      log.warn("apple :: runtime install failed:", err.message)
      return { ok: false, error: err.message }
    } finally {
      installAbort = null
    }
  })

  ipcMain.handle("apple:cancel-install", () => {
    if (installAbort) {
      installAbort.abort()
      installAbort = null
    }
    return { ok: true }
  })

  ipcMain.handle("apple:get-status", async () => {
    const sup = activeSupport || (await appleSupport())
    activeSupport = sup
    const runtime = await checkFairPlayRuntime({ support: sup })
    const clientState = getAppleClient().getState()
    const helperPath = resolveAppleHelperPath({ appPath: app.getAppPath() })
    return {
      supported: sup.supported,
      mode: sup.mode || null,
      distro: sup.distro || null,
      reason: sup.reason || null,
      helperPresent: Boolean(helperPath),
      helperState: sidecarInstance?.getState() || HELPER_STATES.STOPPED,
      runtimeReady: runtime.ready,
      signedIn: clientState.hasMediaUserToken,
      storefront: clientState.storefront || null,
      quality: getAppleQualityPref(),
      secureStorageAvailable: safeStorage.isEncryptionAvailable(),
    }
  })

  ipcMain.handle("apple:sign-in", async (_e, { appleId, password } = {}) => {
    if (!appleId || !password) return { step: "failed", message: "Email and password are required" }
    const sidecar = await ensureSidecarStarted()
    if (!sidecar || sidecar.getState() !== HELPER_STATES.READY) {
      return { step: "failed", message: "Apple Music helper is not available" }
    }
    try {
      const res = await sidecar.send("sign_in", { apple_id: appleId, password })
      if (res.step === "done") {
        const linked = await linkDrmAccount()
        return { step: "done", storefront: linked.storefront }
      }
      return res
    } catch (err) {
      return { step: "failed", message: err.message }
    }
  })

  ipcMain.handle("apple:submit-code", async (_e, code) => {
    const sidecar = getAppleSidecar()
    if (!sidecar || sidecar.getState() !== HELPER_STATES.READY) {
      return { step: "failed", message: "No sign-in in progress" }
    }
    try {
      const res = await sidecar.send("submit_code", { code: String(code || "") })
      if (res.step === "done") {
        const linked = await linkDrmAccount()
        return { step: "done", storefront: linked.storefront }
      }
      return res
    } catch (err) {
      return { step: "failed", message: err.message }
    }
  })

  ipcMain.handle("apple:resend-code", async () => {
    const sidecar = getAppleSidecar()
    if (!sidecar || sidecar.getState() !== HELPER_STATES.READY) {
      return { step: "failed", message: "No sign-in in progress" }
    }
    try {
      return await sidecar.send("resend_code")
    } catch (err) {
      return { step: "failed", message: err.message }
    }
  })

  ipcMain.handle("apple:cancel-sign-in", async () => {
    const sidecar = getAppleSidecar()
    if (sidecar && sidecar.getState() === HELPER_STATES.READY) {
      await sidecar.send("cancel_sign_in").catch(() => {})
    }
    return { ok: true }
  })

  ipcMain.handle("apple:sign-out", async (_e, scope = "account") => {
    const safeScope = scope === "device" ? "device" : "account"
    const sidecar = getAppleSidecar()
    if (sidecar && sidecar.getState() === HELPER_STATES.READY) {
      await sidecar.send("sign_out", { scope: safeScope }).catch(() => {})
    }
    getAppleClient().clearSession()
    writeStoredAuth({ forgotten: true })
    emitAuthState({ signedIn: false, storefront: null })
    return { ok: true }
  })

  ipcMain.handle("apple:get-quality", () => getAppleQualityPref())

  ipcMain.handle("apple:set-quality", (_e, pref) => {
    if (!VALID_QUALITIES.has(pref)) return { ok: false, error: "invalid-quality" }
    setPref("quality", pref)
    return { ok: true, quality: pref }
  })

  ipcMain.handle("apple:home", async () => {
    const home = await getAppleClient().getHome()
    const shelves = await Promise.all(
      home.shelves.map(async (shelf) => ({
        ...shelf,
        items: await attachLocalCovers(shelf.items),
      }))
    )
    return { shelves }
  })

  ipcMain.handle("apple:search", async (_e, query) => {
    const res = await getAppleClient().search(query)
    return {
      songs: await attachLocalCovers(res.songs),
      albums: await attachLocalCovers(res.albums),
      artists: await attachLocalCovers(res.artists),
      playlists: await attachLocalCovers(res.playlists),
    }
  })

  ipcMain.handle("apple:suggestions", (_e, query) => getAppleClient().getSuggestions(query))

  // Decoration only: any failure means the still cover, so never reject.
  ipcMain.handle("apple:motion-art", async (_e, query) => {
    try {
      return await getAppleClient().getMotionArtwork(query || {})
    } catch (err) {
      log.warn("apple :: motion art failed:", err.message)
      return null
    }
  })

  ipcMain.handle("apple:album", async (_e, id) => {
    const album = await getAppleClient().getAlbum(id)
    const cover = await attachLocalCovers(album)
    return {
      ...cover,
      tracks: album.tracks.map((t) => ({
        ...t,
        cover: cover.cover,
        coverDataUrl: cover.coverDataUrl || null,
      })),
    }
  })

  ipcMain.handle("apple:playlist", async (_e, id) => {
    const playlist = await getAppleClient().getPlaylist(id)
    const cover = await attachLocalCovers(playlist)
    return {
      ...cover,
      tracks: await attachLocalCovers(playlist.tracks),
    }
  })

  ipcMain.handle("apple:playlist-page", async (_e, { next, coverUrl } = {}) => {
    const page = await getAppleClient().getPlaylistPage(next, coverUrl)
    return { ...page, tracks: await attachLocalCovers(page.tracks) }
  })

  ipcMain.handle("apple:artist", async (_e, id) => {
    const artist = await getAppleClient().getArtist(id)
    const cover = await attachLocalCovers(artist)
    return {
      ...cover,
      topSongs: await attachLocalCovers(artist.topSongs),
      albums: await attachLocalCovers(artist.albums),
    }
  })

  ipcMain.handle("apple:library", async (_e, { section = "songs", limit = 50, offset = 0 } = {}) => {
    const res = await getAppleClient().getLibrary(section, { limit, offset })
    return {
      items: await attachLocalCovers(res.items),
      next: res.next,
      total: res.total,
    }
  })

  ipcMain.handle("apple:radio", async () => attachLocalCovers(await getAppleClient().getRadio()))

  ipcMain.handle("apple:lyrics", (_e, appleId) => {
    if (!isValidAppleId(appleId)) return null
    return getAppleClient().getLyrics(appleId)
  })

  ipcMain.handle("apple:editable-playlists", async () =>
    attachLocalCovers(await getAppleClient().getEditablePlaylists())
  )

  ipcMain.handle("apple:playlist-has", (_e, { playlistId, songIds } = {}) =>
    getAppleClient().findInPlaylist(playlistId, songIds)
  )

  ipcMain.handle("apple:playlist-add", (_e, { playlistId, songIds } = {}) =>
    getAppleClient().addToPlaylist(playlistId, songIds)
  )

  ipcMain.handle("apple:playlist-create", async (_e, { name, songIds } = {}) => {
    const res = await getAppleClient().createPlaylist(name, songIds)
    return { ...res, playlist: res.playlist ? await attachLocalCovers(res.playlist) : null }
  })

  ipcMain.handle("apple:library-add", (_e, { catalogId } = {}) =>
    getAppleClient().addToLibrary(catalogId)
  )

  ipcMain.handle("apple:song-links", async (_e, { catalogId } = {}) => {
    const links = await getAppleClient().getSongLinks(catalogId)
    return {
      album: links.album ? await attachLocalCovers(links.album) : null,
      artist: links.artist ? await attachLocalCovers(links.artist) : null,
    }
  })

  ipcMain.handle("apple:set-favorite", (_e, { appleId, favorite = true } = {}) =>
    getAppleClient().setFavorite(appleId, favorite)
  )
}
