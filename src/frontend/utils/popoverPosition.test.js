import { describe, it, expect } from "vitest"
import { clampCenter } from "./popoverPosition.js"

describe("clampCenter", () => {
  it("leaves a panel that already fits where the anchor puts it", () => {
    expect(clampCenter(500, 200, 1000)).toBe(500)
  })

  it("pulls a panel back in when it would run off the right edge", () => {
    // 200 wide, centred at 950 would end at 1050 in a 1000 window
    expect(clampCenter(950, 200, 1000)).toBe(1000 - 100 - 8)
  })

  it("pulls a panel back in when it would run off the left edge", () => {
    expect(clampCenter(20, 200, 1000)).toBe(100 + 8)
  })

  it("keeps the margin from the edge, not just inside it", () => {
    const c = clampCenter(2000, 240, 545) // the narrow window from the bug report
    expect(c + 240 / 2).toBeLessThanOrEqual(545 - 8)
    expect(c - 240 / 2).toBeGreaterThanOrEqual(8)
  })

  it("centres a panel that is wider than the window", () => {
    expect(clampCenter(100, 800, 500)).toBe(250)
  })

  it("handles a panel that has no measured width yet", () => {
    expect(clampCenter(300, 0, 1000)).toBe(300)
    expect(clampCenter(-50, 0, 1000)).toBe(8)
  })
})
