import { describe, it, expect } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { audioArgs, openPaths, takeOpenedTracks } from "./openFiles.js"

describe("opening files from the OS", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "open-"))
  const song = path.join(dir, "song.mp3")
  fs.writeFileSync(song, "not really audio")

  it("keeps only existing audio files from a command line", () => {
    fs.writeFileSync(path.join(dir, "notes.txt"), "")
    const argv = ["echovault", "--flag", ".", "notes.txt", "song.mp3", "gone.flac"]
    expect(audioArgs(argv, dir)).toEqual([song])
  })

  it("reads the audio details of a file outside the library", async () => {
    // one second of 8 kHz mono 8-bit silence
    const header = Buffer.from("RIFF....WAVEfmt ....................data....")
    header.writeUInt32LE(8036, 4)
    ;[16, 0x10001, 8000, 8000, 0x80001].forEach((value, i) => header.writeUInt32LE(value, 16 + i * 4))
    header.writeUInt32LE(8000, 40)
    const wav = path.join(dir, "tone.wav")
    fs.writeFileSync(wav, Buffer.concat([header, Buffer.alloc(8000, 128)]))
    openPaths([wav])
    const [track] = await takeOpenedTracks({ prepare: () => ({ get: () => undefined }) })
    expect(track).toMatchObject({ duration: 1, sampleRate: 8000, bitDepth: 8 })
  })

  it("returns the library row when known, else a track from the file, once", async () => {
    const known = { id: 1, file_path: "/music/known.flac" }
    const db = { prepare: () => ({ get: (file) => (file === known.file_path ? known : undefined) }) }
    openPaths([known.file_path, song])
    const [first, second] = await takeOpenedTracks(db)
    expect(first).toBe(known)
    expect(second).toMatchObject({ file_path: song, title: "song" })
    expect(second.id).toBeUndefined()
    expect(await takeOpenedTracks(db)).toEqual([])
  })
})
