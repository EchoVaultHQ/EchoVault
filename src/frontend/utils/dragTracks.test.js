import { describe, it, expect } from "vitest"
import { moveIds } from "./dragTracks.js"

describe("moveIds", () => {
  it("drops below when dragging down and above when dragging up", () => {
    expect(moveIds([1, 2, 3, 4], [1], 3)).toEqual([2, 3, 1, 4])
    expect(moveIds([1, 2, 3, 4], [4], 2)).toEqual([1, 4, 2, 3])
  })

  it("keeps a selection together and ignores a drop onto itself", () => {
    expect(moveIds([1, 2, 3, 4], [1, 3], 4)).toEqual([2, 4, 1, 3])
    expect(moveIds([1, 2, 3], [2], 2)).toEqual([1, 2, 3])
  })
})
