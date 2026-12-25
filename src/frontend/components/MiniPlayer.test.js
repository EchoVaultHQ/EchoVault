import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../test-helpers.js"
import { usePlayerStore } from "../store/player.js"
import { isMiniPlayerActive } from "../utils/miniPlayerState.js"
import MiniPlayer from "./MiniPlayer.vue"

let player, wrapper, frames
const track = { id: 7, title: "Hymn", artist: "Coldplay", album: "Ghost Stories", file_path: "/a.flac", coverDataUrl: "data:,c", isLiked: false }
const find = (s) => wrapper.find(s)
const click = (s) => find(s).trigger("click")
const action = (name) => click(`[data-action="${name}"]`)
const escape = async () => {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
  await wrapper.vm.$nextTick()
}

async function mountMini() {
  vi.stubGlobal("innerWidth", 350) // else the size check leaves mini mode
  vi.stubGlobal("innerHeight", 160)
  isMiniPlayerActive.value = true
  wrapper = mountWithPlugins(MiniPlayer)
  await flushPromises()
}

describe("MiniPlayer.vue", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.api.setMiniExpanded = vi.fn()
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
  })

  it("renders nothing when mini mode is off", () => {
    wrapper = mountWithPlugins(MiniPlayer)
    expect(find(".mini-player-overlay").exists()).toBe(false)
  })

  it("shows the cover, as picture and backdrop, with title and artist", async () => {
    await mountMini()
    expect(find(".mini-art").attributes("src")).toBe("data:,c")
    expect(find(".mini-backdrop").attributes("src")).toBe("data:,c")
    expect(find(".track-title").text()).toBe("Hymn")
    expect(find(".track-subtitle").text()).toBe("Coldplay — Ghost Stories")
  })

  it("has no like button for a YouTube song", async () => {
    player.currentTrack = { file_path: "youtube://abcdefghijk", source: "youtube", title: "a" }
    await mountMini()
    await action("more")
    expect(find(".tray").exists()).toBe(true)
    expect(find('[data-action="like"]').exists()).toBe(false)
  })

  it("counts the remaining time down", async () => {
    player.duration = 207
    player.currentTime = 20
    await mountMini()
    expect(find(".time-remaining").text()).toBe("-3:07")
  })

  it("expand leaves mini mode", async () => {
    await mountMini()
    await click(".expand-btn")
    expect(isMiniPlayerActive.value).toBe(false)
  })

  it("swaps the transport for a volume slider", async () => {
    const set = vi.spyOn(player, "setVolume")
    await mountMini()
    expect(find("input[type=range]").exists()).toBe(false)
    await action("volume")
    expect(find('[data-action="play"]').exists()).toBe(false)
    await find("input[type=range]").setValue("30")
    expect(set).toHaveBeenLastCalledWith(0.3)
    await escape()
    expect(find('[data-action="play"]').exists()).toBe(true)
  })

  it("keeps like, shuffle and repeat behind the options button", async () => {
    const shuffle = vi.spyOn(player, "toggleShuffle").mockImplementation(() => {})
    const repeat = vi.spyOn(player, "toggleRepeat").mockImplementation(() => {})
    await mountMini()
    await action("more")
    await action("shuffle")
    await action("repeat")
    await action("like")
    await flushPromises()
    expect(shuffle).toHaveBeenCalled()
    expect(repeat).toHaveBeenCalled()
    expect(window.api.toggleLike).toHaveBeenCalledWith(7, true)
    await action("more")
    expect(find('[data-action="shuffle"]').exists()).toBe(false)
  })

  it("grows the window for the queue, clears it, and shrinks on close", async () => {
    const clear = vi.spyOn(player, "clearQueue").mockImplementation(() => {})
    await mountMini()
    expect(window.api.setMiniExpanded).toHaveBeenLastCalledWith(false)
    await action("queue")
    expect(window.api.setMiniExpanded).toHaveBeenLastCalledWith(true)
    await click(".queue-clear")
    expect(clear).toHaveBeenCalled()
    await escape()
    expect(find(".mini-panel").exists()).toBe(false)
    expect(window.api.setMiniExpanded).toHaveBeenLastCalledWith(false)
    expect(isMiniPlayerActive.value).toBe(true)
  })

  it("shows synced lyrics around the current line", async () => {
    player.lyrics = {
      text: "one\ntwo",
      synchronized: true,
      timestamps: [{ startTime: 0, endTime: 5, text: "one" }, { startTime: 5, endTime: 9, text: "two" }],
    }
    vi.spyOn(player, "getLiveTime").mockReturnValue(6)
    await mountMini()
    await action("lyrics")
    frames.splice(0).forEach((cb) => cb())
    await wrapper.vm.$nextTick()
    expect(find(".lyric-line.dist-0").text()).toBe("two")
    await action("lyrics")
    expect(find(".mini-panel").exists()).toBe(false)
  })

  it("lists unsynced lyrics, and disables the button when there are none", async () => {
    await mountMini()
    expect(find('[data-action="lyrics"]').attributes("disabled")).toBeDefined()
    player.lyrics = { text: "first\nsecond", synchronized: false }
    await wrapper.vm.$nextTick()
    await action("lyrics")
    expect(wrapper.findAll(".lyric-line")).toHaveLength(2)
    player.lyrics = null // next song has none: the panel goes, the window shrinks
    await wrapper.vm.$nextTick()
    expect(find(".mini-panel").exists()).toBe(false)
  })
})
