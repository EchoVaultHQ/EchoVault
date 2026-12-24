import log from "../../logger.js"
import { fetchWithRedirects, isValidCatalogId, USER_AGENT } from "./appleClient.js"

const PLAY = "https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/"
const PLAY_HOSTS = new Set(["play.itunes.apple.com"])
// The playlist and the media file sit on Apple's CDN hosts.
const CDN_SUFFIXES = [".apple.com"]
const NO_HOSTS = new Set()
const KEPT = 4
const MAX_CHALLENGE = 64 * 1024

// Best first. The other flavours are FairPlay, which Widevine cannot open.
const FLAVORS = [
  { flavor: "28:ctrp256", kbps: 256, codec: "aac", mime: 'audio/mp4; codecs="mp4a.40.2"' },
  { flavor: "32:ctrp64", kbps: 64, codec: "he-aac", mime: 'audio/mp4; codecs="mp4a.40.5"' },
]

const attribute = (line, name) => line?.match(new RegExp(`[:,]${name}=(?:"([^"]*)"|([^,]*))`))?.slice(1).find((v) => v !== undefined)

function isAppleCdn(url) {
  const { protocol, hostname } = new URL(url)
  return protocol === "https:" && CDN_SUFFIXES.some((s) => hostname.endsWith(s))
}

export function parsePlaylist(text, baseUrl) {
  const lines = String(text).split("\n").map((l) => l.trim())
  const keyUri = lines
    .filter((l) => l.startsWith("#EXT-X-KEY:") && attribute(l, "METHOD") === "ISO-23001-7")
    .map((l) => attribute(l, "URI"))
    .find((uri) => uri && !uri.startsWith("skd://"))
  const map = attribute(lines.find((l) => l.startsWith("#EXT-X-MAP:")), "URI")
  if (!keyUri || !map) return null
  return {
    fileUrl: new URL(map, baseUrl).toString(),
    keyUri,
    keyId: Buffer.from(keyUri.slice(keyUri.lastIndexOf(",") + 1), "base64"),
  }
}

function refused(message) {
  return Object.assign(new Error(`apple :: ${message}`), { code: "LICENSE_REFUSED" })
}

export function createApplePlayback({ client, fetchImpl = fetch }) {
  const tracks = new Map()

  async function post(endpoint, body) {
    const { devToken, mediaUserToken } = await client.getCredentials()
    const res = await fetchWithRedirects(
      fetchImpl,
      PLAY + endpoint,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${devToken}`,
          "X-Apple-Music-User-Token": mediaUserToken,
          Origin: "https://music.apple.com",
          Referer: "https://music.apple.com/",
          "User-Agent": USER_AGENT,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
      },
      PLAY_HOSTS
    )
    if (!res.ok) throw new Error(`apple :: ${endpoint} HTTP ${res.status}`)
    return res.json()
  }

  function kept(trackId) {
    const track = tracks.get(trackId)
    if (!track) throw new Error("apple :: track was not resolved")
    return track
  }

  async function resolve(trackId) {
    if (!isValidCatalogId(trackId)) throw new Error("apple :: invalid catalog song id")
    const reply = await post("webPlayback", { salableAdamId: trackId })
    const song = reply?.songList?.[0]
    if (!song) throw refused(reply?.customerMessage || reply?.failureType || "no playable song")
    const chosen = FLAVORS.find((f) => song.assets?.some((a) => a.flavor === f.flavor && a.URL))
    if (!chosen) throw new Error("apple :: no Widevine asset for this track")
    const url = song.assets.find((a) => a.flavor === chosen.flavor).URL

    const res = await fetchWithRedirects(
      fetchImpl,
      url,
      { headers: { "User-Agent": USER_AGENT } },
      NO_HOSTS,
      CDN_SUFFIXES
    )
    if (!res.ok) throw new Error(`apple :: playlist HTTP ${res.status}`)
    const parsed = parsePlaylist(await res.text(), url)
    if (!parsed) throw new Error("apple :: playlist carries no Widevine key")
    if (!isAppleCdn(parsed.fileUrl)) throw new Error("apple :: refused asset host")

    tracks.delete(trackId)
    tracks.set(trackId, { fileUrl: parsed.fileUrl, keyUri: parsed.keyUri, songId: String(song.songId ?? trackId) })
    if (tracks.size > KEPT) tracks.delete(tracks.keys().next().value)

    return { keyId: new Uint8Array(parsed.keyId), mime: chosen.mime, codec: chosen.codec, kbps: chosen.kbps }
  }

  async function license(trackId, challenge) {
    if (!(challenge instanceof Uint8Array) || !challenge.length || challenge.length > MAX_CHALLENGE) {
      throw new Error("apple :: invalid license challenge")
    }
    const track = kept(trackId)
    const reply = await post("acquireWebPlaybackLicense", {
      challenge: Buffer.from(challenge).toString("base64"),
      "key-system": "com.widevine.alpha",
      uri: track.keyUri,
      adamId: track.songId,
      isLibrary: false,
      "user-initiated": true,
    })
    if (reply?.errorCode || !reply?.license) {
      throw refused(`license refused (errorCode ${reply?.errorCode ?? "none"}, status ${reply?.status ?? "none"})`)
    }
    return new Uint8Array(Buffer.from(reply.license, "base64"))
  }

  return { resolve, license, assetUrl: (trackId) => kept(trackId).fileUrl }
}

/** `echovault-audio://apple-enc/<id>`: the encrypted file, byte ranges passed through. */
export async function buildAppleEncResponse(rawUrl, range, { playback, fetchImpl = fetch }) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Content-Range" }
  let url
  try {
    url = playback.assetUrl(new URL(rawUrl).pathname.slice(1))
  } catch {
    return new Response("Unknown Apple track", { status: 404, headers: cors })
  }
  try {
    const res = await fetchWithRedirects(
      fetchImpl,
      url,
      { headers: { "User-Agent": USER_AGENT, ...(range ? { Range: range } : {}) } },
      NO_HOSTS,
      CDN_SUFFIXES
    )
    const headers = { ...cors, "Content-Type": "audio/mp4" }
    for (const name of ["content-length", "content-range"]) {
      const value = res.headers.get(name)
      if (value) headers[name] = value
    }
    return new Response(res.body, { status: res.status, headers })
  } catch (err) {
    log.warn("apple :: encrypted asset fetch failed:", err.message)
    return new Response("Upstream error", { status: 502, headers: cors })
  }
}
