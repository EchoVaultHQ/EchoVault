import { describe, it, expect } from "vitest"
import { parseBuffer } from "music-metadata"
import { orderFieldsFromCommon } from "./audioFields.js"

// The smallest FLAC there is: STREAMINFO and a Vorbis comment, no audio.
function flacWith(comments) {
  const le = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32LE(n)
    return b
  }
  const block = (type, body, last) =>
    Buffer.concat([Buffer.from([type | (last ? 0x80 : 0), 0, body.length >> 8, body.length & 0xff]), body])
  const info = Buffer.alloc(34)
  info.writeUInt32BE(0x0ac442f0, 10) // 44.1 kHz, stereo, 16 bit
  const tags = Buffer.concat([le(0), le(comments.length), ...comments.flatMap((c) => [le(Buffer.byteLength(c)), Buffer.from(c)])])
  return Buffer.concat([Buffer.from("fLaC"), block(0, info), block(4, tags, true)])
}

describe("orderFieldsFromCommon", () => {
  it("reads what music-metadata reports for a tagged file", async () => {
    const file = flacWith(["TRACKNUMBER=3", "DISCNUMBER=2", "ALBUMARTIST=AA", "GENRE=Pop; Rock", "GENRE=Pop", "DATE=1997-03-01"])
    const { common } = await parseBuffer(file, { mimeType: "audio/flac" })
    expect(orderFieldsFromCommon(common)).toEqual({ trackNo: 3, discNo: 2, albumArtist: "AA", genre: "Pop; Rock", year: 1997 })
  })
})
