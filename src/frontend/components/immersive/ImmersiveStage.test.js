import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mountWithPlugins } from "../../test-helpers.js"
import { usePlayerStore } from "../../store/player.js"
import { setMotionArtEnabled } from "../../utils/motionArtPref.js"
import ImmersiveStage from "./ImmersiveStage.vue"

const track = (over = {}) => ({
  title: "T", artist: "A", album: "Al", file_path: "/a.flac", coverDataUrl: "echovault:///c.jpg", ...over,
})
let play, pause, player, wrapper
// long enough for the skip debounce and the lookup to finish
const settle = () => vi.advanceTimersByTimeAsync(300)

async function mountStage(current = track()) {
  player.currentTrack = current
  player.isPlaying = true
  wrapper = mountWithPlugins(ImmersiveStage)
  await settle()
  return wrapper
}
const video = () => wrapper.find("video.stage-video")

describe("ImmersiveStage.vue", () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.motion
    setActivePinia(createPinia())
    player = usePlayerStore()
    vi.useFakeTimers()
    play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue()
    pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {})
    window.api.apple = { motionArt: vi.fn(() => Promise.resolve({ video: "https://mvod.itunes.apple.com/v.m3u8" })) }
    setMotionArtEnabled(true)
  })
  afterEach(() => {
    wrapper?.unmount()
    vi.restoreAllMocks()
    vi.useRealTimers()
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

  it("asks for tall art when the shape is tall", async () => {
    player.currentTrack = track()
    wrapper = mountWithPlugins(ImmersiveStage, { props: { shape: "tall" } })
    await settle()
    expect(window.api.apple.motionArt).toHaveBeenCalledWith({ catalogId: undefined, album: "Al", artist: "A", shape: "tall" })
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
    await settle()
    resolveA({ video: "https://mvod.itunes.apple.com/a.m3u8" })
    await settle()
    expect(video().exists()).toBe(false)
  })

  it("keeps the still when the video errors or the lookup fails", async () => {
    await mountStage()
    await video().trigger("error")
    expect(video().exists()).toBe(false)
    expect(wrapper.find("img.stage-still").exists()).toBe(true)

    window.api.apple.motionArt = vi.fn().mockRejectedValue(new Error("offline"))
    player.currentTrack = track({ file_path: "/b.flac" })
    await settle()
    expect(video().exists()).toBe(false)
    expect(wrapper.find("img.stage-still").exists()).toBe(true)
  })

  it("keeps the same video playing across one album's tracks", async () => {
    await mountStage()
    const element = video().element
    player.currentTrack = track({ file_path: "/b.flac" })
    await settle()
    expect(video().element).toBe(element)
    expect(window.api.apple.motionArt).toHaveBeenCalledTimes(1)
    player.currentTrack = track({ file_path: "/c.flac", album: "Other" })
    await settle()
    expect(window.api.apple.motionArt).toHaveBeenCalledTimes(2)
  })

  it("looks up only the track you stop on when skipping", async () => {
    player.currentTrack = track()
    wrapper = mountWithPlugins(ImmersiveStage)
    for (const album of ["B", "C", "D"]) {
      await vi.advanceTimersByTimeAsync(100)
      player.currentTrack = track({ file_path: `/${album}.flac`, album })
    }
    await settle()
    expect(window.api.apple.motionArt).toHaveBeenCalledExactlyOnceWith({ catalogId: undefined, album: "D", artist: "A" })
  })

  it("retries a video that errored, twice at most", async () => {
    await mountStage()
    for (let i = 0; i < 2; i++) {
      await video().trigger("error")
      expect(video().exists()).toBe(false)
      await vi.advanceTimersByTimeAsync(5000)
      expect(video().attributes("src")).toBe("https://mvod.itunes.apple.com/v.m3u8")
    }
    await video().trigger("error")
    await vi.advanceTimersByTimeAsync(60000)
    expect(video().exists()).toBe(false)
  })

  it("ignores a late error from the previous album's video", async () => {
    await mountStage()
    const old = video().element
    player.currentTrack = track({ file_path: "/b.flac", album: "B" })
    await settle()
    old.dispatchEvent(new Event("error"))
    await settle()
    expect(video().exists()).toBe(true)
    expect(video().element).not.toBe(old)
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
    await settle()
    expect(pause).toHaveBeenCalledTimes(1)

    player.isPlaying = true
    await settle()
    expect(play).toHaveBeenCalled()
    pause.mockClear()
    vi.spyOn(document, "hidden", "get").mockReturnValue(true)
    document.dispatchEvent(new Event("visibilitychange"))
    expect(pause).toHaveBeenCalledTimes(1)
  })
})
