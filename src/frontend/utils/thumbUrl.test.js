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
