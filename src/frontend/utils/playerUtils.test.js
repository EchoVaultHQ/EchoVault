import { useLyricsSync } from "./playerUtils.js"
import { mount } from "@vue/test-utils"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { reactive, nextTick } from "vue"
import {
  formatTime,
  formatRemaining,
  getStarStyle,
  useVolumeControl,
  getVolumeIcon,
  useProgressBar,
  usePlaybackControls,
  useQueueManagement,
  useTrackLike,
} from "./playerUtils.js"

function fakePlayer(overrides = {}) {
  return reactive({
    volume: 0.5,
    duration: 200,
    currentTrack: {},
    queue: [],
    shuffleEnabled: false,
    shuffleOrder: [],
    hasNext: false,
    hasPrevious: false,
    setVolume: vi.fn(),
    toggleMute: vi.fn(),
    seekTo: vi.fn(),
    togglePlay: vi.fn(async () => {}),
    playPrevious: vi.fn(async () => {}),
    playNext: vi.fn(async () => {}),
    playFromQueue: vi.fn(),
    setTrack: vi.fn(async () => {}),
    removeFromQueue: vi.fn(),
    notifyLikedChange: vi.fn(),
    ...overrides,
  })
}

function fakeBarEvent(clientX, { left = 0, width = 200 } = {}) {
  return {
    clientX,
    currentTarget: {
      getBoundingClientRect: () => ({ left, width }),
    },
  }
}

describe("formatTime", () => {
  it("formats seconds as m:ss with a zero-padded seconds portion", () => {
    expect(formatTime(65)).toBe("1:05")
  })

  it("returns 0:00 for falsy or NaN input", () => {
    expect(formatTime(0)).toBe("0:00")
    expect(formatTime(null)).toBe("0:00")
    expect(formatTime(NaN)).toBe("0:00")
  })

  it("truncates fractional seconds", () => {
    expect(formatTime(59.9)).toBe("0:59")
  })

  it("switches to h:mm:ss past an hour", () => {
    expect(formatTime(3600)).toBe("1:00:00")
    expect(formatTime(3725)).toBe("1:02:05")
    expect(formatTime(3599)).toBe("59:59")
  })
})

describe("getStarStyle", () => {
  it("returns a style object with percentage/px/s units in range", () => {
    const style = getStarStyle(0)
    expect(style.left).toMatch(/^\d+(\.\d+)?%$/)
    expect(style.width).toMatch(/^\d+(\.\d+)?px$/)
    expect(style.height).toMatch(/^\d+(\.\d+)?px$/)
    expect(style.animationDuration).toMatch(/^\d+(\.\d+)?s$/)
    expect(style.animationDelay).toMatch(/^\d+(\.\d+)?s$/)
  })
})

describe("getVolumeIcon", () => {
  const icons = { Volume: "vol-icon", VolumeMute: "mute-icon" }

  it("returns the mute icon at zero volume", () => {
    expect(getVolumeIcon(0, icons)).toBe("mute-icon")
  })

  it("returns the normal icon for any nonzero volume", () => {
    expect(getVolumeIcon(42, icons)).toBe("vol-icon")
  })
})

describe("useVolumeControl", () => {
  it("initializes volume as a 0-100 scale derived from the player's 0-1 volume", () => {
    const player = fakePlayer({ volume: 0.42 })
    const { volume } = useVolumeControl(player)
    expect(volume.value).toBeCloseTo(42)
  })

  it("stays in sync when the underlying player volume changes externally", async () => {
    const player = fakePlayer({ volume: 0.2 })
    const { volume } = useVolumeControl(player)
    player.volume = 0.9
    await nextTick()
    expect(volume.value).toBeCloseTo(90)
  })

  it("onVolumeChange pushes the 0-100 slider value back as a 0-1 fraction", () => {
    const player = fakePlayer()
    const { volume, onVolumeChange } = useVolumeControl(player)
    volume.value = 75
    onVolumeChange()
    expect(player.setVolume).toHaveBeenCalledWith(0.75)
  })

  it("toggleMute delegates to the player", () => {
    const player = fakePlayer()
    const { toggleMute } = useVolumeControl(player)
    toggleMute()
    expect(player.toggleMute).toHaveBeenCalledOnce()
  })
})

