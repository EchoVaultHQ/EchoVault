// Palette extraction for album-driven colour. Pixels come from the main process
// (cover:pixels IPC); everything here is pure except extractPalette's IPC call.

const clamp255 = (n) => Math.max(0, Math.min(255, Math.round(n)))
const rgb = (r, g, b) => ({ r: clamp255(r), g: clamp255(g), b: clamp255(b) })

function luminance({ r, g, b }) {
  const f = (c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function contrastRatio(a, b) {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const mix = (a, b, t) => rgb(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t)

// Nudge fg away from bg (lighter on dark backgrounds, darker on light ones)
// until the contrast ratio reaches `min` or the extreme is hit.
export function ensureContrast(fg, bg, min) {
  const target = luminance(bg) < 0.5 ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 }
  let out = fg
  for (let i = 0; i < 25 && contrastRatio(out, bg) < min; i++) out = mix(out, target, 0.08)
  return out
}

function rgbToHsl({ r, g, b }) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return { h: (h * 60 + 360) % 360, s, l }
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return rgb((r + m) * 255, (g + m) * 255, (b + m) * 255)
}

const BUCKETS = 12

// data: RGBA bytes. Returns null when there is nothing opaque to sample.
export function paletteFromPixels(data) {
  const px = []
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] >= 128) px.push({ r: data[i], g: data[i + 1], b: data[i + 2] })
  }
  if (!px.length) return null

  let sr = 0
  let sg = 0
  let sb = 0
  const buckets = Array.from({ length: BUCKETS }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
  let totalW = 0

  for (const p of px) {
    sr += p.r
    sg += p.g
    sb += p.b
    const { h, s, l } = rgbToHsl(p)
    const w = s * (1 - Math.abs(2 * l - 1))
    const bk = buckets[Math.min(BUCKETS - 1, Math.floor(h / (360 / BUCKETS)))]
    bk.w += w
    bk.r += p.r * w
    bk.g += p.g * w
    bk.b += p.b * w
    totalW += w
  }

  const avg = rgb(sr / px.length, sg / px.length, sb / px.length)

  let vibrant = avg
  if (totalW / px.length >= 0.03) {
    const best = buckets.reduce((a, b) => (b.w > a.w ? b : a))
    if (best.w > 0) vibrant = rgb(best.r / best.w, best.g / best.w, best.b / best.w)
  }

  const sorted = [...px].sort((a, b) => luminance(a) - luminance(b))
  const quarter = sorted.slice(0, Math.max(1, Math.floor(sorted.length / 4)))
  const dark = rgb(
    quarter.reduce((n, p) => n + p.r, 0) / quarter.length,
    quarter.reduce((n, p) => n + p.g, 0) / quarter.length,
    quarter.reduce((n, p) => n + p.b, 0) / quarter.length
  )

  return { vibrant, muted: mix(vibrant, avg, 0.5), dark, avg }
}

const WHITE = { r: 255, g: 255, b: 255 }
const NEAR_BLACK = { r: 11, g: 11, b: 11 }

// Derives the Album theme's colours from a palette.
export function albumColors(palette) {
  const { h, s } = rgbToHsl(palette.vibrant)
  const sat = Math.min(0.22, Math.max(0.02, s * 0.35))
  // Canvas is pure black; the three card surfaces carry the cover hue.
  const s0 = rgb(0, 0, 0)
  const [s1, s2, s3] = [0.05, 0.085, 0.125].map((l) => hslToRgb(h, sat, l))

  const accent = ensureContrast(palette.vibrant, s0, 3)
  const accentContrast =
    contrastRatio(WHITE, accent) >= contrastRatio(NEAR_BLACK, accent) ? WHITE : NEAR_BLACK

  return { accent, accentContrast, s0, s1, s2, s3 }
}

const cache = new Map()

export async function extractPalette(coverPath) {
  if (!coverPath) return null
  if (cache.has(coverPath)) return cache.get(coverPath)

  let palette = null
  try {
    const data = await window.api.getCoverPixels(coverPath)
    palette = data ? paletteFromPixels(data) : null
  } catch {
    palette = null
  }
  cache.set(coverPath, palette)
  return palette
}
