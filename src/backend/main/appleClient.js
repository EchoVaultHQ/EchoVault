import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import log from "../../logger.js"
import { parseTtml } from "../utils/ttmlParser.js"
import { isSameAlbum, normalizeName, pickVariant } from "../utils/motionArt.js"

const API_BASE = "https://amp-api.music.apple.com"
const BROWSE_URL = "https://music.apple.com/us/browse"
const WEB_PLAYBACK_URL = "https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/webPlayback"
export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

const ALLOWED_API_HOSTS = new Set(["amp-api.music.apple.com", "play.itunes.apple.com"])
const ALLOWED_BROWSE_HOSTS = new Set(["music.apple.com"])
const MOTION_HOST = "mvod.itunes.apple.com"
const ALLOWED_ART_HOST_SUFFIXES = [".mzstatic.com"]
const FRESH_SLACK_SEC = 60 * 60
const MAX_REDIRECTS = 5
const DEFAULT_TIMEOUT_MS = 15000

const CATALOG_ID_RE = /^\d{1,32}$/
const LIBRARY_ID_RE = /^i\.[A-Za-z0-9]{1,62}$/
const STOREFRONT_RE = /^[a-z]{2}$/

export function isAsciiGraphic(value) {
  if (typeof value !== "string" || !value.length) return false
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    if (c <= 0x20 || c >= 0x7f) return false
  }
  return true
}

export function isValidCatalogId(id) {
  return typeof id === "string" && CATALOG_ID_RE.test(id)
}

export function isLibrarySongId(id) {
  return typeof id === "string" && LIBRARY_ID_RE.test(id)
}

export function isValidAppleId(id) {
  return isValidCatalogId(id) || isLibrarySongId(id)
}

export function isLibraryPlaylistId(id) {
  return typeof id === "string" && /^p\.[A-Za-z0-9]{3,40}$/.test(id)
}

export function isValidStorefront(sf) {
  return typeof sf === "string" && STOREFRONT_RE.test(sf.toLowerCase())
}

function hostAllowed(rawUrl, allowlist, suffixes = []) {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== "https:") return false
    const host = parsed.hostname.toLowerCase()
    if (allowlist.has(host)) return true
    return suffixes.some((s) => host.endsWith(s))
  } catch {
    return false
  }
}

export function decodeJwtClaims(token) {
  try {
    const parts = String(token || "").split(".")
    if (parts.length !== 3) return null
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/")
    const json = Buffer.from(payload, "base64").toString("utf-8")
    return JSON.parse(json)
  } catch {
    return null
  }
}

export function jwtExp(token) {
  const claims = decodeJwtClaims(token)
  return typeof claims?.exp === "number" ? claims.exp : null
}

export function isTokenFresh(exp, nowSec = Math.floor(Date.now() / 1000)) {
  return typeof exp === "number" && exp > nowSec + FRESH_SLACK_SEC
}

/**
 * Pick the MusicKit web developer JWT (`iss === "AMPWebPlay"`) from a
 * music.apple.com JS bundle, falling back to the first JWT with an `exp`.
 */
export function selectDeveloperToken(js) {
  if (typeof js !== "string" || !js) return null
  const re = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g
  let fallback = null
  let m
  while ((m = re.exec(js)) !== null) {
    const token = m[0]
    const claims = decodeJwtClaims(token)
    if (typeof claims?.exp !== "number") continue
    if (!fallback) fallback = token
    if (claims.iss === "AMPWebPlay") return token
  }
  return fallback
}

/**
 * Extract the main web player JS bundle path from music.apple.com HTML.
 * Prefers `/assets/index~*.js`, falling back to `/assets/index-*.js`.
 */
export function findBundlePath(html) {
  if (typeof html !== "string" || !html) return null
  const re = /\/assets\/index([~-])[A-Za-z0-9_-]+\.js/gi
  let fallback = null
  let m
  while ((m = re.exec(html)) !== null) {
    if (m[1] === "~") return m[0]
    if (!fallback) fallback = m[0]
  }
  return fallback
}

export function formatArtworkUrl(templateUrl, size = 600) {
  if (typeof templateUrl !== "string" || !templateUrl) return null
  return templateUrl
    .replace(/\{w\}/g, String(size))
    .replace(/\{h\}/g, String(size))
    .replace(/\{f\}/g, "jpg")
    .replace(/\{c\}/g, "bb")
}

