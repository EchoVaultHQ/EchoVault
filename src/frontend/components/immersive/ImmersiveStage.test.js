import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import { usePlayerStore } from "../../store/player.js"
import { setMotionArtEnabled } from "../../utils/motionArtPref.js"
import ImmersiveStage from "./ImmersiveStage.vue"

const track = (over = {}) => ({
  title: "T", artist: "A", album: "Al", file_path: "/a.flac", coverDataUrl: "echovault:///c.jpg", ...over,
})
let play, pause, player, wrapper

async function mountStage(current = track()) {
  player.currentTrack = current
  player.isPlaying = true
  wrapper = mountWithPlugins(ImmersiveStage)
  await flushPromises()
  return wrapper
}
const video = () => wrapper.find("video.stage-video")

describe("ImmersiveStage.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.motion
    setActivePinia(createPinia())
    player = usePlayerStore()
    play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue()
    pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {})
    window.api.apple = { motionArt: vi.fn(() => Promise.resolve({ video: "https://mvod.itunes.apple.com/v.m3u8" })) }
    setMotionArtEnabled(true)
  })
  afterEach(() => {
    wrapper?.unmount()
    vi.restoreAllMocks()
  })

  it("asks Apple for nothing when the setting is off", async () => {
    setMotionArtEnabled(false)
    await mountStage()
    expect(window.api.apple.motionArt).not.toHaveBeenCalled()
    expect(wrapper.find("img.stage-still").attributes("src")).toBe("echovault:///c.jpg")
    expect(video().exists()).toBe(false)
  })

  it("plays the album's video when there is one", async () => {
    await mountStage()
    expect(window.api.apple.motionArt).toHaveBeenCalledExactlyOnceWith({ catalogId: undefined, album: "Al", artist: "A" })
    expect(video().attributes("src")).toBe("https://mvod.itunes.apple.com/v.m3u8")
    expect(video().attributes("crossorigin")).toBe("anonymous") // without it an http page cannot play Apple's HLS
  })

  it("sends the catalogue id for Apple Music tracks only", async () => {
    await mountStage(track({ source: "apple", apple_id: "i.x", catalog_id: "55" }))
    expect(window.api.apple.motionArt).toHaveBeenCalledWith({ catalogId: "55", album: "Al", artist: "A" })
  })

  it("does not ask without an album or a catalogue id", async () => {
    await mountStage(track({ album: "" }))
    expect(window.api.apple.motionArt).not.toHaveBeenCalled()
  })

  it("never shows a late answer for the previous track", async () => {
    let resolveA
    window.api.apple.motionArt = vi.fn()
      .mockImplementationOnce(() => new Promise((r) => (resolveA = r)))
      .mockResolvedValue(null)
    await mountStage()
    player.currentTrack = track({ file_path: "/b.flac", album: "B" })
    await flushPromises()
    resolveA({ video: "https://mvod.itunes.apple.com/a.m3u8" })
    await flushPromises()
    expect(video().exists()).toBe(false)
  })

  it("keeps the still when the video errors or the lookup fails", async () => {
    await mountStage()
    await video().trigger("error")
    expect(video().exists()).toBe(false)
    expect(wrapper.find("img.stage-still").exists()).toBe(true)

    window.api.apple.motionArt = vi.fn().mockRejectedValue(new Error("offline"))
    player.currentTrack = track({ file_path: "/b.flac" })
    await flushPromises()
    expect(video().exists()).toBe(false)
    expect(wrapper.find("img.stage-still").exists()).toBe(true)
  })

  it("keeps the same video playing across one album's tracks", async () => {
    await mountStage()
    const element = video().element
    player.currentTrack = track({ file_path: "/b.flac" })
    await flushPromises()
    expect(video().element).toBe(element)
    expect(window.api.apple.motionArt).toHaveBeenCalledTimes(1)
    player.currentTrack = track({ file_path: "/c.flac", album: "Other" })
    await flushPromises()
    expect(window.api.apple.motionArt).toHaveBeenCalledTimes(2)
  })

  it("stays still under reduced motion", async () => {
    document.documentElement.dataset.motion = "reduced"
    await mountStage()
    expect(window.api.apple.motionArt).not.toHaveBeenCalled()
    expect(wrapper.find(".stage-still").classes()).not.toContain("drift")
  })

  it("fills with album colour when there is no cover", async () => {
    setMotionArtEnabled(false)
    await mountStage(track({ coverDataUrl: null }))
    expect(wrapper.find(".stage-field").exists()).toBe(true)
    expect(wrapper.find("img.stage-still").exists()).toBe(false)
  })

  it("pauses with playback and when the window is hidden", async () => {
    await mountStage()
    pause.mockClear()
    player.isPlaying = false
    await flushPromises()
    expect(pause).toHaveBeenCalledTimes(1)

    player.isPlaying = true
    await flushPromises()
    expect(play).toHaveBeenCalled()
    pause.mockClear()
    vi.spyOn(document, "hidden", "get").mockReturnValue(true)
    document.dispatchEvent(new Event("visibilitychange"))
    expect(pause).toHaveBeenCalledTimes(1)
  })
})
