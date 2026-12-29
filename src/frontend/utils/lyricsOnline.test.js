import { describe, it, expect, beforeEach } from "vitest"
import { isOnlineLyricsEnabled, setOnlineLyricsEnabled } from "./lyricsOnline.js"

describe("lyricsOnline", () => {
  beforeEach(() => localStorage.clear())

  it("is on until the user turns it off", () => {
    expect(isOnlineLyricsEnabled()).toBe(true)
  })

  it("remembers being turned off, and on again", () => {
    setOnlineLyricsEnabled(false)
    expect(isOnlineLyricsEnabled()).toBe(false)
    setOnlineLyricsEnabled(true)
    expect(isOnlineLyricsEnabled()).toBe(true)
  })

  it("reads a stored 'false' as off", () => {
    localStorage.setItem("fetchLyricsOnline", "false")
    expect(isOnlineLyricsEnabled()).toBe(false)
  })
})
