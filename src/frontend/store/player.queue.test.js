import { audioMocks } from "./player.audio-mocks.js"
import { describe, it, expect, beforeEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { usePlayerStore } from "./player.js"

const tracks = () => ["a", "b", "c", "d"].map((file_path) => ({ file_path }))
const paths = (player) => player.queue.map((t) => t.file_path)

describe("queue editing", () => {
  let player
  beforeEach(() => {
    setActivePinia(createPinia())
    player = usePlayerStore()
    player.queue = tracks()
    player.currentIndex = 1
    player.currentTrack = { file_path: "b" }
  })

  it("moves a song and keeps pointing at the playing one", () => {
    player.moveInQueue({ file_path: "d" }, { file_path: "a" })
    expect(paths(player)).toEqual(["d", "a", "b", "c"])
    expect(player.currentIndex).toBe(2)
  })

  it("moves within the play order when shuffled, leaving the queue alone", () => {
    player.shuffleEnabled = true
    player.shuffleOrder = [1, 3, 0, 2]
    player.currentIndex = 0
    player.moveInQueue({ file_path: "c" }, { file_path: "d" })
    expect(player.shuffleOrder).toEqual([1, 2, 3, 0])
    expect(paths(player)).toEqual(["a", "b", "c", "d"])
  })

  it("clears what is still to come", () => {
    player.clearUpcoming()
    expect(paths(player)).toEqual(["a", "b"])
  })

  it("clears the played songs too on repeat all", () => {
    player.repeatMode = "all"
    player.clearUpcoming()
    expect(paths(player)).toEqual(["b"])
    expect(player.currentIndex).toBe(0)
  })

  it("remembers shuffle and repeat", () => {
    player.toggleShuffle()
    player.toggleRepeat()
    setActivePinia(createPinia())
    const next = usePlayerStore()
    expect([next.shuffleEnabled, next.repeatMode]).toEqual([true, "all"])
  })

  it("adds several songs right after the current one, in their order", async () => {
    await player.enqueueMany([{ file_path: "x" }, { file_path: "y" }], { next: true })
    expect(paths(player)).toEqual(["a", "b", "x", "y", "c", "d"])
  })
})
