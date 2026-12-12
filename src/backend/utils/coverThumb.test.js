import { describe, it, expect, vi } from "vitest"
import path from "node:path"
import { ALLOWED_WIDTHS, snapWidth, parseCoverRequest, getThumbPath } from "./coverThumb.js"

describe("snapWidth", () => {
  it("rounds up to the next allowed width", () => {
    expect(snapWidth(100)).toBe(128)
    expect(snapWidth(64)).toBe(64)
    expect(snapWidth(1)).toBe(64)
    expect(snapWidth(512)).toBe(512)
    expect(ALLOWED_WIDTHS).toEqual([64, 96, 128, 192, 256, 384, 512])
  })

  it("rejects out-of-range and non-numeric input", () => {
    for (const bad of [513, 99999, 0, -5, NaN, "abc", undefined, null, Infinity]) {
      expect(snapWidth(bad)).toBeNull()
    }
  })
})

describe("parseCoverRequest", () => {
  it("splits off the query and decodes the path", () => {
    const { filePath, width } = parseCoverRequest("echovault://c/m/a%20b.jpg?w=200")
    expect(filePath).toMatch(/a b\.jpg$/)
    expect(width).toBe(256)
  })

  it("applies the WSL drive fixup", () => {
    expect(parseCoverRequest("echovault://c/Users/x/a.jpg").filePath).toMatch(/^C:/)
  })

  it("has no width without a query or with a bad one", () => {
    expect(parseCoverRequest("echovault://c/a.jpg").width).toBeNull()
    expect(parseCoverRequest("echovault://c/a.jpg?w=abc").width).toBeNull()
    expect(parseCoverRequest("echovault://c/a.jpg?w=99999").width).toBeNull()
  })
})

function makeDeps({ imgWidth = 1000, empty = false, mtimeMs = 1 } = {}) {
  const files = new Map()
  const fs = {
    statSync: vi.fn(() => ({ mtimeMs })),
    existsSync: vi.fn((p) => files.has(p)),
    readFileSync: vi.fn(() => Buffer.from("img")),
    mkdirSync: vi.fn(),
    writeFileSync: vi.fn((p, d) => files.set(p, d)),
    renameSync: vi.fn((a, b) => {
      files.set(b, files.get(a))
      files.delete(a)
    }),
  }
  const resized = { toJPEG: vi.fn(() => Buffer.from("jpeg")) }
  const image = {
    isEmpty: () => empty,
    getSize: () => ({ width: imgWidth, height: imgWidth }),
    resize: vi.fn(() => resized),
  }
  const nativeImage = { createFromBuffer: vi.fn(() => image) }
  return { fs, nativeImage, image, resized, files, cacheDir: path.join("cache", "thumbs") }
}

describe("getThumbPath", () => {
  it("resizes a large image into the cache dir", async () => {
    const d = makeDeps()
    const out = await getThumbPath("/covers/a.jpg", 256, d)
    expect(d.image.resize).toHaveBeenCalledWith(expect.objectContaining({ width: 256 }))
    expect(d.resized.toJPEG).toHaveBeenCalledWith(82)
    expect(out.endsWith("-256.jpg")).toBe(true)
    expect(path.dirname(out)).toBe(d.cacheDir)
    expect(d.files.has(out)).toBe(true)
  })

  it("serves from the cache on the second call", async () => {
    const d = makeDeps()
    await getThumbPath("/covers/a.jpg", 256, d)
    await getThumbPath("/covers/a.jpg", 256, d)
    expect(d.nativeImage.createFromBuffer).toHaveBeenCalledTimes(1)
  })

  it("does not upscale: smaller images are served as the original", async () => {
    const d = makeDeps({ imgWidth: 200 })
    expect(await getThumbPath("/covers/small.jpg", 256, d)).toBe("/covers/small.jpg")
    expect(d.fs.writeFileSync).not.toHaveBeenCalled()
  })

  it("falls back to the original for an undecodable image", async () => {
    const d = makeDeps({ empty: true })
    expect(await getThumbPath("/covers/bad.jpg", 256, d)).toBe("/covers/bad.jpg")
  })

  it("never throws: read errors fall back to the original", async () => {
    const d = makeDeps()
    d.fs.readFileSync.mockImplementation(() => {
      throw new Error("EIO")
    })
    expect(await getThumbPath("/covers/x.jpg", 256, d)).toBe("/covers/x.jpg")
  })

  it("a changed mtime produces a different cache file", async () => {
    const a = await getThumbPath("/covers/a.jpg", 256, makeDeps({ mtimeMs: 1 }))
    const b = await getThumbPath("/covers/a.jpg", 256, makeDeps({ mtimeMs: 2 }))
    expect(a).not.toBe(b)
  })
})
