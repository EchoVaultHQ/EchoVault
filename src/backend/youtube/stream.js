// Plays a YouTube song: the renderer names a video id, this process finds the
// stream and reads it in bounded ranges (an unbounded request trickles and drops).
// Stream urls stay in this process.
import log from "../../logger.js"
import { parseRange } from "../utils/httpRange.js"

const CHUNK = 1024 * 1024
const TIMEOUT_MS = 30_000
const CACHE_LIMIT = 64
// Sessions to try per client. Roughly three in eight are capped.
const ATTEMPTS = 5
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const formats = new Map()

function keep(id, format) {
  if (formats.size >= CACHE_LIMIT) formats.delete(formats.keys().next().value)
  formats.set(id, format)
}

// Reads one video. A refused url usually means the session is capped (or the url
// expired): ask again on a fresh session, and only then from the next client.
function reader(id, first, { resolve, fetchImpl }) {
  let format = first
  const skip = []

  return async function read(from, to) {
    let failures = 0
    for (;;) {
      try {
        const response = await fetchImpl(format.url, {
          headers: {
            Range: `bytes=${from}-${to}`,
            "User-Agent": format.userAgent,
            "Accept-Encoding": "identity",
            Origin: "https://www.youtube.com",
            Referer: "https://www.youtube.com/",
          },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (response.status === 206) {
          const data = Buffer.from(await response.arrayBuffer())
          if (data.length) return data
        } else {
          await response.body?.cancel()
        }
        log.warn(`youtube :: ${format.client} refused ${id} at byte ${from} (${response.status})`)
      } catch (err) {
        log.warn(`youtube :: reading ${id} failed at byte ${from} :: ${err.name}`)
      }
      formats.delete(id)
      if (++failures >= ATTEMPTS) {
        skip.push(format.client)
        failures = 0
      }
      const renewed = await resolve(id, { skip: [...skip], stale: format.session })
      // Another file cannot carry on from the same byte.
      if (renewed.length !== first.length) throw new Error("the stream changed")
      format = renewed
      keep(id, format)
    }
  }
}

export async function buildYouTubeStreamResponse(url, rangeHeader, { resolve, fetchImpl = fetch }) {
  const id = new URL(url).pathname.slice(1)
  if (!VIDEO_ID.test(id)) return new Response("Not found", { status: 404 })

  try {
    let format = formats.get(id)
    if (!format) keep(id, (format = await resolve(id)))

    const { status, start, end } = parseRange(rangeHeader, format.length)
    const headers = { "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes", "Content-Type": format.mime }
    if (status === 416)
      return new Response(null, { status, headers: { ...headers, "Content-Range": `bytes */${format.length}` } })

    const read = reader(id, format, { resolve, fetchImpl })
    const ask = (from) => read(from, Math.min(from + CHUNK - 1, end))
    // The first chunk is read before answering, so a dead song is a failed request.
    const head = await ask(start)
    async function* chunks() {
      yield head
      for (let at = start + head.length; at <= end; ) {
        const data = await ask(at)
        yield data
        at += data.length
      }
    }
    headers["Content-Length"] = String(end - start + 1)
    if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${format.length}`
    return new Response(ReadableStream.from(chunks()), { status, headers })
  } catch (err) {
    log.error(`youtube :: cannot play ${id} :: ${err.code || err.message}`)
    return new Response(null, { status: 502 })
  }
}
