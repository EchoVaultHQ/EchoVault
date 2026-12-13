import { describe, it, expect } from "vitest"
import { formatEta } from "./etaFormat.js"

describe("formatEta", () => {
  it("formats minutes and hours", () => {
    expect(formatEta(185)).toBe("3:05")
    expect(formatEta(3725)).toBe("1:02:05")
    expect(formatEta(11052)).toBe("3:04:12")
  })
  it("is safe for missing and negative values", () => {
    expect(formatEta(null)).toBe("")
    expect(formatEta(undefined)).toBe("")
    expect(formatEta(-5)).toBe("0:00")
  })
})
