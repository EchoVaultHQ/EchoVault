import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlaylistPickerStore } from "./playlistPicker.js"

describe("usePlaylistPickerStore", () => {
  beforeEach(() => setActivePinia(createPinia()))

  it("starts closed", () => {
    const s = usePlaylistPickerStore()
    expect(s.isOpen).toBe(false)
    expect(s.track).toBe(null)
  })

  it("show(track) opens for that track and close() resets", () => {
    const s = usePlaylistPickerStore()
    const t = { id: 1, title: "x" }
    s.show(t)
    expect(s.isOpen).toBe(true)
    expect(s.track).toEqual(t)
    s.close()
    expect(s.isOpen).toBe(false)
    expect(s.track).toBe(null)
  })

  it("ignores show() without a track", () => {
    const s = usePlaylistPickerStore()
    s.show(null)
    expect(s.isOpen).toBe(false)
  })

  it("show([tracks]) opens for several songs, exposing the first as track", () => {
    const s = usePlaylistPickerStore()
    s.show([{ id: 1 }, { id: 2 }, { id: 3 }])
    expect(s.isOpen).toBe(true)
    expect(s.count).toBe(3)
    expect(s.track).toEqual({ id: 1 })
    s.close()
    expect(s.count).toBe(0)
  })

  it("ignores an empty array", () => {
    const s = usePlaylistPickerStore()
    s.show([])
    expect(s.isOpen).toBe(false)
  })
})