describe("useProgressBar", () => {
  it("showHoverTime computes hover time/position from the pointer ratio", () => {
    const player = fakePlayer({ duration: 200 })
    const { hoverTime, hoverX, hoverTimeVisible, showHoverTime } = useProgressBar(player)
    showHoverTime(fakeBarEvent(50, { left: 0, width: 200 }))
    expect(hoverTime.value).toBeCloseTo(50) // 25% of 200s
    expect(hoverX.value).toBe(50)
    expect(hoverTimeVisible.value).toBe(true)
  })

  it("hideHoverTime hides the tooltip", () => {
    const player = fakePlayer()
    const { hoverTimeVisible, showHoverTime, hideHoverTime } = useProgressBar(player)
    showHoverTime(fakeBarEvent(10))
    hideHoverTime()
    expect(hoverTimeVisible.value).toBe(false)
  })

  it("seek clamps the ratio to [0,1] and calls player.seekTo with the target time", () => {
    const player = fakePlayer({ duration: 200 })
    const { seek } = useProgressBar(player)

    seek(fakeBarEvent(-50, { left: 0, width: 200 })) // ratio < 0
    expect(player.seekTo).toHaveBeenLastCalledWith(0)

    seek(fakeBarEvent(500, { left: 0, width: 200 })) // ratio > 1
    expect(player.seekTo).toHaveBeenLastCalledWith(200)

    seek(fakeBarEvent(100, { left: 0, width: 200 })) // ratio 0.5
    expect(player.seekTo).toHaveBeenLastCalledWith(100)
  })

  it("seek and drag do nothing when duration is 0 or NaN", () => {
    for (const duration of [0, NaN]) {
      const player = fakePlayer({ duration })
      const { seek, startDrag } = useProgressBar(player)
      seek(fakeBarEvent(100, { left: 0, width: 200 }))
      startDrag(fakeBarEvent(100, { left: 0, width: 200 }))
      expect(player.seekTo).not.toHaveBeenCalled()
    }
  })

  describe("drag-to-seek", () => {
    const down = (x, extra = {}) => ({ ...fakeBarEvent(x, { left: 0, width: 200 }), pointerId: 1, button: 0, ...extra })
    const withCapture = (ev) => {
      ev.currentTarget.setPointerCapture = vi.fn()
      ev.currentTarget.releasePointerCapture = vi.fn()
      return ev
    }

    it("pointerdown starts a drag and previews the position without seeking the audio", () => {
      const player = fakePlayer({ duration: 200 })
      const { isDragging, hoverTimeVisible, dragRatio, startDrag } = useProgressBar(player)

      const ev = withCapture(down(100)) // ratio 0.5
      startDrag(ev)
      expect(player.seekTo).not.toHaveBeenCalled()
      expect(ev.currentTarget.setPointerCapture).toHaveBeenCalledWith(1)
      expect(isDragging.value).toBe(true)
      expect(hoverTimeVisible.value).toBe(true)
      expect(dragRatio.value).toBe(0.5)
    })

    it("moving follows the pointer, clamped, and still does not seek", () => {
      const player = fakePlayer({ duration: 200 })
      const { hoverTime, hoverX, dragRatio, startDrag, onDragMove } = useProgressBar(player)

      startDrag(withCapture(down(0)))
      onDragMove({ clientX: 150, pointerId: 1 }) // ratio 0.75
      expect(dragRatio.value).toBeCloseTo(0.75)
      expect(hoverTime.value).toBeCloseTo(150)
      expect(hoverX.value).toBeCloseTo(150)

      onDragMove({ clientX: 500, pointerId: 1 }) // clamps to 1
      expect(dragRatio.value).toBe(1)
      expect(player.seekTo).not.toHaveBeenCalled()
    })

    it("ignores moves from another pointer", () => {
      const player = fakePlayer({ duration: 200 })
      const { dragRatio, startDrag, onDragMove } = useProgressBar(player)
      startDrag(withCapture(down(0)))
      onDragMove({ clientX: 150, pointerId: 2 })
      expect(dragRatio.value).toBe(0)
    })

    it("pointerup seeks once to the released position, releases capture and hides the tooltip", () => {
      const player = fakePlayer({ duration: 200 })
      const { isDragging, hoverTimeVisible, startDrag, onDragMove, onDragEnd } = useProgressBar(player)

      const ev = withCapture(down(0))
      startDrag(ev)
      onDragMove({ clientX: 150, pointerId: 1 })
      onDragEnd({})

      expect(player.seekTo).toHaveBeenCalledOnce()
      expect(player.seekTo).toHaveBeenCalledWith(150)
      expect(ev.currentTarget.releasePointerCapture).toHaveBeenCalledWith(1)
      expect(isDragging.value).toBe(false)
      expect(hoverTimeVisible.value).toBe(false)
    })

    it("a plain click (no movement) seeks to the clicked position on release", () => {
      const player = fakePlayer({ duration: 200 })
      const { startDrag, onDragEnd } = useProgressBar(player)
      startDrag(withCapture(down(100)))
      onDragEnd({})
      expect(player.seekTo).toHaveBeenCalledWith(100)
    })

    it("pointercancel abandons the drag without seeking", () => {
      const player = fakePlayer({ duration: 200 })
      const { isDragging, startDrag, onDragCancel } = useProgressBar(player)
      startDrag(withCapture(down(100)))
      onDragCancel({})
      expect(isDragging.value).toBe(false)
      expect(player.seekTo).not.toHaveBeenCalled()
    })

    it("only the primary button starts a drag", () => {
      const player = fakePlayer({ duration: 200 })
      const { isDragging, startDrag } = useProgressBar(player)
      startDrag(withCapture(down(100, { button: 2 })))
      expect(isDragging.value).toBe(false)
    })
  })

  describe("keyboard seeking", () => {
    const key = (k) => ({ key: k, preventDefault: vi.fn() })

    it("arrows move 5s, Page keys 30s, Home/End jump to the ends, all clamped", () => {
      const player = fakePlayer({ duration: 200, currentTime: 100 })
      const { onSeekKey } = useProgressBar(player)
      const cases = [
        ["ArrowRight", 105],
        ["ArrowLeft", 95],
        ["PageUp", 130],
        ["PageDown", 70],
        ["Home", 0],
        ["End", 200],
      ]
      for (const [k, want] of cases) {
        const ev = key(k)
        onSeekKey(ev)
        expect(player.seekTo).toHaveBeenLastCalledWith(want)
        expect(ev.preventDefault).toHaveBeenCalled()
      }
      player.currentTime = 198
      onSeekKey(key("ArrowRight"))
      expect(player.seekTo).toHaveBeenLastCalledWith(200)
    })

    it("ignores other keys and does nothing without a duration", () => {
      const player = fakePlayer({ duration: 0 })
      const { onSeekKey } = useProgressBar(player)
      onSeekKey(key("ArrowRight"))
      expect(player.seekTo).not.toHaveBeenCalled()
      const p2 = fakePlayer({ duration: 200 })
      const ev = key("a")
      useProgressBar(p2).onSeekKey(ev)
      expect(p2.seekTo).not.toHaveBeenCalled()
      expect(ev.preventDefault).not.toHaveBeenCalled()
    })
  })
})

