import { describe, it, expect } from "vitest"
import { fft, averageSpectrum, rolloffHz } from "./spectrum.js"

const tone = (hz, sr, n, amp = 0.5) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr))

describe("fft", () => {
  it("puts a bin-centred sine's energy in the right bin", () => {
    const n = 64
    const re = Float64Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 4 * i) / n))
    const im = new Float64Array(n)
    fft(re, im)
    const mags = Array.from(re, (r, i) => Math.hypot(r, im[i]))
    expect(mags.indexOf(Math.max(...mags.slice(0, n / 2)))).toBe(4)
  })
})

describe("averageSpectrum / rolloffHz", () => {
  it("peaks near the tone frequency", () => {
    const sr = 44100
    const spec = averageSpectrum(tone(5000, sr, sr), sr)
    const peakBin = spec.db.indexOf(Math.max(...spec.db))
    const hz = ((peakBin + 0.5) / spec.db.length) * (sr / 2)
    expect(Math.abs(hz - 5000)).toBeLessThan(500)
  })

  it("reports a lower rolloff for a band-limited signal than a full-band one", () => {
    const sr = 44100
    const low = averageSpectrum(tone(3000, sr, sr), sr)
    const a = tone(3000, sr, sr)
    const b = tone(19000, sr, sr)
    const mix = Float32Array.from({ length: sr }, (_, i) => a[i] + b[i])
    const wide = averageSpectrum(mix, sr)
    expect(rolloffHz(low)).toBeLessThan(rolloffHz(wide))
    expect(rolloffHz(wide)).toBeGreaterThan(17000)
  })

  it("returns a silent floor for input shorter than one frame", () => {
    const spec = averageSpectrum(new Float32Array(100), 44100)
    expect(Math.max(...spec.db)).toBe(-120)
  })
})
