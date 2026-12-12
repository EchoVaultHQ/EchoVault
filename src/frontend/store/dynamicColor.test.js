import "./player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"

vi.mock("../utils/palette.js", async (orig) => ({
  ...(await orig()),
  extractPalette: vi.fn(),
}))

import { extractPalette } from "../utils/palette.js"
import { usePlayerStore } from "./player.js"
import { useDynamicColorStore } from "./dynamicColor.js"

const VARS = [
  "--album-accent",
  "--album-accent-contrast",
  "--album-s0",
  "--album-s1",
  "--album-s2",
  "--album-s3",
]
const red = { vibrant: { r: 220, g: 30, b: 30 }, muted: { r: 150, g: 70, b: 70 }, dark: { r: 40, g: 10, b: 10 }, avg: { r: 120, g: 60, b: 60 } }
const blue = { vibrant: { r: 30, g: 60, b: 220 }, muted: { r: 70, g: 90, b: 150 }, dark: { r: 10, g: 10, b: 40 }, avg: { r: 60, g: 70, b: 120 } }
const root = () => document.documentElement.style

function deferred() {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

describe("useDynamicColorStore", () => {
  beforeEach(() => {
    localStorage.clear()
    for (const v of VARS) root().removeProperty(v)
    extractPalette.mockReset()
    setActivePinia(createPinia())
  })

  it("writes all album variables when a cover palette arrives", async () => {
    extractPalette.mockResolvedValue(red)
    const player = usePlayerStore()
    const store = useDynamicColorStore()
    player.currentTrack = { cover: "/covers/a.jpg" }
    await flushPromises()
    for (const v of VARS) expect(root().getPropertyValue(v)).toMatch(/^rgb\(/)
    expect(store.palette).toEqual(red)
  })

  it("removes the variables when the palette is null", async () => {
    extractPalette.mockResolvedValueOnce(red).mockResolvedValueOnce(null)
    const player = usePlayerStore()
    useDynamicColorStore()
    player.currentTrack = { cover: "/covers/a.jpg" }
    await flushPromises()
    player.currentTrack = { cover: "/covers/b.jpg" }
    await flushPromises()
    for (const v of VARS) expect(root().getPropertyValue(v)).toBe("")
  })

  it("removes the variables when the track has no cover", async () => {
    extractPalette.mockResolvedValue(red)
    const player = usePlayerStore()
    const store = useDynamicColorStore()
    player.currentTrack = { cover: "/covers/a.jpg" }
    await flushPromises()
    player.currentTrack = { title: "no cover" }
    await flushPromises()
    for (const v of VARS) expect(root().getPropertyValue(v)).toBe("")
    expect(store.palette).toBeNull()
  })

  it("discards a stale extraction that resolves after a newer one", async () => {
    const slowA = deferred()
    extractPalette.mockImplementation((p) => (p === "/a" ? slowA.promise : Promise.resolve(blue)))
    const player = usePlayerStore()
    const store = useDynamicColorStore()
    player.currentTrack = { cover: "/a" }
    await flushPromises()
    player.currentTrack = { cover: "/b" }
    await flushPromises()
    slowA.resolve(red)
    await flushPromises()
    expect(store.palette).toEqual(blue)
  })

  it("ambient defaults on, persists, and restores", () => {
    const store = useDynamicColorStore()
    expect(store.ambientEnabled).toBe(true)
    store.setAmbient(false)
    expect(localStorage.getItem("ambient")).toBe("0")
    setActivePinia(createPinia())
    expect(useDynamicColorStore().ambientEnabled).toBe(false)
  })
})