describe("usePlaybackControls", () => {
  it("togglePlay delegates to the player", async () => {
    const player = fakePlayer()
    const { togglePlay } = usePlaybackControls(player)
    await togglePlay()
    expect(player.togglePlay).toHaveBeenCalledOnce()
  })

  it("playPreviousTrack is a no-op when there is no previous track", async () => {
    const player = fakePlayer({ hasPrevious: false })
    const { playPreviousTrack } = usePlaybackControls(player)
    await playPreviousTrack()
    expect(player.playPrevious).not.toHaveBeenCalled()
  })

  it("playPreviousTrack calls through when a previous track exists", async () => {
    const player = fakePlayer({ hasPrevious: true })
    const { playPreviousTrack } = usePlaybackControls(player)
    await playPreviousTrack()
    expect(player.playPrevious).toHaveBeenCalledOnce()
  })

  it("playNextTrack is a no-op when there is no next track", async () => {
    const player = fakePlayer({ hasNext: false })
    const { playNextTrack } = usePlaybackControls(player)
    await playNextTrack()
    expect(player.playNext).not.toHaveBeenCalled()
  })

  it("playNextTrack calls through when a next track exists", async () => {
    const player = fakePlayer({ hasNext: true })
    const { playNextTrack } = usePlaybackControls(player)
    await playNextTrack()
    expect(player.playNext).toHaveBeenCalledOnce()
  })
})

