import { describe, it, expect } from "vitest"
import { normalizeArtistName } from "./artistName.js"

describe("normalizeArtistName", () => {
  it("treats case, dots and spacing variants as the same artist", () => {
    const key = normalizeArtistName("A. R. Rahman")
    expect(normalizeArtistName("A.R. Rahman")).toBe(key)
    expect(normalizeArtistName("a r  rahman")).toBe(key)
    expect(normalizeArtistName("  A.R.  RAHMAN ")).toBe(key)
  })

  it("keeps different artists and collaboration strings apart", () => {
    expect(normalizeArtistName("Afrojack")).not.toBe(normalizeArtistName("Afrojack, Wrabel"))
    expect(normalizeArtistName("Nina")).not.toBe(normalizeArtistName("Nina Simone"))
  })

  it("is safe on empty input", () => {
    expect(normalizeArtistName(null)).toBe("")
    expect(normalizeArtistName(undefined)).toBe("")
  })
})
