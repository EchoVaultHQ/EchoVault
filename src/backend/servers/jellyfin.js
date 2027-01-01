// The only file that knows the Jellyfin API. The token travels in the
// Authorization header, never in a URL.
import crypto from "node:crypto"
import os from "node:os"
import { joinGenres } from "../utils/audioFields.js"
import { ServerError } from "./errors.js"
import { needsConversion } from "../../frontend/utils/sourcePath.js"

const PAGE = 500
const TIMEOUT_MS = 30_000
const TICKS = 10_000_000 // per second

function normalizeUrl(raw) {
  const trimmed = String(raw ?? "").trim()
  const url = new URL(trimmed.includes("://") ? trimmed : `http://${trimmed}`)
  if (!/^https?:$/.test(url.protocol) || !url.hostname) throw new ServerError("unreachable", "not an http address")
  const address = `${url.origin}${url.pathname}`.replace(/\/+$/, "")
  // Copied from the browser: the web player lives under /web/.
  return address.replace(/\/web(\/index\.html)?$/, "")
}

function authorization(deviceId, token) {
  const parts = `Client="EchoVault", Device="EchoVault desktop", DeviceId="${deviceId}", Version="1"`
  return `MediaBrowser ${parts}${token ? `, Token="${token}"` : ""}`
}

const headersFor = ({ secret }) => ({ Authorization: authorization(secret.deviceId, secret.token) })

function endpoint({ url }, path, query) {
  const search = query ? `?${new URLSearchParams(query)}` : ""
  return `${url}${path}${search}`
}

// What needsConversion() understands: ALAC and AAC are both "m4a", told apart by bit depth.
function format(source, stream) {
  const codec = String(stream?.Codec ?? "").toLowerCase()
  const containers = String(source?.Container ?? "").toLowerCase().split(",")
  const as = (container, bitDepth = stream?.BitDepth || null) => ({ container, codec, bitDepth })
  if (codec === "alac") return as("m4a", stream.BitDepth || 16)
  if (codec === "aac") return as("m4a", null)
  if (codec === "flac" || codec === "mp3") return as(codec)
  if (codec === "opus" || codec === "vorbis") return as("ogg")
  if (codec.startsWith("pcm_") && containers.includes("wav")) return as("wav")
  return as(containers[0])
}

function toTrack(item) {
  const source = item.MediaSources?.[0]
  const stream = source?.MediaStreams?.find((s) => s.Type === "Audio")
  return {
    remoteId: String(item.Id),
    title: item.Name || "",
    // joined as Navidrome joins them, so the same song matches across servers
    artist: item.Artists?.join(" • ") || item.AlbumArtist || "",
    album: item.Album || "",
    albumId: item.AlbumId || null,
    trackNo: item.IndexNumber || 0,
    discNo: item.ParentIndexNumber || 0,
    albumArtist: item.AlbumArtist || "",
    genre: joinGenres(item.Genres),
    year: item.ProductionYear || 0,
    duration: (item.RunTimeTicks || 0) / TICKS,
    ...format(source, stream),
    sampleRate: stream?.SampleRate || null,
    bitrate: source?.Bitrate || null,
    size: source?.Size || null,
    coverId: (item.AlbumPrimaryImageTag && item.AlbumId) || (item.ImageTags?.Primary && item.Id) || null,
    liked: Boolean(item.UserData?.IsFavorite),
    plays: item.UserData?.PlayCount || 0,
  }
}