function normalizeTrack(resource, fallbackCover = null) {
  const attrs = resource?.attributes || {}
  const id = String(resource?.id || attrs?.playParams?.id || "")
  const catalogId = attrs?.playParams?.catalogId ? String(attrs.playParams.catalogId) : null
  const playbackId =
    isLibrarySongId(id) && isValidCatalogId(catalogId) ? catalogId : id
  const artworkUrl = formatArtworkUrl(attrs?.artwork?.url, 600) || fallbackCover
  return {
    source: "apple",
    apple_id: id,
    catalog_id: catalogId,
    file_path: `apple://${playbackId}`,
    title: attrs.name || "",
    artist: attrs.artistName || "",
    album: attrs.albumName || "",
    duration: typeof attrs.durationInMillis === "number" ? attrs.durationInMillis / 1000 : 0,
    trackNumber: attrs.trackNumber ?? null,
    discNumber: attrs.discNumber ?? null,
    coverUrl: artworkUrl,
    cover: null,
    audioTraits: Array.isArray(attrs.audioTraits) ? attrs.audioTraits : [],
    enhancedHls: attrs?.extendedAssetUrls?.enhancedHls || null,
    isLibraryUpload: isLibrarySongId(id) && !isValidCatalogId(catalogId),
    contentRating: attrs.contentRating || null,
    releaseDate: attrs.releaseDate || null,
    genres: (attrs.genreNames || []).filter((g) => g !== "Music"),
    // Only library resources fetched with extend=inFavorites carry this; for the
    // rest it stays undefined until markLiked() asks the ratings endpoint.
    isLiked: typeof attrs.inFavorites === "boolean" ? attrs.inFavorites : undefined,
  }
}

function normalizeCard(resource) {
  const attrs = resource?.attributes || {}
  const type = resource?.type || ""
  return {
    id: String(resource?.id || ""),
    type,
    name: attrs.name || "",
    subtitle: attrs.artistName || attrs.curatorName || attrs.description?.short || "",
    // Library artists carry no artwork of their own; with include=catalog the
    // catalog artist's image rides along on the relationship.
    coverUrl: formatArtworkUrl(
      (attrs?.artwork || resource?.relationships?.catalog?.data?.[0]?.attributes?.artwork)?.url,
      400
    ),
    cover: null,
  }
}

export async function fetchWithRedirects(fetchImpl, startUrl, options, allowlist, suffixes = []) {
  let url = startUrl
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!hostAllowed(url, allowlist, suffixes)) {
      // The host only: these URLs can be signed, and this message is logged.
      throw new Error(`apple :: refused request URL: ${URL.canParse(url) ? new URL(url).host : "unparseable"}`)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || DEFAULT_TIMEOUT_MS)
    try {
      const res = await fetchImpl(url, {
        method: options.method || "GET",
        headers: options.headers,
        body: options.body,
        redirect: "manual",
        signal: controller.signal,
      })
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers?.get?.("location")
        if (!location) throw new Error(`apple :: redirect without location (${res.status})`)
        url = new URL(location, url).toString()
        continue
      }
      return res
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error("apple :: too many redirects")
}

/**
 * Create an Apple Music API client. All filesystem/fetch dependencies are injectable
 * for unit tests. Tokens are never logged.
 */
