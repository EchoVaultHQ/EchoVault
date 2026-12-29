import { describe, it, expect } from "vitest"
import { attachCoverUrl } from "./trackFormat.js"

describe("attachCoverUrl", () => {
  it("returns null coverDataUrl when the track has no cover", () => {
    expect(attachCoverUrl({ id: 1, cover: null })).toEqual({
      id: 1,
      cover: null,
      coverDataUrl: null,
    })
  })

  it("handles a nullish track", () => {
    expect(attachCoverUrl(null)).toEqual({ coverDataUrl: null })
  })

  it("builds an echovault:// url for an absolute cover path", () => {
    const result = attachCoverUrl({ id: 1, cover: "/covers/a.jpg" })
    expect(result.coverDataUrl).toBe("echovault:///covers/a.jpg")
  })

  it("builds an echovault:// url for a relative cover path", () => {
    const result = attachCoverUrl({ id: 1, cover: "covers/a.jpg" })
    expect(result.coverDataUrl).toBe("echovault:///covers/a.jpg")
  })
})
