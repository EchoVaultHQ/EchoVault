// The only file that knows the Subsonic API (Navidrome). The query string of
// every request carries the sign-in token, so URLs are never logged.
import crypto from "node:crypto"
import { joinGenres } from "../utils/audioFields.js"
import { ServerError } from "./errors.js"
import { needsConversion } from "../../frontend/utils/sourcePath.js"

const PAGE = 500
const TIMEOUT_MS = 30_000

function normalizeUrl(raw) {
  const trimmed = String(raw ?? "").trim()
  const url = new URL(trimmed.includes("://") ? trimmed : `http://${trimmed}`)
  if (!/^https?:$/.test(url.protocol) || !url.hostname) throw new ServerError("unreachable", "not an http address")
  const address = `${url.origin}${url.pathname}`.replace(/\/+$/, "")
  // Copied from the browser: the web player lives under /app/#/.
  return url.hash.startsWith("#/") ? address.replace(/\/app$/, "") : address
}

function endpoint({ url, username, secret }, name, params = {}) {
  const query = new URLSearchParams({ u: username, t: secret.t, s: secret.s, v: "1.16.1", c: "EchoVault", f: "json" })
  // an array repeats the parameter, as Subsonic expects for several songs
  for (const [key, value] of Object.entries(params)) for (const one of [value].flat()) query.append(key, one)
  return `${url}/rest/${name}?${query}`
}

const toTrack = (song) => ({
  remoteId: String(song.id),
  title: song.title || "",
  artist: song.artist || "",
  album: song.album || "",
  albumId: song.albumId || null,
  trackNo: song.track || 0,
  discNo: song.discNumber || 0,
  albumArtist: song.displayAlbumArtist || song.albumArtists?.[0]?.name || "",
  genre: joinGenres(song.genres?.length ? song.genres.map((g) => g.name) : [song.genre]),
  year: song.year || 0,
  duration: song.duration || 0,
  container: song.suffix || "",
  codec: song.suffix || "",
  bitDepth: song.bitDepth || null,
  sampleRate: song.samplingRate || null,
  bitrate: song.bitRate ? song.bitRate * 1000 : null,
  size: song.size || null,
  coverId: song.coverArt || null,
  liked: Boolean(song.starred),
  plays: song.playCount || 0,
})

export function createSubsonic(fetchImpl = fetch) {
  async function call(account, name, params) {
    let response
    try {
      response = await fetchImpl(endpoint(account, name, params), { signal: AbortSignal.timeout(TIMEOUT_MS) })
    } catch {
      throw new ServerError("unreachable", "the server did not answer")
    }
    const body = (await response.json().catch(() => null))?.["subsonic-response"]
    if (!body) throw new ServerError("wrong-type", "not a Subsonic server")
    if (body.status !== "ok") {
      const code = body.error?.code
      throw new ServerError(code === 40 || code === 41 ? "auth" : "failed", `server error ${code}`)
    }
    return body
  }

  return {
    normalizeUrl,

    async signIn(url, username, password) {
      const s = crypto.randomBytes(8).toString("hex")
      const secret = { t: crypto.createHash("md5").update(password + s).digest("hex"), s }
      const body = await call({ url, username, secret }, "ping")
      const serverName = body.type === "navidrome" ? "Navidrome" : new URL(url).hostname
      return { secret, userId: null, serverName }
    },

    async *listTracks(account) {
      for (let offset = 0; ; offset += PAGE) {
        const body = await call(account, "search3", { query: "", songCount: PAGE, songOffset: offset, artistCount: 0, albumCount: 0 })
        const songs = body.searchResult3?.song ?? []
        if (songs.length) yield songs.map(toTrack)
        if (songs.length < PAGE) return
      }
    },

    streamRequest(account, track, { timeOffset } = {}) {
      const converted = needsConversion(track)
      const params = { id: track.remoteId, format: converted ? "flac" : "raw" }
      if (converted && timeOffset > 0) params.timeOffset = Math.floor(timeOffset)
      return { url: endpoint(account, "stream", params), headers: {}, converted }
    },

    coverRequest(account, coverId) {
      return { url: endpoint(account, "getCoverArt", { id: coverId }), headers: {} }
    },

    async setStar(account, ids, on) {
      // in batches: every id is part of the URL
      for (let i = 0; i < ids.length; i += 100) {
        await call(account, on ? "star" : "unstar", { id: ids.slice(i, i + 100) })
      }
    },

    scrobble: (account, remoteId) => call(account, "scrobble", { id: remoteId }),

    async playlists(account) {
      const found = (await call(account, "getPlaylists")).playlists?.playlist ?? []
      const lists = []
      for (const { id, name } of found) {
        const songs = (await call(account, "getPlaylist", { id })).playlist?.entry ?? []
        lists.push({ id: String(id), name: name || "", songIds: songs.map((s) => String(s.id)) })
      }
      return lists
    },

    async createPlaylist(account, name) {
      const id = (await call(account, "createPlaylist", { name })).playlist?.id
      if (id === undefined) throw new ServerError("failed", "the server did not return the new playlist")
      return String(id)
    },

    renamePlaylist: (account, playlistId, name) => call(account, "updatePlaylist", { playlistId, name }),
    deletePlaylist: (account, playlistId) => call(account, "deletePlaylist", { id: playlistId }),
    addToPlaylist: (account, playlistId, songId) => call(account, "updatePlaylist", { playlistId, songIdToAdd: songId }),

    // Subsonic removes by position, so the positions are read first.
    async removeFromPlaylist(account, playlistId, songId) {
      const songs = (await call(account, "getPlaylist", { id: playlistId })).playlist?.entry ?? []
      const at = songs.flatMap((s, i) => (String(s.id) === songId ? [i] : []))
      if (at.length) await call(account, "updatePlaylist", { playlistId, songIndexToRemove: at })
    },

    async lyrics(account, remoteId) {
      const body = await call(account, "getLyricsBySongId", { id: remoteId })
      const all = body.lyricsList?.structuredLyrics ?? []
      const found = all.find((l) => l.synced) ?? all[0]
      if (!found?.line?.length) return null
      const lines = found.line
      const timestamps = found.synced
        ? lines.map((line, i) => ({
            startTime: line.start / 1000,
            endTime: (lines[i + 1]?.start ?? line.start + 5000) / 1000,
            text: line.value,
          }))
        : null
      return { text: lines.map((l) => l.value).join("\n"), timestamps, synchronized: Boolean(found.synced) }
    },
  }
}