describe("useQueueManagement", () => {
  it("drops songs already played unless the queue repeats", () => {
    const queue = [{ file_path: "a" }, { file_path: "b" }, { file_path: "c" }]
    const { displayedQueue } = useQueueManagement({ queue, currentTrack: queue[1], repeatMode: "off" })
    expect(displayedQueue.value.map((t) => t.file_path)).toEqual(["b", "c"])
  })

  it("displays the queue in normal order, rotated so the current track leads", () => {
    const player = fakePlayer({
      queue: [{ file_path: "a" }, { file_path: "b" }, { file_path: "c" }],
      repeatMode: "all",
      currentTrack: { file_path: "b" },
    })
    const { displayedQueue } = useQueueManagement(player)
    expect(displayedQueue.value.map((t) => t.file_path)).toEqual(["b", "c", "a"])
  })

  it("does not rotate when the current track is already first", () => {
    const player = fakePlayer({
      queue: [{ file_path: "a" }, { file_path: "b" }],
      currentTrack: { file_path: "a" },
    })
    const { displayedQueue } = useQueueManagement(player)
    expect(displayedQueue.value.map((t) => t.file_path)).toEqual(["a", "b"])
  })

  it("resolves the shuffled order through shuffleOrder when shuffle is enabled", () => {
    const player = fakePlayer({
      queue: [{ file_path: "a" }, { file_path: "b" }, { file_path: "c" }],
      shuffleEnabled: true,
      shuffleOrder: [2, 0, 1],
      repeatMode: "all",
      currentTrack: { file_path: "a" },
    })
    const { displayedQueue } = useQueueManagement(player)
    // base shuffled list is [c, a, b]; "a" is at index 1, so it rotates to lead
    expect(displayedQueue.value.map((t) => t.file_path)).toEqual(["a", "b", "c"])
  })

  it("returns an empty list unchanged", () => {
    const player = fakePlayer({ queue: [] })
    const { displayedQueue } = useQueueManagement(player)
    expect(displayedQueue.value).toEqual([])
  })

  it("playSongFromQueue resolves the queue position then plays without re-queueing", async () => {
    const player = fakePlayer()
    const { playSongFromQueue } = useQueueManagement(player)
    const t = { file_path: "b" }
    await playSongFromQueue(t)
    expect(player.playFromQueue).toHaveBeenCalledWith(t)
    expect(player.setTrack).toHaveBeenCalledWith(t, false)
  })

  it("removeFromQueue delegates to the player", () => {
    const player = fakePlayer()
    const { removeFromQueue } = useQueueManagement(player)
    const t = { file_path: "b" }
    removeFromQueue(t)
    expect(player.removeFromQueue).toHaveBeenCalledWith(t)
  })
})

