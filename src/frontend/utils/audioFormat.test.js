import { describe, it, expect } from "vitest"
import { describeFormat } from "./audioFormat.js"

describe("describeFormat", () => {
  it("flags FLAC with 24-bit/96kHz as Hi-Res", () => {
    const f = describeFormat({ file_path: "/m/a.flac", bitDepth: 24, sampleRate: 96000 })
    expect(f).toEqual({ label: "Hi-Res", tier: "hires", detail: "24-bit / 96 kHz", codec: "FLAC" })
  })

  it("flags FLAC with 16-bit/44.1kHz as Lossless", () => {
    const f = describeFormat({ file_path: "/m/a.flac", bitDepth: 16, sampleRate: 44100 })
    expect(f).toMatchObject({ label: "Lossless", tier: "lossless", detail: "16-bit / 44.1 kHz" })
  })

  it("treats lossless extensions as lossless even without bit depth", () => {
    for (const ext of ["flac", "wav", "alac", "aiff", "m4a"]) {
      const f = describeFormat({ file_path: `/m/a.${ext}` })
      expect(f.tier, ext).toBe(ext === "m4a" ? "unknown" : "lossless")
    }
  })

  it("treats lossy extensions as lossy and derives average kbps from size and duration", () => {
    const f = describeFormat({ file_path: "/m/a.mp3", file_size: 9_600_000, duration: 240 })
    expect(f).toMatchObject({ tier: "lossy", detail: "320 kbps", codec: "MP3" })
  })

  it("prefers an explicit bitrate over the derived one", () => {
    const f = describeFormat({ file_path: "/m/a.mp3", bitrate: 192000, file_size: 1, duration: 1 })
    expect(f.detail).toBe("192 kbps")
  })

  it("is unknown with empty detail when nothing is known", () => {
    expect(describeFormat({ file_path: "/m/a.xyz" })).toMatchObject({ tier: "unknown", detail: "" })
    expect(describeFormat({})).toMatchObject({ tier: "unknown", detail: "" })
  })

  it("does not throw on null/undefined or zero duration", () => {
    expect(describeFormat(null).tier).toBe("unknown")
    expect(describeFormat(undefined).tier).toBe("unknown")
    expect(describeFormat({ file_path: "/a.mp3", file_size: 100, duration: 0 }).detail).toBe("")
  })

  it("classifies Apple Music streams from live stream metadata and audioTraits", () => {
    expect(
      describeFormat({
        source: "apple",
        file_path: "apple://12345",
        streamCodec: "alac",
        bitDepth: 24,
        sampleRate: 96000,
      })
    ).toEqual({ label: "Hi-Res", tier: "hires", detail: "24-bit / 96 kHz", codec: "ALAC" })

    expect(
      describeFormat({
        source: "apple",
        file_path: "apple://12345",
        audioTraits: ["lossless"],
      })
    ).toEqual({ label: "Lossless", tier: "lossless", detail: "", codec: "ALAC" })

    expect(
      describeFormat({
        source: "apple",
        file_path: "apple://12345",
        streamCodec: "aac",
      })
    ).toMatchObject({ label: "Lossy", tier: "lossy", codec: "AAC" })
  })
})

describe("DSD", () => {
  it.each([
    ["a.dsf", 2822400, "DSD64 / 2.8 MHz", "DSF"],
    ["a.dff", 11289600, "DSD256 / 11.3 MHz", "DFF"],
  ])("labels %s", (file_path, sampleRate, detail, codec) => {
    expect(describeFormat({ file_path, sampleRate, bitDepth: 1 })).toEqual({ label: "DSD", tier: "hires", detail, codec })
  })
})
