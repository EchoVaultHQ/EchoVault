import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../test-helpers.js"
import { useLayoutStore } from "../store/layout.js"
import { usePlayerStore } from "../store/player.js"
import RightPanel from "./RightPanel.vue"
import NowPlayingPanel from "./NowPlayingPanel.vue"

const stubs = {
  QueueSidebar: { name: "QueueSidebar", template: '<div class="queue-stub" />' },
  LyricsPanel: { name: "LyricsPanel", template: '<div class="lyrics-stub" />' },
  NowPlayingPanel: { name: "NowPlayingPanel", template: '<div class="now-stub" />' },
  teleport: true,
}

function mountPanel() {
  return mountWithPlugins(RightPanel, { global: { stubs } })
}

describe("RightPanel.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it("renders nothing when no panel is open", () => {
    expect(mountPanel().find(".right-panel").exists()).toBe(false)
  })

  it("shows only the queue when the queue panel is open", async () => {
    const layout = useLayoutStore()
    const w = mountPanel()
    layout.setPanel("queue")
    await w.vm.$nextTick()
    expect(w.find(".queue-stub").exists()).toBe(true)
    expect(w.find(".lyrics-stub").exists()).toBe(false)
    expect(w.find(".now-stub").exists()).toBe(false)
    const selected = w.findAll('[role="tab"]').filter((t) => t.attributes("aria-selected") === "true")
    expect(selected).toHaveLength(1)
    expect(selected[0].text()).toBe("Queue")
  })

  it("clicking the lyrics tab opens lyrics and drives player.showLyricsPanel", async () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    const w = mountPanel()
    layout.setPanel("queue")
    await w.vm.$nextTick()
    await w.findAll('[role="tab"]')[2].trigger("click")
    expect(layout.panel).toBe("lyrics")
    expect(player.showLyricsPanel).toBe(true)
    expect(w.find(".lyrics-stub").exists()).toBe(true)
    expect(w.find(".queue-stub").exists()).toBe(false)
  })

  it("reflects player.toggleLyricsPanel() called externally", async () => {
    const layout = useLayoutStore()
    const player = usePlayerStore()
    const w = mountPanel()
    layout.setPanel("queue")
    player.toggleLyricsPanel()
    await w.vm.$nextTick()
    expect(w.find(".lyrics-stub").exists()).toBe(true)
  })

  it("the close button closes the panel", async () => {
    const layout = useLayoutStore()
    const w = mountPanel()
    layout.setPanel("now")
    await w.vm.$nextTick()
    await w.find(".panel-close").trigger("click")
    expect(layout.panel).toBeNull()
    expect(w.find(".right-panel").exists()).toBe(false)
  })
})

describe("NowPlayingPanel.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  function track(n) {
    return { id: n, file_path: `/t${n}.flac`, title: `Song ${n}`, artist: `Artist ${n}`, coverDataUrl: null }
  }

  it("shows the current track and exactly three up-next rows", () => {
    const player = usePlayerStore()
    player.queue = [1, 2, 3, 4, 5].map(track)
    player.currentIndex = 0
    player.currentTrack = player.queue[0]
    const w = mountWithPlugins(NowPlayingPanel, { global: { stubs: { teleport: true } } })
    expect(w.find(".np-title").text()).toBe("Song 1")
    const rows = w.findAll(".up-next-row")
    expect(rows).toHaveLength(3)
    expect(rows[0].text()).toContain("Song 2")
  })

  it("clicking an up-next row plays that track from the queue", async () => {
    const player = usePlayerStore()
    player.queue = [1, 2, 3].map(track)
    player.currentIndex = 0
    player.currentTrack = player.queue[0]
    const fromQueue = vi.spyOn(player, "playFromQueue").mockImplementation(() => {})
    vi.spyOn(player, "setTrack").mockResolvedValue()
    const w = mountWithPlugins(NowPlayingPanel, { global: { stubs: { teleport: true } } })
    await w.findAll(".up-next-row")[0].trigger("click")
    expect(fromQueue).toHaveBeenCalledWith(player.queue[1])
  })

  it("shows the empty hint when nothing is queued after the current track", () => {
    const player = usePlayerStore()
    player.queue = [track(1)]
    player.currentIndex = 0
    player.currentTrack = player.queue[0]
    const w = mountWithPlugins(NowPlayingPanel, { global: { stubs: { teleport: true } } })
    expect(w.findAll(".up-next-row")).toHaveLength(0)
    expect(w.text()).toContain("Nothing queued")
  })

  it("renders without a current track", () => {
    const w = mountWithPlugins(NowPlayingPanel, { global: { stubs: { teleport: true } } })
    expect(w.find(".np-title").exists()).toBe(true)
  })
})
