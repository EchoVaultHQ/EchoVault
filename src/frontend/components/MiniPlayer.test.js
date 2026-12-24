import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { isMiniPlayerActive } from "../utils/miniPlayerState.js"
import MiniPlayer from "./MiniPlayer.vue"

let player, wrapper, frames
const track = { id: 7, title: "Hymn", artist: "Coldplay", album: "Ghost Stories", file_path: "/a.flac", isLiked: false }
const synced = {
  text: "one\ntwo",
  synchronized: true,
  timestamps: [{ startTime: 0, endTime: 5, text: "one" }, { startTime: 5, endTime: 9, text: "two" }],
}
const find = (s) => wrapper.find(s)
const idle = () => find(".mini-player-overlay").classes().includes("is-idle")
const escape = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))

async function mountMini() {
  vi.stubGlobal("innerWidth", 350) // else the size check leaves mini mode
  vi.stubGlobal("innerHeight", 500)
  isMiniPlayerActive.value = true
  wrapper = mountWithPlugins(MiniPlayer)
  await flushPromises()
  return wrapper
}

describe("MiniPlayer.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    player = usePlayerStore()
    player.currentTrack = { ...track }
    frames = []
    vi.stubGlobal("requestAnimationFrame", vi.fn((cb) => frames.push(cb)))
    vi.stubGlobal("cancelAnimationFrame", vi.fn())
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    isMiniPlayerActive.value = false
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("renders nothing when mini mode is off", () => {
    wrapper = mountWithPlugins(MiniPlayer)
    expect(find(".mini-player-overlay").exists()).toBe(false)
  })

  it("shows the title and artist, with no format badge", async () => {
    await mountMini()
    expect(find(".track-title").text()).toBe("Hymn")
    expect(find(".track-subtitle").text()).toContain("Coldplay")
    expect(find(".format-badge").exists()).toBe(false)
  })

  it("has no volume, shuffle or repeat", async () => {
    await mountMini()
    for (const name of ["shuffle", "repeat", "mute"]) expect(find(`[data-action="${name}"]`).exists()).toBe(false)
    expect(find("input[type=range]").exists()).toBe(false)
  })

  it("likes the track, and expand leaves mini mode", async () => {
    await mountMini()
    await find(".like-btn").trigger("click")
    await flushPromises()
    expect(window.api.toggleLike).toHaveBeenCalledWith(7, true)
    await find(".expand-btn").trigger("click")
    expect(isMiniPlayerActive.value).toBe(false)
  })

  it("shows only the current synced line, with no toggle", async () => {
    player.lyrics = synced
    vi.spyOn(player, "getLiveTime").mockReturnValue(6)
    await mountMini()
    frames.splice(0).forEach((cb) => cb())
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll(".lyric-line").map((l) => l.text())).toEqual(["two"])
    expect(find(".lyrics-toggle").exists()).toBe(false)
  })

  it("keeps unsynced lyrics behind the mic button, and Escape puts them away", async () => {
    player.lyrics = { text: "first\nsecond", synchronized: false }
    await mountMini()
    expect(find(".lyric-line").exists()).toBe(false)
    await find(".lyrics-toggle").trigger("click")
    expect(wrapper.findAll(".lyric-line")).toHaveLength(2)
    escape()
    await wrapper.vm.$nextTick()
    expect(find(".lyric-line").exists()).toBe(false)
    expect(isMiniPlayerActive.value).toBe(true)
  })

  it("has no lyrics button when there are no lyrics", async () => {
    await mountMini()
    expect(find(".lyrics-toggle").exists()).toBe(false)
  })

  it("opens the queue, clears it, and closes by button or Escape", async () => {
    const clear = vi.spyOn(player, "clearQueue").mockImplementation(() => {})
    await mountMini()
    const open = () => find('[data-action="queue"]').trigger("click")
    await open()
    expect(find(".mini-queue").exists()).toBe(true)
    await find(".queue-clear").trigger("click")
    expect(clear).toHaveBeenCalledTimes(1)
    await find(".queue-close").trigger("click")
    expect(find(".mini-queue").exists()).toBe(false)
    await open()
    escape()
    await wrapper.vm.$nextTick()
    expect(find(".mini-queue").exists()).toBe(false)
    expect(isMiniPlayerActive.value).toBe(true)
  })

  it("takes what the queue covers out of tab order, and hands focus back", async () => {
    await mountMini()
    document.body.appendChild(wrapper.element) // focus needs an attached tree
    const hidden = () => [".drag-strip", ".foreground"].map((s) => find(s).attributes("inert") !== undefined)
    expect(hidden()).toEqual([false, false])
    await find('[data-action="queue"]').trigger("click")
    await flushPromises()
    expect(hidden()).toEqual([true, true])
    expect(document.activeElement).toBe(find(".queue-close").element)
    escape()
    await flushPromises()
    expect(hidden()).toEqual([false, false])
    expect(document.activeElement).toBe(find('[data-action="queue"]').element)
  })

  it("goes idle after 3s of playing, but not while paused or with a panel open", async () => {
    vi.useFakeTimers()
    await mountMini()
    await vi.advanceTimersByTimeAsync(3000)
    expect(idle()).toBe(false)
    player.isPlaying = true
    await wrapper.vm.$nextTick()
    expect(idle()).toBe(true)
    await find('[data-action="queue"]').trigger("click")
    expect(idle()).toBe(false)
  })

  it("releases its timers and listeners when mini mode ends", async () => {
    vi.useFakeTimers()
    const added = vi.spyOn(window, "addEventListener")
    const removed = vi.spyOn(window, "removeEventListener")
    await mountMini()
    await vi.advanceTimersByTimeAsync(1000) // past the window-size check
    // ours only: the test router adds listeners of its own
    const mine = added.mock.calls.filter(([name]) => ["keydown", "pointermove", "pointerdown", "wheel"].includes(name))
    expect(mine.length).toBeGreaterThan(0)
    isMiniPlayerActive.value = false
    await wrapper.vm.$nextTick()
    expect(find(".mini-player-overlay").exists()).toBe(false)
    for (const [name, listener] of mine) {
      expect(removed.mock.calls.some(([n, l]) => n === name && l === listener)).toBe(true)
    }
    expect(vi.getTimerCount()).toBe(0)
    added.mockRestore()
    removed.mockRestore()
  })
})
