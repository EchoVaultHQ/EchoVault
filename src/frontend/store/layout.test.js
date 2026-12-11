import "./player.audio-mocks.js"
import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useLayoutStore } from "./layout.js"
import { usePlayerStore } from "./player.js"

describe("useLayoutStore", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("starts with no panel open", () => {
    const layout = useLayoutStore()
    expect(layout.panel).toBeNull()
  })

  it("setPanel('queue') opens the queue and keeps lyrics closed", () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    layout.setPanel("queue")
    expect(layout.panel).toBe("queue")
    expect(player.showLyricsPanel).toBe(false)
  })

  it("setPanel('lyrics') drives player.showLyricsPanel", () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    layout.setPanel("lyrics")
    expect(layout.panel).toBe("lyrics")
    expect(player.showLyricsPanel).toBe(true)
  })

  it("only one panel is ever shown when switching", () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    layout.setPanel("queue")
    layout.setPanel("lyrics")
    expect(layout.panel).toBe("lyrics")
    layout.setPanel("queue")
    expect(layout.panel).toBe("queue")
    expect(player.showLyricsPanel).toBe(false)
  })

  it("reflects player.toggleLyricsPanel() called directly", () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    layout.setPanel("queue")
    player.toggleLyricsPanel()
    expect(layout.panel).toBe("lyrics")
    player.toggleLyricsPanel()
    expect(layout.panel).toBe("queue")
  })

  it("togglePanel closes the panel when it is already open", () => {
    const layout = useLayoutStore()
    layout.togglePanel("queue")
    expect(layout.panel).toBe("queue")
    layout.togglePanel("queue")
    expect(layout.panel).toBeNull()
  })

  it("closePanel closes everything including lyrics", () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    layout.setPanel("lyrics")
    layout.closePanel()
    expect(layout.panel).toBeNull()
    expect(player.showLyricsPanel).toBe(false)
  })

  it("the library flyout starts closed and toggles, opens and closes", () => {
    const layout = useLayoutStore()
    expect(layout.libraryOpen).toBe(false)
    layout.toggleLibrary()
    expect(layout.libraryOpen).toBe(true)
    layout.toggleLibrary()
    expect(layout.libraryOpen).toBe(false)
    layout.toggleLibrary()
    layout.closeLibrary()
    expect(layout.libraryOpen).toBe(false)
  })
})
