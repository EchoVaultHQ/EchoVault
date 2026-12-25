// Plays a server song: the renderer names a server and a song id, and the reply
// is piped through as it arrives. Sign-in tokens stay in this process.
import log from "../../logger.js"
import { fetchLyricsFromLrclib } from "../utils/lrclibClient.js"
import { parseServerPath } from "../../frontend/utils/sourcePath.js"
import { layoutFromPrefix } from "../utils/flacHeader.js"
import { parseRange } from "../utils/httpRange.js"

const PASSED = ["content-type", "content-length", "content-range", "accept-ranges"]
const PREFIX = 64 * 1024
const MAX_METADATA = 32 * 1024 * 1024
const CACHE_LIMIT = 64
const layouts = new Map()

// Chromium refuses FLACs with a malformed PICTURE block, which the server sends
// untouched: work out the header without it, as for local files (flacHeader.js).
async function flacLayout(key, request, fetchImpl) {
  if (layouts.has(key)) return layouts.get(key)
  let want = PREFIX
  for (;;) {
    const response = await fetchImpl(request.url, { headers: { ...request.headers, Range: `bytes=0-${want - 1}` } })
    const size = Number(response.headers.get("content-range")?.split("/")[1])
    // No range support, or an error reply: serve as-is and try again next time.
    if (response.status !== 206 || !size) {
      await response.body?.cancel()
      return null
    }
    const found = layoutFromPrefix(Buffer.from(await response.arrayBuffer()), size)
    if (found.need && found.need > want && found.need <= MAX_METADATA) {
      want = found.need + PREFIX
      continue
    }
    if (layouts.size >= CACHE_LIMIT) layouts.delete(layouts.keys().next().value)
    layouts.set(key, found.layout ?? null)
    return found.layout ?? null
  }
}

// Answers in the cleaned file's positions: its header from memory, the audio
// frames piped from the server.
async function serveCleanFlac(layout, request, rangeHeader, fetchImpl) {
  const { header, sourceOffset, size } = layout
  const { status, start, end } = parseRange(rangeHeader, size)
  const headers = { "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes", "Content-Type": "audio/flac" }
  if (status === 416) return new Response(null, { status, headers: { ...headers, "Content-Range": `bytes */${size}` } })

  let frames = null
  if (end >= header.length) {
    const from = sourceOffset + Math.max(start, header.length) - header.length
    const to = sourceOffset + end - header.length
    const upstream = await fetchImpl(request.url, { headers: { ...request.headers, Range: `bytes=${from}-${to}` } })
    if (upstream.status !== 206) {
      await upstream.body?.cancel()
      return new Response(null, { status: 502 })
    }
    frames = upstream.body
  }
  async function* chunks() {
    if (start < header.length) yield header.subarray(start, Math.min(end + 1, header.length))
    if (frames) yield* frames
  }
  headers["Content-Length"] = String(end - start + 1)
  if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${size}`
  return new Response(ReadableStream.from(chunks()), { status, headers })
}

export async function buildServerStreamResponse(url, rangeHeader, { resolve, fetchImpl = fetch }) {
  const { pathname, searchParams } = new URL(url)
  const [, serverId, encoded] = pathname.split("/")
  const found = resolve(Number(serverId), decodeURIComponent(encoded ?? ""))
  if (!found) return new Response("Not found", { status: 404 })

  const { adapter, account, track } = found
  const request = adapter.streamRequest(account, track, { timeOffset: Number(searchParams.get("t")) || 0 })
  let upstream
  try {
    if (!request.converted && String(track.container).toLowerCase() === "flac") {
      const layout = await flacLayout(`${serverId}/${encoded}/${track.file_size}`, request, fetchImpl)
      if (layout) return await serveCleanFlac(layout, request, rangeHeader, fetchImpl)
    }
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
  } catch (err) {
    log.warn("lyrics :: server lookup failed, trying online ::", err.message)
  }
  if (!fetchOnline) return empty

  try {
    const query = { artist: track.artist, title: track.title, album: track.album, duration: track.duration }
    let { lyrics, reason } = await fetchLyricsFromLrclib(query)
    // Servers join several artists into one string, which the lookup rarely knows.
    const first = String(track.artist ?? "").split(/\/\s|\s•\s|;/)[0].trim()
    if (!lyrics && first && first !== track.artist) {
      ;({ lyrics, reason } = await fetchLyricsFromLrclib({ ...query, artist: first }))
    }
    return lyrics ? { ...lyrics, source: "online" } : { ...empty, reason }
  } catch (err) {
    log.warn("lyrics :: online lookup failed ::", err.message)
    return empty
  }
}
