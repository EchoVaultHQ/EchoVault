import fs from "node:fs"
import path from "node:path"
import { app, BrowserWindow, ipcMain, safeStorage, session } from "electron"
import log from "../../logger.js"
import { createAppleClient, isValidAppleId } from "./appleClient.js"
import { signInWithWindow } from "./appleSignIn.js"
import { createApplePlayback } from "./applePlayback.js"
import { whenDrmReady } from "./drm.js"

let activeClient = null
let activePlayback = null
let activeWindow = null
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

function emitAuthState(payload) {
  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.webContents.send("apple:auth-state", payload)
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

export function getApplePlayback() {
  activePlayback ??= createApplePlayback({ client: getAppleClient() })
  return activePlayback
}

// An invoke rejection drops err.code, so failures travel as values.
async function reply(work) {
  try {
    return { ok: true, ...(await work()) }
  } catch (err) {
    log.warn("apple :: playback failed:", err.message)
    return { ok: false, code: err.code || null, message: err.message }
  }
}

async function linkAccount(mut) {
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

export function registerAppleHandlers(mainWindow) {
  activeWindow = mainWindow

  ipcMain.handle("apple:get-status", async () => {
    const clientState = getAppleClient().getState()
    return {
      supported: true,
      signedIn: clientState.hasMediaUserToken,
      storefront: clientState.storefront || null,
      // Still installing after a moment counts as fine: apple:resolve waits for it.
      drmReady: await Promise.race([whenDrmReady(), new Promise((r) => setTimeout(r, 3000, true))]),
      secureStorageAvailable: safeStorage.isEncryptionAvailable(),
    }
  })

  let signingIn = null
  ipcMain.handle("apple:sign-in", () => {
    // A second click while the window is up gets the same answer.
    signingIn ??= (async () => {
      try {
        const mut = await signInWithWindow({ BrowserWindow, session, parent: activeWindow })
        if (!mut) return { step: "cancelled" }
        const { storefront } = await linkAccount(mut)
        return { step: "done", storefront }
      } catch (err) {
        log.warn("apple :: sign-in failed:", err.message)
        getAppleClient().clearSession()
        return { step: "failed", message: err.message }
      }
    })().finally(() => {
      signingIn = null
    })
    return signingIn
  })

  ipcMain.handle("apple:sign-out", () => {
    getAppleClient().clearSession()
    writeStoredAuth({ forgotten: true })
    emitAuthState({ signedIn: false, storefront: null })
    return { ok: true }
  })

  ipcMain.handle("apple:resolve", (_e, trackId) =>
    reply(async () => {
      if (!(await whenDrmReady())) {
        throw Object.assign(new Error("Widevine is not installed yet"), { code: "DRM_UNAVAILABLE" })
      }
      return getApplePlayback().resolve(trackId)
    })
  )

  ipcMain.handle("apple:license", (_e, { trackId, challenge } = {}) =>
    reply(async () => ({ license: await getApplePlayback().license(trackId, challenge) }))
  )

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