export function createJellyfin(fetchImpl = fetch) {
  // Parsed JSON, or null for an empty reply. Anything unreadable is an error.
  async function call(account, path, { method = "GET", query, body, landed } = {}) {
    let response
    try {
      response = await fetchImpl(endpoint(account, path, query), {
        method,
        headers: { ...headersFor(account), ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new ServerError("unreachable", "the server did not answer")
    }
    if (!response.ok) {
      const error = new ServerError(response.status === 401 ? "auth" : "failed", `server error ${response.status}`)
      error.status = response.status
      throw error
    }
    landed?.(response.url)
    try {
      const text = await response.text()
      return text ? JSON.parse(text) : null
    } catch {
      throw new ServerError("failed", "the server's reply could not be read")
    }
  }

  const mine = (account) => ({ userId: account.secret.userId })
  // A missing list is a fault, not an empty library: sync deletes what is not listed.
  const list = async (account, path, query) => {
    const found = (await call(account, path, { query: { ...mine(account), ...query } }))?.Items
    if (!Array.isArray(found)) throw new ServerError("failed", "the server did not send a list")
    return found
  }
  const items = (account, query) => list(account, "/Items", { recursive: true, ...query })
  const playlistPath = (id) => `/Playlists/${encodeURIComponent(id)}`
  const playlistItems = (account, id) => list(account, `${playlistPath(id)}/Items`)

  return {
    normalizeUrl,

    async signIn(url, username, password) {
      const deviceId = crypto.createHash("sha1").update(`${os.hostname()}|${url}|${username}`).digest("hex")
      const account = { url, secret: { deviceId } }
      const notJellyfin = () => new ServerError("wrong-type", "not a Jellyfin server")
      // A redirected POST loses its body or its token, so sign in where the GET landed.
      const infoPath = "/System/Info/Public"
      const landed = (final) => {
        if (final?.endsWith(infoPath)) account.url = final.slice(0, -infoPath.length)
      }
      const info = await call(account, infoPath, { landed }).catch((err) => {
        throw err.code === "unreachable" ? err : notJellyfin()
      })
      if (info?.ProductName !== "Jellyfin Server") throw notJellyfin()
      const reply = await call(account, "/Users/AuthenticateByName", { method: "POST", body: { Username: username, Pw: password } })
      if (!reply?.AccessToken) throw new ServerError("failed", "the server did not return a token")
      const userId = reply.User.Id
      return { secret: { token: reply.AccessToken, userId, deviceId }, userId, serverName: info.ServerName || new URL(account.url).hostname, url: account.url }
    },

    async *listTracks(account) {
      for (let startIndex = 0; ; startIndex += PAGE) {
        const found = await items(account, {
          includeItemTypes: "Audio",
          fields: "MediaSources,Genres",
          sortBy: "DateCreated,SortName",
          startIndex,
          limit: PAGE,
        })
        if (found.length) yield found.map(toTrack)
        if (found.length < PAGE) return
      }
    },

    streamRequest(account, track, { timeOffset } = {}) {
      const converted = needsConversion(track)
      const id = encodeURIComponent(track.remoteId)
      const query = converted ? { static: false, audioCodec: "flac" } : { static: true }
      // Without a new session id a seek gets the earlier conversion, which starts at 0:00.
      if (converted) query.playSessionId = crypto.randomUUID()
      if (converted && timeOffset > 0) query.startTimeTicks = Math.floor(timeOffset) * TICKS
      const path = `/Audio/${id}/stream${converted ? ".flac" : ""}`
      return { url: endpoint(account, path, query), headers: headersFor(account), converted }
    },

    coverRequest(account, coverId) {
      return { url: endpoint(account, `/Items/${encodeURIComponent(coverId)}/Images/Primary`), headers: headersFor(account) }
    },

    async setStar(account, ids, on) {
      for (const id of ids) {
        await call(account, `/UserFavoriteItems/${encodeURIComponent(id)}`, { method: on ? "POST" : "DELETE", query: mine(account) })
      }
    },

    // Jellyfin counts a play when one is reported as started.
    async scrobble(account, remoteId) {
      await call(account, "/Sessions/Playing", { method: "POST", body: { ItemId: remoteId } })
      await call(account, "/Sessions/Playing/Stopped", { method: "POST", body: { ItemId: remoteId, PositionTicks: 0 } })
    },

    async playlists(account) {
      const lists = []
      for (const { Id, Name, MediaType } of await items(account, { includeItemTypes: "Playlist" })) {
        if (MediaType !== "Audio") continue
        const songs = await playlistItems(account, Id)
        lists.push({ id: String(Id), name: Name || "", songIds: songs.map((s) => String(s.Id)) })
      }
      return lists
    },

    async createPlaylist(account, name) {
      const body = { Name: name, UserId: account.secret.userId, MediaType: "Audio", Ids: [], IsPublic: false }
      const id = (await call(account, "/Playlists", { method: "POST", body }))?.Id
      if (!id) throw new ServerError("failed", "the server did not return the new playlist")
      return String(id)
    },

    async renamePlaylist(account, playlistId, name) {
      await call(account, playlistPath(playlistId), { method: "POST", body: { Name: name } })
    },

    async deletePlaylist(account, playlistId) {
      await call(account, `/Items/${encodeURIComponent(playlistId)}`, { method: "DELETE" })
    },

    async addToPlaylist(account, playlistId, songId) {
      await call(account, `${playlistPath(playlistId)}/Items`, { method: "POST", query: { ids: songId, ...mine(account) } })
    },

    // Jellyfin removes entries, not songs, so the entry ids are read first.
    async removeFromPlaylist(account, playlistId, songId) {
      const entries = (await playlistItems(account, playlistId)).filter((s) => String(s.Id) === songId).map((s) => s.PlaylistItemId)
      if (!entries.length) return
      await call(account, `${playlistPath(playlistId)}/Items`, { method: "DELETE", query: { entryIds: entries.join(",") } })
    },

    async lyrics(account, remoteId) {
      let lines
      try {
        lines = (await call(account, `/Audio/${encodeURIComponent(remoteId)}/Lyrics`))?.Lyrics
      } catch (err) {
        if (err.status === 404) return null
        throw err
      }
      if (!lines?.length) return null
      const synchronized = lines.every((line) => line.Start >= 0)
      const timestamps = synchronized
        ? lines.map((line, i) => ({
            startTime: line.Start / TICKS,
            endTime: (lines[i + 1]?.Start ?? line.Start + 5 * TICKS) / TICKS,
            text: line.Text,
          }))
        : null
      return { text: lines.map((l) => l.Text).join("\n"), timestamps, synchronized }
    },
  }
}
