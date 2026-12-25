// Plays a server song: the renderer names a server and a song id, and the reply
// is piped through as it arrives. Sign-in tokens stay in this process.
import log from "../../logger.js"
import { fetchLyricsFromLrclib } from "../utils/lrclibClient.js"
import { parseServerPath } from "../../frontend/utils/sourcePath.js"

const PASSED = ["content-type", "content-length", "content-range", "accept-ranges"]

export async function buildServerStreamResponse(url, rangeHeader, { resolve, fetchImpl = fetch }) {
  const { pathname, searchParams } = new URL(url)
  const [, serverId, encoded] = pathname.split("/")
  const found = resolve(Number(serverId), decodeURIComponent(encoded ?? ""))
  if (!found) return new Response("Not found", { status: 404 })

  const { adapter, account, track } = found
  const request = adapter.streamRequest(account, track, {
    timeOffset: Number(searchParams.get("t")) || 0,
    convert: searchParams.get("convert") === "1",
  })
  let upstream
  try {
    const headers = { ...request.headers, ...(rangeHeader ? { Range: rangeHeader } : {}) }
    upstream = await fetchImpl(request.url, { headers })
  } catch {
    log.error(`stream :: server ${serverId} did not answer`)
    return new Response(null, { status: 502 })
  }
  // Subsonic reports errors as a 200 with a JSON or XML body.
  if (!upstream.ok || /json|xml|html/.test(upstream.headers.get("content-type") ?? "")) {
    log.error(`stream :: server ${serverId} refused the song (${upstream.status})`)
    return new Response(null, { status: 502 })
  }

  const headers = { "Access-Control-Allow-Origin": "*" }
  for (const name of PASSED) {
    const value = upstream.headers.get(name)
    if (value) headers[name] = value
  }
  return new Response(upstream.body, { status: upstream.status, headers })
}

/** Lyrics for a server song: the server's own, then the online lookup. */
export async function getServerLyrics(service, filePath, { fetchOnline = true } = {}) {
  const empty = { text: null, timestamps: null, synchronized: false, source: null }
  const parsed = parseServerPath(filePath)
  const found = parsed && service?.streamTarget(parsed.serverId, parsed.remoteId)
  if (!found) return empty
  const { adapter, account, track } = found
  try {
    const own = await adapter.lyrics(account, track.remoteId)
    if (own) return { ...own, source: "server" }
    if (!fetchOnline) return empty
    const { lyrics, reason } = await fetchLyricsFromLrclib({
      artist: track.artist,
      title: track.title,
      album: track.album,
      duration: track.duration,
    })
    return lyrics ? { ...lyrics, source: "online" } : { ...empty, reason }
  } catch (err) {
    log.warn("lyrics :: server lookup failed ::", err.message)
    return empty
  }
}
