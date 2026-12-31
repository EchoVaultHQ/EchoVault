import { describe, it, expect, beforeEach, vi } from "vitest"
import { reactive, nextTick } from "vue"
import { bindMediaSession } from "./mediaSession.js"

describe("bindMediaSession", () => {
  let handlers, session, player

  beforeEach(() => {
    handlers = {}
    session = {
      metadata: null,
      playbackState: "none",
      setActionHandler: vi.fn((name, fn) => (handlers[name] = fn)),
    }
    vi.stubGlobal("MediaMetadata", class { constructor(data) { Object.assign(this, data) } })
    player = reactive({
      currentTrack: {},
      isPlaying: false,
      togglePlay: vi.fn(),
      playNext: vi.fn(),
      playPrevious: vi.fn(),
      seekTo: vi.fn(),
    })
    bindMediaSession(player, session)
  })

  it("publishes the current song and playback state", async () => {
    player.currentTrack = { title: "Hey", artist: "A", album: "B" }
    player.isPlaying = true
    await nextTick()
    expect(session.metadata).toMatchObject({ title: "Hey", artist: "A", album: "B" })
    expect(session.playbackState).toBe("playing")
    player.isPlaying = false
    await nextTick()
    expect(session.playbackState).toBe("paused")
  })

  it("adds artwork: web covers as is, files as a data URL", async () => {
    window.api.getCoverDataUrl = vi.fn().mockResolvedValue("data:image/jpeg;base64,AA")
    player.currentTrack = { title: "Web", cover: "https://x/a.jpg" }
    await vi.waitFor(() => expect(session.metadata.artwork).toEqual([{ src: "https://x/a.jpg" }]))
    player.currentTrack = { title: "File", cover: "/covers/a.jpg" }
    await vi.waitFor(() => expect(session.metadata.artwork[0].src).toBe("data:image/jpeg;base64,AA"))
    expect(window.api.getCoverDataUrl).toHaveBeenCalledWith("/covers/a.jpg")
  })

  it("routes the keys to the player", () => {
    handlers.nexttrack()
    handlers.previoustrack()
    handlers.seekto({ seekTime: 42 })
    expect(player.playNext).toHaveBeenCalled()
    expect(player.playPrevious).toHaveBeenCalled()
    expect(player.seekTo).toHaveBeenCalledWith(42)
  })

  it("play only resumes and pause only pauses", () => {
    handlers.pause()
    expect(player.togglePlay).not.toHaveBeenCalled()
    handlers.play()
    expect(player.togglePlay).toHaveBeenCalledTimes(1)
    player.isPlaying = true
    handlers.play()
    expect(player.togglePlay).toHaveBeenCalledTimes(1)
    handlers.pause()
    expect(player.togglePlay).toHaveBeenCalledTimes(2)
  })
})
