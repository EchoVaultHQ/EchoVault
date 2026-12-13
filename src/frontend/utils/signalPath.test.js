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

describe("buildSignalPath values", () => {
  it("shows the active EQ preset so the Equalizer row is never blank", () => {
    const path = buildSignalPath(flac, { eqEnabled: true, eqPreset: "Bass Boost", outputName: "DAC" })
    expect(path.find((s) => s.id === "eq").value).toBe("Bass Boost")
  })

  it("falls back to Flat when no preset name is known", () => {
    const path = buildSignalPath(flac, { eqEnabled: true, outputName: "DAC" })
    expect(path.find((s) => s.id === "eq").value).toBe("Flat")
  })

  it("adds the output sample rate as a note on the output stage", () => {
    const path = buildSignalPath(flac, { eqEnabled: false, outputName: "DAC", outputRate: 48000 })
    expect(path.find((s) => s.id === "output").note).toBe("48 kHz")
  })

  it("leaves the note empty when the rate is unknown", () => {
    const path = buildSignalPath(flac, { eqEnabled: false, outputName: "DAC" })
    expect(path.find((s) => s.id === "output").note).toBe("")
  })

  it("never returns a stage with an empty value", () => {
    const path = buildSignalPath({ file_path: "a.flac" }, { eqEnabled: true, outputName: "" })
    for (const s of path) expect(s.value, s.id).toBeTruthy()
  })
})

describe("buildSignalPath engine stage", () => {
  const base = { eqEnabled: false, outputName: "DAC", outputRate: 0 }
  const track = { file_path: "/a.flac" }

  it("names the native engine with its version", () => {
    const s = buildSignalPath(track, { ...base, engine: "native", engineVersion: "0.4.2" })
    expect(s.find((x) => x.id === "engine").value).toBe("echovault-engine 0.4.2")
  })

  it("omits the version when unknown, and names the web engine", () => {
    expect(buildSignalPath(track, { ...base, engine: "native" }).find((x) => x.id === "engine").value).toBe("echovault-engine")
    expect(buildSignalPath(track, { ...base, engine: "web" }).find((x) => x.id === "engine").value).toBe("Chromium audio")
  })
})
