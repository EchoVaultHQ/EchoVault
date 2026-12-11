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

  it("starts with no panel and an expanded sidebar", () => {
    const layout = useLayoutStore()
    expect(layout.panel).toBeNull()
    expect(layout.sidebarExpanded).toBe(true)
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

  it("toggleSidebar flips and persists", () => {
    const layout = useLayoutStore()
    layout.toggleSidebar()
    expect(layout.sidebarExpanded).toBe(false)
    expect(localStorage.getItem("sidebarExpanded")).toBe("0")
    layout.toggleSidebar()
    expect(localStorage.getItem("sidebarExpanded")).toBe("1")
  })

  it("restores a collapsed sidebar and ignores garbage", () => {
    localStorage.setItem("sidebarExpanded", "0")
    expect(useLayoutStore().sidebarExpanded).toBe(false)
    setActivePinia(createPinia())
    localStorage.setItem("sidebarExpanded", "garbage")
    expect(useLayoutStore().sidebarExpanded).toBe(true)
  })
})
