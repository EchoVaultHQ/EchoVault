import { describe, it, expect } from "vitest"
import { audioFieldsFromFormat } from "./audioFields.js"

describe("audioFieldsFromFormat", () => {
  it("maps music-metadata format to the columns stored on tracks", () => {
    expect(audioFieldsFromFormat({ bitsPerSample: 24, sampleRate: 96000, bitrate: 2304000.4 })).toEqual({
      bitDepth: 24,
      sampleRate: 96000,
      bitrate: 2304000,
    })
  })

  it("stores 0 (probed, unknown) rather than null for missing values", () => {
    expect(audioFieldsFromFormat({})).toEqual({ bitDepth: 0, sampleRate: 0, bitrate: 0 })
    expect(audioFieldsFromFormat(undefined)).toEqual({ bitDepth: 0, sampleRate: 0, bitrate: 0 })
  })

  it("rejects non-finite or negative junk", () => {
    expect(audioFieldsFromFormat({ bitsPerSample: NaN, sampleRate: -1, bitrate: Infinity })).toEqual({
      bitDepth: 0,
      sampleRate: 0,
      bitrate: 0,
    })
  })
})
