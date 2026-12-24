import "../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { flushPromises } from "@vue/test-utils"
import { usePlayerStore } from "../store/player.js"
import { saveSession, restoreSession } from "./session.js"

const songs = (n) => Array.from({ length: n }, (_, i) => ({ title: `s${i}`, file_path: `/m/${i}.flac`, duration: 100 }))

describe("playback session", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  function saveAt(queue, index, time) {
    const player = usePlayerStore()
    player.queue = queue
    player.currentTrack = { ...queue[index] }
    player.currentTime = time
    saveSession(player)
    setActivePinia(createPinia())
    return usePlayerStore()
  }

  it("brings back the queue, song and position, paused", () => {
    const player = saveAt(songs(3), 1, 40)
    restoreSession(player)
    expect(player.queue).toHaveLength(3)
    expect(player.currentIndex).toBe(1)
    expect(player.currentTrack.title).toBe("s1")
    expect(player.currentTime).toBe(40)
    expect(player.progress).toBeCloseTo(0.4)
    expect(player.isPlaying).toBe(false)
  })

  it("seeks to the saved position on first play", async () => {
    const player = saveAt(songs(2), 0, 40)
    restoreSession(player)
    const load = vi.spyOn(player, "playTrack").mockResolvedValue(true)
    const seek = vi.spyOn(player, "seekTo").mockImplementation(() => {})
    await player.togglePlay()
    await flushPromises()
    expect(load).toHaveBeenCalledWith("/m/0.flac")
    expect(seek).toHaveBeenCalledWith(40)
  })

  it("forgets the position once another song is chosen", async () => {
    const player = saveAt(songs(2), 0, 40)
    restoreSession(player)
    vi.spyOn(player, "playTrack").mockResolvedValue(true)
    const seek = vi.spyOn(player, "seekTo").mockImplementation(() => {})
    await player.setTrack(player.queue[1], false)
    player.isPlaying = false
    await player.togglePlay()
    expect(seek).not.toHaveBeenCalled()
  })

  it("keeps a window of a very long queue around the current song", () => {
    const player = saveAt(songs(3000), 2000, 5)
    restoreSession(player)
    expect(player.queue).toHaveLength(1000)
    expect(player.queue[player.currentIndex].title).toBe("s2000")
  })

  it("does nothing with no saved or broken data", () => {
    const player = usePlayerStore()
    restoreSession(player)
    localStorage.setItem("playbackSession", "{not json")
    restoreSession(player)
    expect(player.queue).toEqual([])
  })
})
