import { describe, it, expect } from "vitest"
import { thumbUrl } from "./thumbUrl.js"

describe("thumbUrl", () => {
  it("adds a width query to echovault cover URLs", () => {
    expect(thumbUrl("echovault:///a.jpg", 96)).toBe("echovault:///a.jpg?w=96")
  })

  it("leaves non-echovault URLs alone", () => {
    expect(thumbUrl("data:image/png;base64,xx", 96)).toBe("data:image/png;base64,xx")
    expect(thumbUrl("blob:abc", 96)).toBe("blob:abc")
    expect(thumbUrl("https://x/y.jpg", 96)).toBe("https://x/y.jpg")
  })

  it("does not double-append when a query already exists", () => {
    expect(thumbUrl("echovault:///a.jpg?w=64", 96)).toBe("echovault:///a.jpg?w=64")
  })

  it("returns an empty string for falsy input", () => {
    expect(thumbUrl(null, 96)).toBe("")
    expect(thumbUrl(undefined, 96)).toBe("")
    expect(thumbUrl("", 96)).toBe("")
  })
})

import { onThumbError } from "./thumbUrl.js"

describe("onThumbError", () => {
  function fakeImg(src) {
    const img = document.createElement("img")
    img.setAttribute("src", src)
    return img
  }

  it("retries once with the full image when a thumbnail fails", () => {
    const img = fakeImg("echovault:///a.jpg?w=96")
    onThumbError({ target: img })
    expect(img.getAttribute("src")).toBe("echovault:///a.jpg")
  })

  it("does not loop if the full image also fails", () => {
    const img = fakeImg("echovault:///a.jpg?w=96")
    onThumbError({ target: img })
    onThumbError({ target: img })
    expect(img.getAttribute("src")).toBe("echovault:///a.jpg")
  })

  it("ignores images that were not thumbnails", () => {
    const img = fakeImg("echovault:///a.jpg")
    onThumbError({ target: img })
    expect(img.getAttribute("src")).toBe("echovault:///a.jpg")
  })
})