describe("useTrackLike", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("does nothing for a track without an id", async () => {
    const player = fakePlayer()
    const { toggleLikedSong } = useTrackLike(player)
    await toggleLikedSong({ title: "No id" })
    expect(window.api.toggleLike).not.toHaveBeenCalled()
  })

  it("likes an unliked track, persists it, and toasts success", async () => {
    const player = fakePlayer()
    const { toggleLikedSong } = useTrackLike(player)
    const t = { id: 1, title: "Song", isLiked: false }
    await toggleLikedSong(t)
    expect(t.isLiked).toBe(true)
    expect(window.api.toggleLike).toHaveBeenCalledWith(1, true)
    expect(player.notifyLikedChange).toHaveBeenCalledOnce()
    expect(window.api.showToast).toHaveBeenCalledWith(
      "Track Song has been added to your liked songs.",
      "success"
    )
  })

  it("unlikes a liked track and toasts the removal message", async () => {
    const player = fakePlayer()
    const { toggleLikedSong } = useTrackLike(player)
    const t = { id: 1, title: "Song", isLiked: true }
    await toggleLikedSong(t)
    expect(t.isLiked).toBe(false)
    expect(window.api.toggleLike).toHaveBeenCalledWith(1, false)
    expect(window.api.showToast).toHaveBeenCalledWith(
      "Track Song has been removed from your liked songs.",
      "success"
    )
  })

  it("defaults to the player's current track when no target is passed", async () => {
    const player = fakePlayer({ currentTrack: { id: 5, title: "Now Playing", isLiked: false } })
    const { toggleLikedSong } = useTrackLike(player)
    await toggleLikedSong()
    expect(window.api.toggleLike).toHaveBeenCalledWith(5, true)
  })

  it("keeps a separately-referenced currentTrack's isLiked in sync", async () => {
    const currentTrack = { id: 9, title: "Song", isLiked: false }
    const player = fakePlayer({ currentTrack })
    const { toggleLikedSong } = useTrackLike(player)
    const listRowCopy = { id: 9, title: "Song", isLiked: false }
    await toggleLikedSong(listRowCopy)
    expect(listRowCopy.isLiked).toBe(true)
    expect(currentTrack.isLiked).toBe(true)
  })
})

describe("formatRemaining", () => {
  it("is the time left with a leading minus", () => {
    expect(formatRemaining(200, 50)).toBe("-2:30")
    expect(formatRemaining(200, 200)).toBe("-0:00")
  })

  it("is empty until the length is known, and never goes positive", () => {
    expect(formatRemaining(0, 0)).toBe("")
    expect(formatRemaining(NaN, 5)).toBe("")
    expect(formatRemaining(Infinity, 5)).toBe("")
    expect(formatRemaining(100, 150)).toBe("-0:00")
  })
})

describe("useLyricsSync gaps", () => {
  it("holds the last sung line through a gap instead of jumping back to the start", async () => {
    let frame
    vi.stubGlobal("requestAnimationFrame", (cb) => ((frame = cb), 1))
    vi.stubGlobal("cancelAnimationFrame", vi.fn())
    let now = 0
    const player = reactive({
      getLiveTime: () => now,
      lyrics: {
        text: "a",
        timestamps: [
          { text: "one", startTime: 5, endTime: 10 },
          { text: "two", startTime: 10, endTime: 20 },
          { text: "three", startTime: 40, endTime: 50 },
        ],
      },
    })
    let api
    const wrapper = mount({ setup: () => ((api = useLyricsSync(player, 1)), () => null) })
    const current = () => api.visibleWindow.value.find((s) => s.distance === 0).line?.text
    frame()
    expect(current()).toBeUndefined() // before the first line
    now = 30
    frame()
    expect(current()).toBe("two")
    wrapper.unmount()
    vi.unstubAllGlobals()
  })
})
