import { describe, it, expect, vi } from "vitest"
import { contrastRatio, ensureContrast, paletteFromPixels, albumColors, extractPalette } from "./palette.js"

const solid = (r, g, b, n = 1024, a = 255) =>
  Uint8ClampedArray.from(Array.from({ length: n }, () => [r, g, b, a]).flat())

const lum = ({ r, g, b }) => {
  const f = (c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

describe("contrast helpers", () => {
  it("computes WCAG contrast", () => {
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 0)
    expect(contrastRatio({ r: 9, g: 9, b: 9 }, { r: 9, g: 9, b: 9 })).toBeCloseTo(1, 5)
  })

  it("lightens a dark foreground on a dark background until it meets the minimum", () => {
    const bg = { r: 12, g: 12, b: 14 }
    const out = ensureContrast({ r: 20, g: 30, b: 90 }, bg, 3)
    expect(contrastRatio(out, bg)).toBeGreaterThanOrEqual(3)
  })

  it("darkens on a light background", () => {
    const bg = { r: 250, g: 250, b: 250 }
    const out = ensureContrast({ r: 235, g: 235, b: 160 }, bg, 3)
    expect(contrastRatio(out, bg)).toBeGreaterThanOrEqual(3)
    expect(lum(out)).toBeLessThan(lum({ r: 235, g: 235, b: 160 }))
  })

  it("leaves an already-compliant colour unchanged", () => {
    const fg = { r: 255, g: 200, b: 0 }
    expect(ensureContrast(fg, { r: 10, g: 10, b: 10 }, 3)).toEqual(fg)
  })
})

describe("paletteFromPixels", () => {
  it("finds a red vibrant colour in a red image", () => {
    const p = paletteFromPixels(solid(220, 30, 30))
    expect(p.vibrant.r).toBeGreaterThan(p.vibrant.g)
    expect(p.vibrant.r).toBeGreaterThan(p.vibrant.b)
  })

  it("prefers a saturated colour over grey", () => {
    const px = Uint8ClampedArray.from([
      ...Array.from({ length: 512 }, () => [30, 60, 220, 255]).flat(),
      ...Array.from({ length: 512 }, () => [128, 128, 128, 255]).flat(),
    ])
    const p = paletteFromPixels(px)
    expect(p.vibrant.b).toBeGreaterThan(p.vibrant.r + 40)
  })

  it("falls back to the average for greyscale", () => {
    const p = paletteFromPixels(solid(100, 100, 100))
    expect(p.vibrant).toEqual(p.avg)
  })

  it("returns null for empty or fully transparent input", () => {
    expect(paletteFromPixels([])).toBeNull()
    expect(paletteFromPixels(solid(10, 10, 10, 16, 0))).toBeNull()
  })

  it("returns integer channels 0-255", () => {
    const p = paletteFromPixels(solid(220, 30, 30))
    for (const c of [p.vibrant, p.muted, p.dark, p.avg]) {
      for (const k of ["r", "g", "b"]) {
        expect(Number.isInteger(c[k])).toBe(true)
        expect(c[k]).toBeGreaterThanOrEqual(0)
        expect(c[k]).toBeLessThanOrEqual(255)
      }
    }
  })
})

describe("albumColors", () => {
  it("album canvas (s0) is pure black; cards keep the cover hue", () => {
    const c = albumColors(paletteFromPixels(solid(200, 40, 40)))
    expect(c.s0).toEqual({ r: 0, g: 0, b: 0 })
    expect(c.s2.r).toBeGreaterThan(c.s2.b)
  })

  it("keeps the accent legible and surfaces ascending in lightness", () => {
    const c = albumColors(paletteFromPixels(solid(220, 30, 30)))
    expect(contrastRatio(c.accent, c.s0)).toBeGreaterThanOrEqual(3)
    expect(contrastRatio(c.accentContrast, c.accent)).toBeGreaterThanOrEqual(4.5)
    expect(lum(c.s0)).toBeLessThan(lum(c.s1))
    expect(lum(c.s1)).toBeLessThan(lum(c.s2))
    expect(lum(c.s2)).toBeLessThan(lum(c.s3))
  })

  it("handles a pure white cover without NaN and stays dark", () => {
    const c = albumColors(paletteFromPixels(solid(255, 255, 255)))
    for (const col of Object.values(c)) {
      for (const k of ["r", "g", "b"]) expect(Number.isFinite(col[k])).toBe(true)
    }
    expect(lum(c.s3)).toBeLessThan(0.1)
  })

  it("handles a near-black cover", () => {
    const c = albumColors(paletteFromPixels(solid(2, 2, 2)))
    expect(contrastRatio(c.accent, c.s0)).toBeGreaterThanOrEqual(3)
  })
})

describe("extractPalette", () => {
  it("returns null without a path", async () => {
    expect(await extractPalette(null)).toBeNull()
    expect(await extractPalette("")).toBeNull()
  })

  it("returns null when the IPC returns null or rejects", async () => {
    window.api.getCoverPixels.mockResolvedValueOnce(null)
    expect(await extractPalette("/covers/none.jpg")).toBeNull()
    window.api.getCoverPixels.mockRejectedValueOnce(new Error("x"))
    expect(await extractPalette("/covers/err.jpg")).toBeNull()
  })

  it("builds a palette from IPC pixels and caches by path", async () => {
    window.api.getCoverPixels.mockClear()
    window.api.getCoverPixels.mockResolvedValue(solid(220, 30, 30))
    const a = await extractPalette("/covers/red.jpg")
    const b = await extractPalette("/covers/red.jpg")
    expect(a.vibrant.r).toBeGreaterThan(a.vibrant.b)
    expect(b).toEqual(a)
    expect(window.api.getCoverPixels).toHaveBeenCalledTimes(1)
    window.api.getCoverPixels.mockResolvedValue(null)
  })
})
