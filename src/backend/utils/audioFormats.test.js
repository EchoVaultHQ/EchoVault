import { describe, it, expect, afterEach } from "vitest"
import { AUDIO_EXTENSIONS, isAudioFile, audioMimeType, setDsdImport } from "./audioFormats.js"

describe("audioFormats", () => {
  describe("isAudioFile", () => {
    it.each(["mp3", "flac", "m4a", "wav", "ogg", "aac", "opus"])(
      "accepts .%s",
      (ext) => {
        expect(isAudioFile(`/music/song.${ext}`)).toBe(true)
      }
    )

    it("ignores case and works on full paths", () => {
      expect(isAudioFile("song.FLAC")).toBe(true)
      expect(isAudioFile("C:\\Users\\me\\Music\\Song.Mp3")).toBe(true)
    })

    it.each(["notes.txt", "cover.jpg", "song.flac.bak", "flac", ".DS_Store", "song.flacx", ""])(
      "rejects %j",
      (name) => {
        expect(isAudioFile(name)).toBe(false)
      }
    )
  })

  describe("audioMimeType", () => {
    it("gives every supported extension an audio/* MIME type", () => {
      for (const ext of AUDIO_EXTENSIONS) {
        expect(audioMimeType(`song${ext}`)).toMatch(/^audio\//)
      }
    })

    it("maps the common formats to their standard types, case-insensitively", () => {
      expect(audioMimeType("a.flac")).toBe("audio/flac")
      expect(audioMimeType("a.MP3")).toBe("audio/mpeg")
      expect(audioMimeType("a.m4a")).toBe("audio/mp4")
      expect(audioMimeType("a.opus")).toBe("audio/ogg")
    })

    it("returns null for anything we don't play", () => {
      expect(audioMimeType("a.txt")).toBeNull()
      expect(audioMimeType("noextension")).toBeNull()
    })
  })

  it("lists exactly the formats the scanner, watcher and stream handler share", () => {
    expect([...AUDIO_EXTENSIONS].sort()).toEqual(
      [".aac", ".flac", ".m4a", ".mp3", ".ogg", ".opus", ".wav"]
    )
  })
})

describe("DSD import", () => {
  afterEach(() => setDsdImport(false))

  it("leaves DSD files out until the engine can play them", () => {
    expect(isAudioFile("a.dsf")).toBe(false)
    setDsdImport(true)
    expect(isAudioFile("a.dsf")).toBe(true)
    expect(isAudioFile("a.DFF")).toBe(true)
  })

  it("never offers DSD to the web player", () => {
    setDsdImport(true)
    expect(audioMimeType("a.dsf")).toBeNull()
  })
})
