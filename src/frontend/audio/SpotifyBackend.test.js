import { describe, expect, it, vi } from "vitest"
import { SpotifyBackend } from "./SpotifyBackend.js"

function setup() {
  let hear
  let clock = 0
  const api = {
    call: vi.fn(async () => ({ ok: true })),
    onEvent: (callback) => ((hear = callback), () => {}),
  }
  const backend = new SpotifyBackend({ api, now: () => clock })
  backend.load("spotify://spotify:track:a", { knownDuration: 200 })
  const say = (event, positionMs = 0) => hear({ event, uri: "spotify:track:a", positionMs })
  return { api, backend, say, tick: (ms) => (clock += ms) }
}

describe("SpotifyBackend", () => {
  it("starts when the helper says so, keeps time, and resumes without reloading", async () => {
    const { api, backend, say, tick } = setup()
    const started = backend.play()
    say("playing")
    await started
    tick(2000)
    expect(backend.currentTime).toBe(2)
    backend.pause()
    tick(5000)
    expect(backend.currentTime).toBe(2)
    const again = backend.play()
    say("playing", 2000)
    await again
    expect(api.call.mock.calls.map(([cmd]) => cmd)).toEqual(["volume", "play", "pause", "resume"])
  })

  it("loads the song again after it ended, for repeat", async () => {
    const { api, backend, say } = setup()
    const ended = vi.fn()
    backend.onEnded(ended)
    backend.play().catch(() => {})
    say("playing")
    say("ended")
    expect(ended).toHaveBeenCalled()
    backend.seek(0)
    backend.play().catch(() => {})
    expect(api.call.mock.calls.filter(([cmd]) => cmd === "play")).toHaveLength(2)
  })

  it("fails play() when Spotify will not give the song", async () => {
    const { backend, say } = setup()
    const started = backend.play()
    say("unavailable")
    await expect(started).rejects.toThrow("unavailable")
    expect(backend.hasSource).toBe(false)
  })
})
