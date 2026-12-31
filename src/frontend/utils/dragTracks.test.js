import { describe, it, expect } from "vitest"
import { moveIds, setDragChip } from "./dragTracks.js"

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

describe("setDragChip", () => {
  it("shows a small label instead of the row, and removes it again", async () => {
    let chip
    setDragChip({ setDragImage: (el) => (chip = el) }, "Song")
    expect(chip.textContent).toBe("Song")
    expect(chip.isConnected).toBe(true)
    await new Promise((done) => setTimeout(done))
    expect(chip.isConnected).toBe(false)
  })
})
