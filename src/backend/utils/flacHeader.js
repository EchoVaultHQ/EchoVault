import fs from "node:fs"
import { Readable } from "node:stream"

// Chromium's FFmpegDemuxer refuses to open a FLAC whose embedded PICTURE block
// is malformed (e.g. an empty MIME type, which several taggers write), failing
// playback with DEMUXER_ERROR_COULD_NOT_OPEN even though the audio is fine.
// Players built on plain ffmpeg shrug that off, Chromium doesn't. Rather than
// editing the user's files, we serve a "virtual" FLAC whose metadata header
// has the picture (and padding) blocks removed: new header + untouched frames.
// Covers are unaffected - the scanner already extracts them into userData.

const FLAC_MARKER = Buffer.from("fLaC")
const BLOCK_STREAMINFO = 0
const BLOCK_PADDING = 1
const BLOCK_PICTURE = 6
const LAST_BLOCK_FLAG = 0x80
const BLOCK_HEADER_BYTES = 4
const CACHE_LIMIT = 64

// path -> { key, layout }. Keyed on size+mtime so edits are picked up, and
// null results are cached too so picture-less FLACs aren't re-parsed on every
// range request (an <audio> element issues several per track).
const layoutCache = new Map()

/**
 * Plans a sanitized view of a FLAC file.
 *
 * Returns null when the file should be served as-is (not FLAC, no picture
 * block, or a header we can't parse safely). Otherwise returns
 * `{ header, sourceOffset, size }`: the virtual file is `header` followed by
 * the original bytes from `sourceOffset` to the end, `size` bytes in total.
 */
export function getSanitizedFlacLayout(filePath) {
  let stat
  try {
    stat = fs.statSync(filePath)
  } catch {
    return null
  }

  const key = `${stat.size}:${stat.mtimeMs}`
  const cached = layoutCache.get(filePath)
  if (cached?.key === key) return cached.layout

  const layout = buildLayout(filePath, stat.size)
  if (layoutCache.size >= CACHE_LIMIT) {
    layoutCache.delete(layoutCache.keys().next().value)
  }
  layoutCache.set(filePath, { key, layout })
  return layout
}

// The header without picture and padding blocks, or null to serve as-is.
function cleanHeader(blocks, readBody) {
  if (!blocks.some((b) => b.type === BLOCK_PICTURE)) return null
  const kept = blocks.filter((b) => b.type !== BLOCK_PICTURE && b.type !== BLOCK_PADDING)
  // A valid FLAC starts with STREAMINFO; if that's not what's left, bail
  // out and let the file play (or fail) exactly as it does today.
  if (kept.length === 0 || kept[0].type !== BLOCK_STREAMINFO) return null

  const parts = [FLAC_MARKER]
  kept.forEach((b, i) => {
    const isLast = i === kept.length - 1
    parts.push(
      Buffer.from([
        (isLast ? LAST_BLOCK_FLAG : 0) | b.type,
        (b.length >> 16) & 0xff,
        (b.length >> 8) & 0xff,
        b.length & 0xff,
      ]),
      readBody(b)
    )
  })
  return Buffer.concat(parts)
}

/**
 * The same plan for a file that is only partly in hand, such as one streamed
 * from a server: `prefix` is its first bytes. Returns `{ need }` when at least
 * that many are required, else `{ layout }` (null: serve as-is).
 */
export function layoutFromPrefix(prefix, fileSize) {
  if (prefix.length < FLAC_MARKER.length) return { need: FLAC_MARKER.length }
  if (!prefix.subarray(0, FLAC_MARKER.length).equals(FLAC_MARKER)) return { layout: null }
  const blocks = []
  let pos = FLAC_MARKER.length
  for (;;) {
    if (pos + BLOCK_HEADER_BYTES > fileSize) return { layout: null }
    if (pos + BLOCK_HEADER_BYTES > prefix.length) return { need: pos + BLOCK_HEADER_BYTES }
    const h = prefix[pos]
    const length = prefix.readUIntBE(pos + 1, 3)
    const end = pos + BLOCK_HEADER_BYTES + length
    if (end > fileSize) return { layout: null }
    blocks.push({ type: h & 0x7f, pos, length })
    pos = end
    if (h & LAST_BLOCK_FLAG) break
  }
  if (!blocks.some((b) => b.type === BLOCK_PICTURE)) return { layout: null }
  if (pos > prefix.length) return { need: pos }
  const header = cleanHeader(blocks, (b) => prefix.subarray(b.pos + BLOCK_HEADER_BYTES, b.pos + BLOCK_HEADER_BYTES + b.length))
  return { layout: header && { header, sourceOffset: pos, size: header.length + (fileSize - pos) } }
}

function buildLayout(filePath, fileSize) {
  let fd
  try {
    fd = fs.openSync(filePath, "r")

    const marker = Buffer.alloc(FLAC_MARKER.length)
    if (fs.readSync(fd, marker, 0, marker.length, 0) < marker.length) return null
    if (!marker.equals(FLAC_MARKER)) return null

    // Walk the metadata block headers (4 bytes each) without reading bodies.
    const blocks = []
    let pos = FLAC_MARKER.length
    for (;;) {
      if (pos + BLOCK_HEADER_BYTES > fileSize) return null
      const h = Buffer.alloc(BLOCK_HEADER_BYTES)
      fs.readSync(fd, h, 0, BLOCK_HEADER_BYTES, pos)
      const length = h.readUIntBE(1, 3)
      const end = pos + BLOCK_HEADER_BYTES + length
      if (end > fileSize) return null
      blocks.push({ type: h[0] & 0x7f, pos, length })
      pos = end
      if (h[0] & LAST_BLOCK_FLAG) break
    }

    const header = cleanHeader(blocks, (b) => {
      const body = Buffer.alloc(b.length)
      fs.readSync(fd, body, 0, b.length, b.pos + BLOCK_HEADER_BYTES)
      return body
    })
    if (!header) return null
    return { header, sourceOffset: pos, size: header.length + (fileSize - pos) }
  } catch {
    return null
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        // nothing useful to do if close fails
      }
    }
  }
}

/**
 * Streams bytes [start, end] (inclusive, in the virtual file's coordinates)
 * of a layout returned by getSanitizedFlacLayout.
 */
export function readFlacRange(layout, filePath, start, end) {
  const headerLength = layout.header.length

  async function* chunks() {
    if (start < headerLength) {
      yield layout.header.subarray(start, Math.min(end, headerLength - 1) + 1)
    }
    if (end >= headerLength) {
      const fromVirtual = Math.max(start, headerLength)
      const file = fs.createReadStream(filePath, {
        start: layout.sourceOffset + (fromVirtual - headerLength),
        end: layout.sourceOffset + (end - headerLength),
      })
      try {
        yield* file
      } finally {
        file.destroy()
      }
    }
  }

  return Readable.from(chunks(), { objectMode: false })
}
