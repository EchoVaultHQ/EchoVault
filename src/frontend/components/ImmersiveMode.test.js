import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import ImmersiveMode from "./ImmersiveMode.vue"

const synced = {
  text: "Line one\nLine two\nLine three",
  synchronized: true,
  timestamps: [
    { text: "Line one", startTime: 0, endTime: 10 },
    { text: "Line two", startTime: 10, endTime: 20 },
    { text: "Line three", startTime: 20, endTime: 30 },
  ],
}

let frames, player, wrapper
const escape = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
async function tick() {
  frames.shift()?.()
  await wrapper.vm.$nextTick()
}
const focused = () => wrapper.findAll(".lyric-line.dist-0").map((n) => n.text())

describe("ImmersiveMode.vue", () => {
  beforeEach(() => {
    frames = []
    vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb))
    vi.stubGlobal("cancelAnimationFrame", vi.fn())
    localStorage.clear()
    setActivePinia(createPinia())
    vi.clearAllMocks()
    player = usePlayerStore()
    player.currentTrack = { id: 1, title: "T", artist: "A", album: "Al", file_path: "/a.flac", isLiked: false }
  })
  afterEach(() => {
    wrapper?.unmount()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const mount = () => (wrapper = mountWithPlugins(ImmersiveMode))

  it("has no like button for a YouTube song", async () => {
    player.currentTrack = { title: "T", artist: "A", file_path: "youtube://abcdefghijk", source: "youtube" }
    mount()
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".immersive-queue, .chrome").exists()).toBe(true)
    expect(wrapper.find(".like-btn").exists()).toBe(false)
  })

  it("shows no lyric area and no apology when there are no lyrics", () => {
    mount()
    expect(wrapper.find(".lyrics").exists()).toBe(false)
    expect(wrapper.text()).not.toContain("No lyrics found")
  })

  it("follows synced lyrics, three lines at most", async () => {
    mount()
    player.lyrics = synced
    let now = 12
    player.getLiveTime = () => now
    await wrapper.vm.$nextTick()
    await tick()
    expect(focused()).toEqual(["Line two"])
    expect(wrapper.findAll(".lyric-line")).toHaveLength(3)
    now = 22
    await tick()
    expect(focused()).toEqual(["Line three"])
    player.lyrics = { ...synced }
    await wrapper.vm.$nextTick()
    expect(focused()).not.toContain("Line three")
  })

  it("keeps unsynced lyrics behind a toggle", async () => {
    mount()
    player.lyrics = { text: "First line\n\nSecond line", synchronized: false }
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".lyric-line").exists()).toBe(false)
    await wrapper.find(".lyrics-toggle").trigger("click")
    expect(wrapper.findAll(".lyric-line.plain").map((n) => n.text())).toEqual(["First line", "Second line"])
  })

  it("closes the queue on the first Escape and leaves on the second", async () => {
    mount()
    await wrapper.find('[data-action="queue"]').trigger("click")
    expect(wrapper.find(".immersive-queue").exists()).toBe(true)
    escape()
    await wrapper.vm.$nextTick()
    expect(wrapper.find(".immersive-queue").exists()).toBe(false)
    expect(wrapper.emitted("close-immersive-mode")).toBeFalsy()
    escape()
    expect(wrapper.emitted("close-immersive-mode")).toHaveLength(1)
  })

  it("ignores an Escape that a popover already used", () => {
    mount()
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
    event.preventDefault()
    window.dispatchEvent(event)
    expect(wrapper.emitted("close-immersive-mode")).toBeFalsy()
  })

  it("can close the queue from its own panel", async () => {
    mount()
    await wrapper.find('[data-action="queue"]').trigger("click")
    await wrapper.find(".immersive-queue .queue-close").trigger("click")
    expect(wrapper.find(".immersive-queue").exists()).toBe(false)
    expect(wrapper.emitted("close-immersive-mode")).toBeFalsy()
  })

  it("has a close button, and drops its listeners on unmount", async () => {
    mount()
    await wrapper.find(".immersive-close").trigger("click")
    const emitted = wrapper.emitted("close-immersive-mode")
    expect(emitted).toHaveLength(1)
    wrapper.unmount()
    wrapper = null
    escape()
    expect(emitted).toHaveLength(1)
    expect(cancelAnimationFrame).toHaveBeenCalled()
  })

  it("goes quiet when idle, but not while paused or with the queue open", async () => {
    vi.useFakeTimers()
    mount()
    player.isPlaying = true
    vi.advanceTimersByTime(3000)
    await wrapper.vm.$nextTick()
    expect(wrapper.classes()).toContain("is-idle")
    player.isPlaying = false
    await wrapper.vm.$nextTick()
    expect(wrapper.classes()).not.toContain("is-idle")
    player.isPlaying = true
    await wrapper.find('[data-action="queue"]').trigger("click")
    expect(wrapper.classes()).not.toContain("is-idle")
  })

  it("shows the title, format badge and a working like button", async () => {
    mount()
    expect(wrapper.find(".now-playing").text()).toContain("T")
    expect(wrapper.find(".now-playing").text()).toContain("Al")
    expect(wrapper.find(".format-badge").exists()).toBe(true)
    const like = wrapper.find(".now-playing .like-btn")
    await like.trigger("click")
    await wrapper.vm.$nextTick()
    expect(window.api.toggleLike).toHaveBeenCalledWith(1, true)
    expect(wrapper.find(".like-btn").classes()).toContain("liked")
  })
})
