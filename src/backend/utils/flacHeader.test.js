import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { getSanitizedFlacLayout, readFlacRange } from "./flacHeader.js"

const STREAMINFO = 0
const PADDING = 1
const SEEKTABLE = 3
const VORBIS_COMMENT = 4
const PICTURE = 6

function block(type, body, isLast = false) {
  const header = Buffer.from([
    (isLast ? 0x80 : 0) | type,
    (body.length >> 16) & 0xff,
    (body.length >> 8) & 0xff,
    body.length & 0xff,
  ])
  return Buffer.concat([header, body])
}

// A PICTURE body with an empty MIME type and 0x0 dimensions, like the real
// files Chromium's FFmpegDemuxer refuses to open.
function brokenPictureBody(imageBytes = 300) {
  const u32 = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n)
    return b
  }
  return Buffer.concat([
    u32(3), // front cover
    u32(0), // MIME length: empty
    u32(0), // description length
    u32(0), u32(0), u32(0), u32(0), // width, height, depth, colors
    u32(imageBytes),
    Buffer.alloc(imageBytes, 0xab),
  ])
}

const patterned = (length, seed) =>
  Buffer.from(Array.from({ length }, (_, i) => (i * 7 + seed) & 0xff))

describe("flacHeader", () => {
  let dir
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-flac-"))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function writeFlac(name, blocks, frames = patterned(4000, 3)) {
    const file = path.join(dir, name)
    const withLast = blocks.map((b, i) =>
      block(b.type, b.body, i === blocks.length - 1)
    )
    fs.writeFileSync(file, Buffer.concat([Buffer.from("fLaC"), ...withLast, frames]))
    return { file, frames }
  }

  const streaminfo = { type: STREAMINFO, body: patterned(34, 1) }
  const seektable = { type: SEEKTABLE, body: patterned(36, 5) }
  const vorbis = { type: VORBIS_COMMENT, body: patterned(60, 9) }
  const padding = { type: PADDING, body: Buffer.alloc(500) }
  const picture = { type: PICTURE, body: brokenPictureBody() }

  async function collect(stream) {
    const chunks = []
    for await (const chunk of stream) chunks.push(Buffer.from(chunk))
    return Buffer.concat(chunks)
  }

  describe("getSanitizedFlacLayout", () => {
    it("returns null when there is no picture block, so untouched files are served as-is", () => {
      const { file } = writeFlac("plain.flac", [streaminfo, seektable, vorbis, padding])
      expect(getSanitizedFlacLayout(file)).toBeNull()
    })

    it("returns null for files that are not FLAC or are too short to parse", () => {
      const notFlac = path.join(dir, "fake.flac")
      fs.writeFileSync(notFlac, Buffer.from("RIFFxxxxWAVEfmt "))
      expect(getSanitizedFlacLayout(notFlac)).toBeNull()

      const tiny = path.join(dir, "tiny.flac")
      fs.writeFileSync(tiny, Buffer.from("fLa"))
      expect(getSanitizedFlacLayout(tiny)).toBeNull()
    })

    it("returns null instead of throwing when a block claims more bytes than the file has", () => {
      const file = path.join(dir, "truncated.flac")
      const lying = Buffer.from([PICTURE, 0xff, 0xff, 0xff]) // 16 MB picture in a tiny file
      fs.writeFileSync(file, Buffer.concat([Buffer.from("fLaC"), block(STREAMINFO, patterned(34, 1)), lying]))
      expect(getSanitizedFlacLayout(file)).toBeNull()
    })

    it("returns null for a missing file", () => {
      expect(getSanitizedFlacLayout(path.join(dir, "nope.flac"))).toBeNull()
    })

    it("drops picture and padding blocks, keeps the rest, and marks the new final block as last", () => {
      const { file, frames } = writeFlac("cover.flac", [streaminfo, seektable, picture, vorbis, padding])
      const layout = getSanitizedFlacLayout(file)

      const expectedHeader = Buffer.concat([
        Buffer.from("fLaC"),
        block(STREAMINFO, streaminfo.body),
        block(SEEKTABLE, seektable.body),
        block(VORBIS_COMMENT, vorbis.body, true), // padding was last; vorbis now is
      ])
      expect(layout.header.equals(expectedHeader)).toBe(true)
      expect(layout.size).toBe(expectedHeader.length + frames.length)
    })

    it("handles a picture block that was itself the last metadata block", () => {
      const { file, frames } = writeFlac("last-picture.flac", [streaminfo, vorbis, picture])
      const layout = getSanitizedFlacLayout(file)

      const expectedHeader = Buffer.concat([
        Buffer.from("fLaC"),
        block(STREAMINFO, streaminfo.body),
        block(VORBIS_COMMENT, vorbis.body, true),
      ])
      expect(layout.header.equals(expectedHeader)).toBe(true)
      expect(layout.size).toBe(expectedHeader.length + frames.length)
    })

    it("re-reads the file when it changes on disk", () => {
      const { file } = writeFlac("changes.flac", [streaminfo, picture])
      expect(getSanitizedFlacLayout(file)).not.toBeNull()

      writeFlac("changes.flac", [streaminfo, vorbis], patterned(100, 2))
      expect(getSanitizedFlacLayout(file)).toBeNull()
    })
  })

  describe("readFlacRange", () => {
    function virtualBytes(layout, file) {
      const original = fs.readFileSync(file)
      return Buffer.concat([layout.header, original.subarray(layout.sourceOffset)])
    }

    it("streams the whole sanitized file: new header followed by the untouched audio frames", async () => {
      const { file, frames } = writeFlac("full.flac", [streaminfo, picture, padding])
      const layout = getSanitizedFlacLayout(file)

      const bytes = await collect(readFlacRange(layout, file, 0, layout.size - 1))

      expect(bytes.length).toBe(layout.size)
      expect(bytes.subarray(0, layout.header.length).equals(layout.header)).toBe(true)
      expect(bytes.subarray(layout.header.length).equals(frames)).toBe(true)
    })

    it.each([
      ["inside the header", () => [2, 20]],
      ["only the last header byte", (h) => [h - 1, h - 1]],
      ["only the first audio byte", (h) => [h, h]],
      ["spanning the header and the audio", (h) => [30, h + 50]],
      ["inside the audio", (h) => [h + 100, h + 400]],
      ["to the very last byte", (h, size) => [h + 3000, size - 1]],
    ])("serves a byte range %s identically to the virtual file", async (_label, pick) => {
      const { file } = writeFlac("ranges.flac", [streaminfo, seektable, picture, vorbis])
      const layout = getSanitizedFlacLayout(file)
      const expected = virtualBytes(layout, file)
      const [start, end] = pick(layout.header.length, layout.size)

      const bytes = await collect(readFlacRange(layout, file, start, end))

      expect(bytes.equals(expected.subarray(start, end + 1))).toBe(true)
    })
  })
})