export function createAppleClient({
  fetchImpl = fetch,
  cacheDir = null,
  coversDir = null,
  devToken = "",
  mediaUserToken = "",
  storefront = "",
} = {}) {
  let state = {
    devToken,
    devTokenExp: jwtExp(devToken),
    mediaUserToken,
    storefront: storefront ? storefront.toLowerCase() : "",
  }

  function devTokenCachePath() {
    return cacheDir ? path.join(cacheDir, "devtoken.json") : null
  }

  function readCachedDevToken() {
    const file = devTokenCachePath()
    if (!file) return null
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf-8"))
      if (raw?.token && isTokenFresh(raw.exp) && isAsciiGraphic(raw.token)) {
        return raw
      }
    } catch {
      // ignore missing/corrupt cache
    }
    return null
  }

  function writeCachedDevToken(token, exp) {
    const file = devTokenCachePath()
    if (!file) return
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ token, exp }), { mode: 0o600 })
      fs.renameSync(tmp, file)
    } catch (err) {
      log.warn("apple :: devtoken cache write failed:", err.message)
    }
  }

  function setCredentials(next = {}) {
    if (typeof next.devToken === "string") {
      state.devToken = next.devToken
      state.devTokenExp = jwtExp(next.devToken)
    }
    if (typeof next.mediaUserToken === "string") {
      state.mediaUserToken = next.mediaUserToken
    }
    if (typeof next.storefront === "string") {
      state.storefront = next.storefront.trim().toLowerCase()
    }
  }

  function clearSession() {
    state.mediaUserToken = ""
    state.storefront = ""
  }

  async function fetchDeveloperToken({ force = false } = {}) {
    if (!force && state.devToken && isTokenFresh(state.devTokenExp)) {
      return state.devToken
    }
    if (!force) {
      const cached = readCachedDevToken()
      if (cached) {
        state.devToken = cached.token
        state.devTokenExp = cached.exp
        return cached.token
      }
    }

    const htmlRes = await fetchWithRedirects(
      fetchImpl,
      BROWSE_URL,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,*/*",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      ALLOWED_BROWSE_HOSTS
    )
    if (!htmlRes.ok) throw new Error(`apple :: browse HTTP ${htmlRes.status}`)
    const html = await htmlRes.text()
    const bundlePath = findBundlePath(html)
    if (!bundlePath) throw new Error("apple :: web player script not found")

    const jsRes = await fetchWithRedirects(
      fetchImpl,
      `https://music.apple.com${bundlePath}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/javascript,*/*",
        },
      },
      ALLOWED_BROWSE_HOSTS
    )
    if (!jsRes.ok) throw new Error(`apple :: bundle HTTP ${jsRes.status}`)
    const js = await jsRes.text()
    const token = selectDeveloperToken(js)
    if (!token || !isAsciiGraphic(token)) {
      throw new Error(`apple :: developer token not found in ${bundlePath}`)
    }
    const exp = jwtExp(token)
    state.devToken = token
    state.devTokenExp = exp
    if (exp) writeCachedDevToken(token, exp)
    return token
  }

  async function apiRequest(apiPath, { method = "GET", body = null, requireUser = false, anonymous = false } = {}) {
    const dev = await fetchDeveloperToken()
    if (!isAsciiGraphic(dev)) throw new Error("apple :: invalid developer token")
    if (requireUser && !state.mediaUserToken) {
      const err = new Error("Not signed in to Apple Music")
      err.code = "UNAUTHORIZED"
      throw err
    }
    if (state.mediaUserToken && !isAsciiGraphic(state.mediaUserToken)) {
      const err = new Error("Invalid Media-User-Token")
      err.code = "UNAUTHORIZED"
      throw err
    }

    const url = apiPath.startsWith("https://") ? apiPath : `${API_BASE}${apiPath}`
    const headers = {
      Authorization: `Bearer ${dev}`,
      Origin: "https://music.apple.com",
      Referer: "https://music.apple.com/",
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    }
    if (state.mediaUserToken && !anonymous) {
      headers["Media-User-Token"] = state.mediaUserToken
    }
    if (body !== null) {
      headers["Content-Type"] = "application/json"
    }

    const res = await fetchWithRedirects(
      fetchImpl,
      url,
      {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      },
      ALLOWED_API_HOSTS
    )
    if (res.status === 401 || res.status === 403) {
      const err = new Error(`Apple Music API unauthorized (HTTP ${res.status})`)
      err.code = "UNAUTHORIZED"
      err.status = res.status
      throw err
    }
    if (res.status === 404) {
      const err = new Error("Not found on Apple Music")
      err.code = "NOT_FOUND"
      err.status = 404
      throw err
    }
    if (!res.ok) {
      const err = new Error(`Apple Music API HTTP ${res.status}`)
      err.status = res.status
      throw err
    }
    if (res.status === 204) return null
    // Writes (e.g. favorites) can answer 2xx with an empty body.
    if (method !== "GET") {
      const text = await res.text()
      return text.trim() ? JSON.parse(text) : null
    }
    return res.json()
  }

  async function ensureStorefront() {
    if (isValidStorefront(state.storefront)) return state.storefront
    if (!state.mediaUserToken) return "us"
    const code = await getAccountStorefront()
    return code || "us"
  }

  async function getAccountStorefront() {
    const json = await apiRequest("/v1/me/storefront", { requireUser: true })
    const code = json?.data?.[0]?.id?.toLowerCase?.()
    if (!isValidStorefront(code)) {
      throw new Error("apple :: storefront response missing valid 2-letter code")
    }
    state.storefront = code
    return code
  }

  async function getSong(id) {
    if (!isValidCatalogId(id)) throw new Error("apple :: invalid catalog song id")
    const sf = await ensureStorefront()
    const json = await apiRequest(`/v1/catalog/${sf}/songs/${id}?extend=extendedAssetUrls`)
    const item = json?.data?.[0]
    if (!item) {
      const err = new Error(`Song ${id} unavailable in storefront ${sf}`)
      err.code = "NOT_FOUND"
      throw err
    }
    return normalizeTrack(item)
  }

  async function getWebPlaybackUrl(libraryId) {
    if (!isLibrarySongId(libraryId)) throw new Error("apple :: invalid library song id")
    if (!state.mediaUserToken) {
      const err = new Error("Not signed in to Apple Music")
      err.code = "UNAUTHORIZED"
      throw err
    }
    const dev = await fetchDeveloperToken()
    const res = await fetchWithRedirects(
      fetchImpl,
      WEB_PLAYBACK_URL,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${dev}`,
          "X-Apple-Music-User-Token": state.mediaUserToken,
          Origin: "https://music.apple.com",
          Referer: "https://music.apple.com/",
          "User-Agent": USER_AGENT,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ universalLibraryId: libraryId, isLibrary: true }),
      },
      ALLOWED_API_HOSTS
    )
    if (!res.ok) throw new Error(`apple :: webPlayback HTTP ${res.status}`)
    const json = await res.json()
    const assetUrl = json?.songList?.[0]?.assets?.[0]?.URL
    if (typeof assetUrl !== "string" || !assetUrl.startsWith("https://")) {
      throw new Error(json?.customerMessage || json?.failureType || "Apple returned no playable file")
    }
    return assetUrl
  }

  async function search(query, { limit = 20 } = {}) {
    const term = String(query || "").trim()
    if (!term) return { songs: [], albums: [], artists: [], playlists: [] }
    const sf = await ensureStorefront()
    const params = new URLSearchParams({
      term,
      limit: String(limit),
      types: "songs,albums,artists,playlists",
    })
    const json = await apiRequest(`/v1/catalog/${sf}/search?${params}`)
    const results = json?.results || {}
    return {
      songs: await decorate((results.songs?.data || []).map((item) => normalizeTrack(item))),
      albums: (results.albums?.data || []).map(normalizeCard),
      artists: (results.artists?.data || []).map(normalizeCard),
      playlists: (results.playlists?.data || []).map(normalizeCard),
    }
  }

  async function getSuggestions(query) {
    const term = String(query || "").trim()
    if (!term) return []
    const sf = await ensureStorefront()
    // Only plain terms are used. "topResults" needs a companion `types` param
    // and Apple answers HTTP 400 without it.
    const params = new URLSearchParams({ term, kinds: "terms", limit: "8" })
    let json
    try {
      json = await apiRequest(`/v1/catalog/${sf}/search/suggestions?${params}`)
    } catch (err) {
      // Suggestions are a nicety: never surface a failure for them.
      log.warn(`apple :: suggestions failed: ${err.message}`)
      return []
    }
    const list = json?.results?.suggestions || []
    return list
      .filter((s) => s?.kind === "terms" && (s.searchTerm || s.displayTerm))
      .map((s) => s.searchTerm || s.displayTerm)
  }

  async function getHome() {
    const sf = await ensureStorefront()
    const shelves = []
    if (state.mediaUserToken) {
      try {
        const recent = await apiRequest("/v1/me/recent/played?limit=15", { requireUser: true })
        if (recent?.data?.length) {
          shelves.push({ id: "recent-played", title: "Recently Played", items: recent.data.map(normalizeCard) })
        }
      } catch (err) {
        log.warn("apple :: recent played fetch failed:", err.message)
      }
      try {
        const recs = await apiRequest("/v1/me/recommendations?limit=10", { requireUser: true })
        // A group recommendation holds its rows one level down.
        const groups = (recs?.data || []).flatMap((r) => r.relationships?.recommendations?.data || [r])
        let added = 0
        for (const group of groups) {
          const items = (group.relationships?.contents?.data || []).map(normalizeCard).filter((c) => c.name)
          const title = group.attributes?.title?.stringForDisplay
          if (!title || !items.length) continue
          shelves.push({ id: `rec-${group.id}`, title, items })
          // Every card's cover is cached before Home shows, so keep the page short.
          if (++added === 6) break
        }
      } catch (err) {
        log.warn("apple :: recommendations fetch failed:", err.message)
      }
      try {
        const added = await apiRequest("/v1/me/library/recently-added?limit=15", { requireUser: true })
        if (added?.data?.length) {
          shelves.push({ id: "recently-added", title: "Recently Added", items: added.data.map(normalizeCard) })
        }
      } catch (err) {
        log.warn("apple :: recently added fetch failed:", err.message)
      }
    }
    try {
      const charts = await apiRequest(`/v1/catalog/${sf}/charts?types=songs,albums,playlists&limit=20`)
      for (const chart of charts?.results?.albums || []) {
        shelves.push({ id: `chart-albums-${chart.chart}`, title: chart.name || "Top Albums", items: (chart.data || []).map(normalizeCard) })
      }
      for (const chart of charts?.results?.playlists || []) {
        shelves.push({ id: `chart-playlists-${chart.chart}`, title: chart.name || "Top Playlists", items: (chart.data || []).map(normalizeCard) })
      }
    } catch (err) {
      log.warn("apple :: charts fetch failed:", err.message)
    }
    return { shelves }
  }

  // `include=tracks` only carries the first 100; the rest sits behind `next`.
  async function allTracks(item, requireUser) {
    const rel = item?.relationships?.tracks
    const out = [...(rel?.data || [])]
    let next = rel?.next
    // ponytail: page cap (10k tracks) so a looping `next` can't spin forever
    for (let page = 0; next && page < 100; page++) {
      const json = await apiRequest(next, { requireUser })
      out.push(...(json?.data || []))
      next = json?.next
    }
    return out
  }

  async function getAlbum(id) {
    const sf = await ensureStorefront()
    const isLib = String(id).startsWith("l.")
    const endpoint = isLib
      ? `/v1/me/library/albums/${encodeURIComponent(id)}?include=tracks,artists`
      : `/v1/catalog/${sf}/albums/${encodeURIComponent(id)}?include=tracks,artists`
    const json = await apiRequest(endpoint, { requireUser: isLib })
    const item = json?.data?.[0]
    if (!item) throw new Error("Album not found")
    const card = normalizeCard(item)
    const tracks = await decorate((await allTracks(item, isLib)).map((t) => normalizeTrack(t, card.coverUrl)))
    return { ...card, tracks }
  }

  // Animated album artwork: { video } or null. Answers are remembered for the
  // session; failures throw and are tried again next time.
  const motionCache = new Map()

  async function motionAlbumId(sf, { catalogId, album, artist }) {
    if (catalogId) {
      const json = await apiRequest(`/v1/catalog/${sf}/songs/${catalogId}?include=albums`, { anonymous: true })
      return json?.data?.[0]?.relationships?.albums?.data?.[0]?.id || null
    }
    const params = new URLSearchParams({ term: `${artist} ${album}`, types: "albums", limit: "10" })
    const json = await apiRequest(`/v1/catalog/${sf}/search?${params}`, { anonymous: true })
    const hits = json?.results?.albums?.data || []
    return hits.find((hit) => isSameAlbum({ album, artist }, hit.attributes))?.id || null
  }

  async function getMotionArtwork(query = {}) {
    const catalogId = isValidCatalogId(query.catalogId) ? String(query.catalogId) : null
    const album = String(query.album || "").trim()
    const artist = String(query.artist || "").trim()
    if (!catalogId && !(normalizeName(album) && normalizeName(artist))) return null

    const key = catalogId || `${artist}\n${album}`
    if (motionCache.has(key)) return motionCache.get(key)

    const sf = await ensureStorefront()
    const albumId = await motionAlbumId(sf, { catalogId, album, artist })
    let result = null
    if (albumId) {
      const json = await apiRequest(`/v1/catalog/${sf}/albums/${encodeURIComponent(albumId)}?extend=editorialVideo`, {
        anonymous: true,
      })
      const art = json?.data?.[0]?.attributes?.editorialVideo
      const master = art?.motionDetailSquare?.video || art?.motionSquareVideo1x1?.video
      if (master && hostAllowed(master, new Set([MOTION_HOST]))) {
        const res = await fetchWithRedirects(fetchImpl, master, { headers: { "User-Agent": USER_AGENT } }, new Set([MOTION_HOST]))
        if (!res.ok) throw new Error(`apple :: motion playlist HTTP ${res.status}`)
        const video = pickVariant(await res.text(), master)
        if (video && hostAllowed(video, new Set([MOTION_HOST]))) result = { video }
      }
    }
    motionCache.set(key, result)
    return result
  }

  // First 100 songs only, plus `next` for getPlaylistPage: long playlists
  // fill in behind the page instead of holding it back.
  async function getPlaylist(id) {
    const sf = await ensureStorefront()
    const isLib = String(id).startsWith("p.")
    const endpoint = isLib
      ? `/v1/me/library/playlists/${encodeURIComponent(id)}?include=tracks`
      : `/v1/catalog/${sf}/playlists/${encodeURIComponent(id)}?include=tracks`
    const json = await apiRequest(endpoint, { requireUser: isLib })
    const item = json?.data?.[0]
    if (!item) throw new Error("Playlist not found")
    const card = normalizeCard(item)
    const rel = item?.relationships?.tracks
    const tracks = await decorate((rel?.data || []).map((t) => normalizeTrack(t, card.coverUrl)))
    return { ...card, tracks, next: rel?.next || null }
  }

  async function getPlaylistPage(next, coverUrl) {
    // `next` comes back through the renderer, and requests carry the user's tokens.
    const path = String(next || "")
    if (!/^\/v1\/(me\/library|catalog\/[a-z]{2})\/playlists\//.test(path)) {
      throw new Error("apple :: invalid page path")
    }
    const json = await apiRequest(path, { requireUser: path.startsWith("/v1/me/") })
    const tracks = await decorate((json?.data || []).map((t) => normalizeTrack(t, coverUrl)))
    return { tracks, next: json?.next || null }
  }

  async function getArtist(id) {
    const sf = await ensureStorefront()
    const isLib = String(id).startsWith("r.")
    if (isLib) {
      const json = await apiRequest(
        `/v1/me/library/artists/${encodeURIComponent(id)}?include=albums,catalog`,
        { requireUser: true }
      )
      const item = json?.data?.[0]
      if (!item) throw new Error("Artist not found")
      const catalogArtist = item?.relationships?.catalog?.data?.[0]
      if (catalogArtist?.id) {
        try {
          return await getArtist(catalogArtist.id)
        } catch {
          // Fall back to library artist metadata below.
        }
      }
      const card = normalizeCard(item)
      return {
        ...card,
        topSongs: [],
        albums: (item?.relationships?.albums?.data || []).map(normalizeCard),
      }
    }
    const json = await apiRequest(
      `/v1/catalog/${sf}/artists/${encodeURIComponent(id)}?include=albums&views=top-songs`
    )
    const item = json?.data?.[0]
    if (!item) throw new Error("Artist not found")
    const card = normalizeCard(item)
    return {
      ...card,
      topSongs: await decorate((item?.views?.["top-songs"]?.data || []).map((t) => normalizeTrack(t, card.coverUrl))),
      albums: (item?.relationships?.albums?.data || []).map(normalizeCard),
    }
  }

  async function getLibrary(section = "songs", { limit = 50, offset = 0 } = {}) {
    const map = {
      songs: "/v1/me/library/songs",
      albums: "/v1/me/library/albums",
      artists: "/v1/me/library/artists",
      playlists: "/v1/me/library/playlists",
    }
    const base = map[section] || map.songs
    const extra = section === "songs" ? "&extend=inFavorites" : section === "artists" ? "&include=catalog" : ""
    const json = await apiRequest(`${base}?limit=${limit}&offset=${offset}${extra}`, { requireUser: true })
    const items = json?.data || []
    if (section === "artists") {
      const withArt = items.filter((x) => normalizeCard(x).coverUrl).length
      log.info(`apple :: library artists with artwork ${withArt}/${items.length}`)
    }
    return {
      items: section === "songs" ? await decorate(items.map((t) => normalizeTrack(t))) : items.map(normalizeCard),
      next: json?.next || null,
      total: Number.isFinite(json?.meta?.total) ? json.meta.total : null,
    }
  }

  async function getRadio() {
    const sf = await ensureStorefront()
    const json = await apiRequest(`/v1/catalog/${sf}/stations?filter[featured]=true&limit=20`)
    return (json?.data || []).map(normalizeCard)
  }

  async function getLyrics(appleId) {
    log.info(
      `apple :: lyrics request id=${appleId} validCatalogId=${isValidCatalogId(appleId)} hasUserToken=${Boolean(state.mediaUserToken)} storefront=${state.storefront || "(unset)"}`
    )
    if (!isValidCatalogId(appleId)) {
      log.info(`apple :: lyrics skipped: "${appleId}" is not a numeric catalog id`)
      return null
    }
    const sf = await ensureStorefront()
    const started = Date.now()
    try {
      const json = await apiRequest(`/v1/catalog/${sf}/songs/${appleId}/lyrics`)
      const attrs = json?.data?.[0]?.attributes
      const ttml = attrs?.ttml
      log.info(
        `apple :: lyrics response sf=${sf} id=${appleId} in ${Date.now() - started}ms dataCount=${json?.data?.length ?? 0} attrKeys=[${Object.keys(attrs || {}).join(",")}] ttmlLength=${ttml ? ttml.length : 0}`
      )
      if (!ttml) return null
      const parsed = parseTtml(ttml)
      log.info(
        `apple :: lyrics parsed lines=${parsed?.timestamps?.length ?? (parsed ? parsed.text.split("\n").length : 0)} synchronized=${parsed?.synchronized ?? false}`
      )
      return parsed
    } catch (err) {
      log.warn(
        `apple :: lyrics fetch failed sf=${sf} id=${appleId} code=${err.code || "-"} status=${err.status || "-"} msg=${err.message}`
      )
      return null
    }
  }

  // Library songs come back without audioTraits (so no Lossless / Hi-Res
  // format) and sometimes without artwork. Their catalog twin has both, so
  // fetch those in batches and fill the gaps. Best effort: a failure leaves
  // the row as it was.
  async function enrichFromCatalog(tracks) {
    const catalogOf = (t) => (isValidCatalogId(t.catalog_id) ? t.catalog_id : null)
    const need = tracks.filter((t) => catalogOf(t) && (!t.audioTraits.length || !t.coverUrl))
    const ids = [...new Set(need.map(catalogOf))]
    if (!ids.length) return tracks
    const sf = await ensureStorefront()
    const byId = new Map()
    for (let i = 0; i < ids.length; i += 100) {
      try {
        const json = await apiRequest(`/v1/catalog/${sf}/songs?ids=${ids.slice(i, i + 100).join(",")}`)
        for (const r of json?.data || []) byId.set(String(r.id), r.attributes || {})
      } catch (err) {
        log.warn(`apple :: catalog enrich failed: ${err.message}`)
      }
    }
    for (const t of need) {
      const attrs = byId.get(catalogOf(t))
      if (!attrs) continue
      if (!t.audioTraits.length && Array.isArray(attrs.audioTraits)) t.audioTraits = attrs.audioTraits
      if (!t.coverUrl) t.coverUrl = formatArtworkUrl(attrs.artwork?.url, 600)
    }
    return tracks
  }

  async function decorate(tracks) {
    await Promise.all([enrichFromCatalog(tracks), markLiked(tracks)])
    return tracks
  }

  // Fill in `isLiked` for tracks the API didn't flag. Catalog songs have no
  // favorite attribute, but a favorite shows up as a rating of 1 ("love"), so
  // one batched ratings call per 100 ids covers a whole list. Failures only
  // mean hearts stay empty; they never block the page.
  async function markLiked(tracks) {
    const unknown = tracks.filter((t) => t.isLiked === undefined)
    // Library songs carry catalog_id; catalog songs only have it as their own id.
    const catalogOf = (t) => (isValidCatalogId(t.catalog_id) ? t.catalog_id : isValidCatalogId(t.apple_id) ? t.apple_id : null)
    const ids = [...new Set(unknown.map(catalogOf).filter(Boolean))]
    const loved = new Set()
    if (state.mediaUserToken) {
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100)
        try {
          const json = await apiRequest(`/v1/me/ratings/songs?ids=${chunk.join(",")}`, { requireUser: true })
          for (const r of json?.data || []) if (r?.attributes?.value === 1) loved.add(String(r.id))
        } catch (err) {
          log.warn(`apple :: ratings lookup failed: ${err.message}`)
        }
      }
    }
    for (const t of tracks) {
      t.isLiked = t.isLiked === true || (t.isLiked === undefined && loved.has(catalogOf(t)))
    }
    return tracks
  }

  // Song reference as the playlist/library endpoints want it.
  function songRef(id) {
    if (isValidCatalogId(id)) return { id, type: "songs" }
    if (isLibrarySongId(id)) return { id, type: "library-songs" }
    throw new Error("apple :: invalid song id")
  }

  // Playlists the user can add to (Apple-made and followed ones are read-only).
  async function getEditablePlaylists() {
    const out = []
    let next = "/v1/me/library/playlists?limit=100"
    for (let page = 0; next && page < 5; page++) {
      const json = await apiRequest(next, { requireUser: true })
      for (const item of json?.data || []) {
        if (item?.attributes?.canEdit === false) continue
        out.push(normalizeCard(item))
      }
      next = json?.next || null
    }
    return out
  }

  // Which of `songIds` (library or catalog ids) are already in the playlist.
  // A library song matches by its own id or by the catalog id it maps to.
  async function findInPlaylist(playlistId, songIds) {
    if (!isLibraryPlaylistId(playlistId)) throw new Error("apple :: invalid playlist id")
    const wanted = new Set((songIds || []).map(String))
    const found = new Set()
    let next = `/v1/me/library/playlists/${encodeURIComponent(playlistId)}/tracks?limit=100`
    for (let page = 0; next && page < 20; page++) {
      const json = await apiRequest(next, { requireUser: true })
      for (const item of json?.data || []) {
        const ids = [item?.id, item?.attributes?.playParams?.id, item?.attributes?.playParams?.catalogId]
        for (const id of ids) if (id && wanted.has(String(id))) found.add(String(id))
      }
      next = json?.next || null
    }
    return [...found]
  }

  async function addToPlaylist(playlistId, songIds) {
    if (!isLibraryPlaylistId(playlistId)) throw new Error("apple :: invalid playlist id")
    const data = (songIds || []).map(songRef)
    if (!data.length) throw new Error("apple :: nothing to add")
    await apiRequest(`/v1/me/library/playlists/${encodeURIComponent(playlistId)}/tracks`, {
      method: "POST",
      body: { data },
      requireUser: true,
    })
    return { ok: true }
  }

  async function createPlaylist(name, songIds = []) {
    const clean = String(name || "").trim().slice(0, 120)
    if (!clean) throw new Error("apple :: playlist name required")
    const body = { attributes: { name: clean } }
    const data = (songIds || []).map(songRef)
    if (data.length) body.relationships = { tracks: { data } }
    const json = await apiRequest("/v1/me/library/playlists", {
      method: "POST",
      body,
      requireUser: true,
    })
    const created = json?.data?.[0]
    return { ok: true, playlist: created ? normalizeCard(created) : null }
  }

  async function addToLibrary(catalogId) {
    if (!isValidCatalogId(catalogId)) throw new Error("apple :: invalid catalog song id")
    await apiRequest(`/v1/me/library?ids[songs]=${encodeURIComponent(catalogId)}`, {
      method: "POST",
      requireUser: true,
    })
    return { ok: true }
  }

  // Album and artist cards for a song, so "Go to album / artist" can open them.
  async function getSongLinks(catalogId) {
    if (!isValidCatalogId(catalogId)) return { album: null, artist: null }
    const sf = await ensureStorefront()
    const json = await apiRequest(`/v1/catalog/${sf}/songs/${catalogId}?include=albums,artists`)
    const rel = json?.data?.[0]?.relationships || {}
    const album = rel.albums?.data?.[0]
    const artist = rel.artists?.data?.[0]
    return {
      album: album ? normalizeCard(album) : null,
      artist: artist ? normalizeCard(artist) : null,
    }
  }

  async function setFavorite(catalogId, favorite = true) {
    if (!isValidCatalogId(catalogId)) throw new Error("apple :: invalid catalog song id")
    if (!favorite) {
      // No documented "remove favorite" call; deleting the love rating is the
      // closest one. Log it so it is clear in the field whether it syncs.
      await apiRequest(`/v1/me/ratings/songs/${encodeURIComponent(catalogId)}`, {
        method: "DELETE",
        requireUser: true,
      })
      log.info(`apple :: removed love rating for ${catalogId}`)
      return { ok: true }
    }
    await apiRequest(`/v1/me/favorites?ids[songs]=${encodeURIComponent(catalogId)}`, {
      method: "POST",
      requireUser: true,
    })
    return { ok: true }
  }

  async function cacheCoverArt(coverUrl) {
    if (!coversDir || !coverUrl) return null
    if (!hostAllowed(coverUrl, new Set(), ALLOWED_ART_HOST_SUFFIXES)) return null
    const hash = crypto.createHash("sha256").update(coverUrl).digest("hex").slice(0, 32)
    const dest = path.join(coversDir, `${hash}.jpg`)
    if (fs.existsSync(dest)) return dest
    try {
      fs.mkdirSync(coversDir, { recursive: true })
      const res = await fetchWithRedirects(
        fetchImpl,
        coverUrl,
        { headers: { "User-Agent": USER_AGENT } },
        new Set(),
        ALLOWED_ART_HOST_SUFFIXES
      )
      if (!res.ok) return null
      const buf = Buffer.from(await res.arrayBuffer())
      const tmp = `${dest}.tmp`
      fs.writeFileSync(tmp, buf)
      fs.renameSync(tmp, dest)
      return dest
    } catch (err) {
      log.warn("apple :: cover cache failed:", err.message)
      return null
    }
  }

  return {
    getState: () => ({
      hasDevToken: Boolean(state.devToken),
      hasMediaUserToken: Boolean(state.mediaUserToken),
      storefront: state.storefront,
    }),
    setCredentials,
    clearSession,
    fetchDeveloperToken,
    getCredentials: async () => ({
      devToken: await fetchDeveloperToken(),
      mediaUserToken: state.mediaUserToken,
    }),
    getAccountStorefront,
    getSong,
    getWebPlaybackUrl,
    search,
    getSuggestions,
    getHome,
    getAlbum,
    getMotionArtwork,
    getPlaylist,
    getPlaylistPage,
    getArtist,
    getLibrary,
    getRadio,
    getLyrics,
    setFavorite,
    getEditablePlaylists,
    findInPlaylist,
    addToPlaylist,
    createPlaylist,
    addToLibrary,
    getSongLinks,
    cacheCoverArt,
  }
}
