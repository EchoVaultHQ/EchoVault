// Fixtures are 50 ms of silence made with ffmpeg.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("../../logger.js", () => ({ default: { debug: vi.fn() } }))

import { parseAudioFile } from "./audioMeta.js"
import { orderFieldsFromCommon } from "./audioFields.js"
import { canWriteTags, writeTags } from "./tagWriter.js"

const FORMATS = ["mp3", "flac", "m4a", "wav", "ogg", "opus", "aac"]
const changes = { title: "夜 Title", artist: "Artist", album: "Album", albumArtist: "AA", genre: "Pop; Rock", year: "1997", trackNo: 3, discNo: 2 }

let dir
beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-tags-"))))
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const copyOf = (ext) => {
  const file = path.join(dir, `a.${ext}`)
  fs.copyFileSync(path.join(import.meta.dirname, "__fixtures__", `silence.${ext}`), file)
  return file
}
const read = async (file) => {
  const { common } = await parseAudioFile(file)
  return { title: common.title, artist: common.artist, album: common.album, ...orderFieldsFromCommon(common) }
}

describe("writeTags", () => {
  it.each(FORMATS)("round-trips every field through %s", async (ext) => {
    const file = copyOf(ext)
    await writeTags(file, changes)
    expect(await read(file)).toEqual({ ...changes, year: 1997 })
    expect(fs.readdirSync(dir)).toEqual([`a.${ext}`])
  })

  it("leaves fields that were not named, and clears ones set to empty", async () => {
    const file = copyOf("flac")
    await writeTags(file, changes)
    await writeTags(file, { genre: "", year: "" })
    expect(await read(file)).toMatchObject({ title: "夜 Title", trackNo: 3, genre: "", year: 0 })
  })

  it("does not damage a file it cannot write", async () => {
    const file = path.join(dir, "broken.flac")
    fs.writeFileSync(file, "not audio")
    await expect(writeTags(file, changes)).rejects.toThrow()
    expect(fs.readFileSync(file, "utf-8")).toBe("not audio")
    expect(fs.readdirSync(dir)).toEqual(["broken.flac"])
  })

  it("refuses formats it does not handle", async () => {
    expect(canWriteTags("/a.dsf")).toBe(false)
    await expect(writeTags("/a.dsf", changes)).rejects.toThrow(/format/)
  })
})
