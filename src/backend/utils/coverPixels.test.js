import { describe, it, expect, vi } from "vitest"
import path from "node:path"
import { readCoverPixels } from "./coverPixels.js"

const coversDir = path.resolve("userdata", "covers")
const inside = path.join(coversDir, "a.jpg")

function makeDeps({ empty = false, throwOnLoad = false, exists = true } = {}) {
  // 2x2 BGRA bitmap: (b,g,r,a) per pixel
  const bgra = Buffer.from([
    10, 20, 30, 255, //  -> r30 g20 b10
    40, 50, 60, 255,
    70, 80, 90, 255,
    100, 110, 120, 255,
  ])
  const resized = { toBitmap: vi.fn(() => bgra), isEmpty: () => empty }
  const image = { isEmpty: () => empty, resize: vi.fn(() => resized) }
  const nativeImage = {
    createFromPath: vi.fn(() => {
      if (throwOnLoad) throw new Error("boom")
      return image
    }),
  }
  const fs = { existsSync: vi.fn(() => exists) }
  return { fs, nativeImage, image, coversDir, size: 2 }
}

describe("readCoverPixels", () => {
  it("returns RGBA bytes converted from the BGRA bitmap and resizes to size×size", () => {
    const d = makeDeps()
    const out = readCoverPixels(inside, d)
    expect(Array.from(out)).toEqual([30, 20, 10, 255, 60, 50, 40, 255, 90, 80, 70, 255, 120, 110, 100, 255])
    expect(d.image.resize).toHaveBeenCalledWith(expect.objectContaining({ width: 2, height: 2 }))
  })

  it("refuses paths outside the covers directory without touching fs", () => {
    for (const p of [path.resolve("etc", "passwd"), path.join(coversDir, "..", "x.jpg"), coversDir + "-evil/a.jpg"]) {
      const d = makeDeps()
      expect(readCoverPixels(p, d)).toBeNull()
      expect(d.fs.existsSync).not.toHaveBeenCalled()
    }
  })

  it("returns null for non-string input", () => {
    expect(readCoverPixels(undefined, makeDeps())).toBeNull()
    expect(readCoverPixels(null, makeDeps())).toBeNull()
  })

  it("returns null for a missing file", () => {
    expect(readCoverPixels(inside, makeDeps({ exists: false }))).toBeNull()
  })

  it("returns null for an empty (undecodable) image", () => {
    expect(readCoverPixels(inside, makeDeps({ empty: true }))).toBeNull()
  })

  it("returns null when loading throws", () => {
    expect(readCoverPixels(inside, makeDeps({ throwOnLoad: true }))).toBeNull()
  })
})
