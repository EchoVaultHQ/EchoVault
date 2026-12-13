import { describe, it, expect } from "vitest"
import { getEnhanceEligibility, ENHANCEABLE_EXTENSIONS } from "../../shared/enhanceEligibility.js"

const t = (file_path, extra = {}) => ({ file_path, ...extra })

describe("getEnhanceEligibility", () => {
  it("exposes mp3 as enhanceable", () => {
    expect(ENHANCEABLE_EXTENSIONS).toEqual([".mp3"])
  })
  it("accepts mp3 case-insensitively", () => {
    expect(getEnhanceEligibility(t("/m/a.mp3"))).toEqual({ ok: true })
    expect(getEnhanceEligibility(t("/m/a.MP3"))).toEqual({ ok: true })
  })
  it("flags lossless", () => {
    for (const p of ["/m/a.flac", "/m/a.wav", "/m/a.AIFF", "/m/a.aif"]) {
      expect(getEnhanceEligibility(t(p))).toEqual({ ok: false, reason: "lossless" })
    }
  })
  it("flags unsupported formats", () => {
    for (const p of ["/m/a.ogg", "/m/a.opus", "/m/a.aac", "/m/noext", "/m.v2/track"]) {
      expect(getEnhanceEligibility(t(p))).toEqual({ ok: false, reason: "unsupported-format" })
    }
    expect(getEnhanceEligibility({})).toEqual({ ok: false, reason: "unsupported-format" })
    expect(getEnhanceEligibility(t(undefined))).toEqual({ ok: false, reason: "unsupported-format" })
  })
  it("handles Windows paths", () => {
    expect(getEnhanceEligibility(t("C:\\Music\\a.mp3"))).toEqual({ ok: true })
    expect(getEnhanceEligibility(t("C:\\Music.v2\\track"))).toEqual({ ok: false, reason: "unsupported-format" })
  })
  it("flags already enhanced", () => {
    expect(getEnhanceEligibility(t("/m/a.mp3", { isEnhanced: 1 }))).toEqual({ ok: false, reason: "already-enhanced" })
    expect(getEnhanceEligibility(t("/m/a.mp3", { isEnhanced: true }))).toEqual({ ok: false, reason: "already-enhanced" })
    expect(getEnhanceEligibility(t("/m/a.mp3", { isEnhanced: 0 }))).toEqual({ ok: true })
  })
  it("flags busy", () => {
    expect(getEnhanceEligibility(t("/m/a.mp3"), { busy: true })).toEqual({ ok: false, reason: "busy" })
  })
  it("platform wins over everything", () => {
    expect(
      getEnhanceEligibility(t("/m/a.flac", { isEnhanced: 1 }), { platformSupported: false, busy: true }),
    ).toEqual({ ok: false, reason: "platform" })
  })
  it("busy beats already-enhanced and lossless", () => {
    expect(getEnhanceEligibility(t("/m/a.flac", { isEnhanced: 1 }), { busy: true })).toEqual({ ok: false, reason: "busy" })
  })
  it("already-enhanced beats lossless", () => {
    expect(getEnhanceEligibility(t("/m/a.flac", { isEnhanced: 1 }))).toEqual({ ok: false, reason: "already-enhanced" })
  })
})

describe("m4a is never reported as lossless", () => {
  it("treats .m4a as an unsupported format, not as lossless", async () => {
    const { getEnhanceEligibility } = await import("../../shared/enhanceEligibility.js")
    expect(getEnhanceEligibility({ file_path: "/m/a.m4a" })).toEqual({ ok: false, reason: "unsupported-format" })
  })
})
