import { describe, it, expect } from "vitest"
import { buildSignalPath } from "./signalPath.js"

const flac = { file_path: "a.flac", bitDepth: 24, sampleRate: 96000 }

describe("buildSignalPath", () => {
  it("returns source and output without EQ", () => {
    const path = buildSignalPath(flac, { eqEnabled: false, outputName: "DAC" })
    expect(path.map((s) => s.id)).toEqual(["source", "output"])
    expect(path[0].value).toBe("FLAC 24-bit / 96 kHz")
    expect(path[1].value).toBe("DAC")
  })

  it("inserts the EQ stage when enabled", () => {
    const path = buildSignalPath(flac, { eqEnabled: true, outputName: "DAC" })
    expect(path.map((s) => s.id)).toEqual(["source", "eq", "output"])
  })

  it("gives every stage an i18n label key", () => {
    const path = buildSignalPath(flac, { eqEnabled: true, outputName: "DAC" })
    expect(path.map((s) => s.labelKey)).toEqual(["signal.source", "signal.eq", "signal.output"])
  })

  it("is empty for a null or unknown-format track", () => {
    expect(buildSignalPath(null, { eqEnabled: false, outputName: "x" })).toEqual([])
    expect(buildSignalPath({ file_path: "a.xyz" }, { eqEnabled: false, outputName: "x" })).toEqual([])
  })

  it("trims the source value when there is no detail", () => {
    const path = buildSignalPath({ file_path: "a.flac" }, { eqEnabled: false, outputName: "x" })
    expect(path[0].value).toBe("FLAC")
  })
})
