import { describe, it, expect, beforeEach } from "vitest"
import { isOnlineLyricsEnabled, setOnlineLyricsEnabled } from "./lyricsOnline.js"

describe("lyricsOnline", () => {
  beforeEach(() => localStorage.clear())

  it("is off until the user opts in", () => {
    expect(isOnlineLyricsEnabled()).toBe(false)
  })

  it("stays on after being turned on, and off again", () => {
    setOnlineLyricsEnabled(true)
    expect(isOnlineLyricsEnabled()).toBe(true)
    setOnlineLyricsEnabled(false)
    expect(isOnlineLyricsEnabled()).toBe(false)
  })

  it("reads an old stored 'false' as off", () => {
    localStorage.setItem("fetchLyricsOnline", "false")
    expect(isOnlineLyricsEnabled()).toBe(false)
  })
})
