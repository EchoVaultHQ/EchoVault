import { describe, expect, it, vi } from "vitest"
import { AppleEmeBackend, buildPssh } from "./AppleEmeBackend.js"
import { PlaybackBackend } from "./PlaybackBackend.js"

const KEY_ID = new Uint8Array(16).fill(0x11)
const MIME = 'audio/mp4; codecs="mp4a.40.2"'

const later = (target, type) => setTimeout(() => target.dispatchEvent(new Event(type)), 0)

function fakes({ quotaOnAppend = 0, license, resolve, total = 6, chunkSize = 4 } = {}) {
  const sessions = []
  const sources = []
  const fetches = []
  const el = {
    src: "",
    currentTime: 0,
    duration: NaN,
    volume: 1,
    paused: true,
    onended: null,
    onerror: null,
    play: vi.fn(async () => {}),
    pause: vi.fn(),
    removeAttribute: vi.fn(),
    setMediaKeys: vi.fn(async () => {}),
    setSinkId: vi.fn(async () => {}),
  }
  // A real element goes back to 0 when its source is replaced.
  let src = ""
  Object.defineProperty(el, "src", {
    get: () => src,
    set: (value) => {
      src = value
      el.currentTime = 0
    },
  })
  class Session extends EventTarget {
    constructor() {
      super()
      sessions.push(this)
      this.update = vi.fn(async () => {})
      this.close = vi.fn(async () => {})
    }
    async generateRequest(type, initData) {
      this.initData = initData
      setTimeout(() => {
        const event = new Event("message")
        event.message = new Uint8Array([7]).buffer
        this.dispatchEvent(event)
      }, 0)
    }
  }
  let appends = 0
  class SourceBuffer extends EventTarget {
    constructor() {
      super()
      this.appended = []
      this.removed = []
      this.from = 0
      const self = this
      this.buffered = { length: 1, start: () => self.from, end: () => 100 }
    }
    appendBuffer(data) {
      if (++appends === quotaOnAppend && (el.currentTime = 50)) throw new DOMException("full", "QuotaExceededError")
      this.appended.push(data.byteLength)
      later(this, "updateend")
    }
    remove(start, end) {
      this.removed.push([start, end])
      this.from = end
      later(this, "updateend")
    }
  }
  class MediaSourceImpl extends EventTarget {
    constructor() {
      super()
      this.endOfStream = vi.fn()
      this.duration = NaN
      sources.push(this)
      later(this, "sourceopen")
    }
    addSourceBuffer(mime) {
      this.mime = mime
      this.buffer = new SourceBuffer()
      return this.buffer
    }
  }
  const api = {
    resolve: resolve || vi.fn(async () => ({ ok: true, keyId: KEY_ID, mime: MIME, kbps: 256 })),
    license: license || vi.fn(async () => ({ ok: true, license: new Uint8Array([1, 2]) })),
  }
  const fetchImpl = vi.fn(async (url, { headers }) => {
    fetches.push({ url, range: headers.Range })
    const start = Number(headers.Range.match(/bytes=(\d+)/)[1])
    const size = Math.min(chunkSize, total - start)
    return new Response(new Uint8Array(size), {
      status: 206,
      headers: { "content-range": `bytes ${start}-${start + size - 1}/${total}` },
    })
  })
  const requestAccess = vi.fn(async () => ({ createMediaKeys: async () => ({ createSession: () => new Session() }) }))
  const backend = new AppleEmeBackend({
    volume: 0.5,
    api,
    createAudio: () => el,
    MediaSourceImpl,
    fetchImpl,
    requestAccess,
    createUrl: () => "blob:fake",
    retryMs: 1,
  })
  return { backend, el, api, sessions, sources, fetches }
}

const done = (f) => vi.waitFor(() => expect(f.sources.at(-1).endOfStream).toHaveBeenCalled())

describe("buildPssh", () => {
  it("declares its own length and ends with the key id and two empty fields", () => {
    const box = buildPssh(KEY_ID)
    expect(new DataView(box.buffer).getUint32(0)).toBe(box.length)
    expect([...box.slice(4, 8)]).toEqual([0x70, 0x73, 0x73, 0x68])
    expect([...box.slice(-20)]).toEqual([...KEY_ID, 0x1a, 0, 0x32, 0])
  })
})

describe("AppleEmeBackend", () => {
  it("overrides every PlaybackBackend member", () => {
    for (const name of Object.getOwnPropertyNames(PlaybackBackend.prototype)) {
      expect(Object.getOwnPropertyNames(AppleEmeBackend.prototype), name).toContain(name)
    }
  })

  it("sends the CDM message to api.license and updates the session with the reply", async () => {
    const f = fakes()
    f.backend.load("apple://123", { knownDuration: 215 })
    await f.backend.play()
    expect(f.api.resolve).toHaveBeenCalledWith("123")
    expect(f.api.license).toHaveBeenCalledWith("123", new Uint8Array([7]))
    expect(f.sessions[0].update).toHaveBeenCalledWith(new Uint8Array([1, 2]))
    expect(f.sessions[0].initData).toEqual(buildPssh(KEY_ID))
    expect(f.el.play).toHaveBeenCalled()
    expect(f.backend.duration).toBe(215)
  })

  it("appends the whole file in ranges and ends the stream", async () => {
    const f = fakes({ total: 10, chunkSize: 4 })
    f.backend.load("apple://123")
    await done(f)
    expect(f.fetches.map((r) => r.range)).toEqual(["bytes=0-1048575", "bytes=4-1048579", "bytes=8-1048583"])
    expect(f.fetches[0].url).toBe("echovault-audio://apple-enc/123")
    expect(f.sources[0].buffer.appended).toEqual([4, 4, 2])
  })

  it("evicts and retries the same chunk after QuotaExceededError", async () => {
    const f = fakes({ total: 8, chunkSize: 4, quotaOnAppend: 2 })
    f.backend.load("apple://123")
    await done(f)
    expect(f.sources[0].buffer.removed).toEqual([[0, 40]])
    expect(f.sources[0].buffer.appended).toEqual([4, 4])
  })

  it("never appends or errors for a track replaced before it resolved", async () => {
    let release
    const resolve = vi.fn((id) =>
      id === "1"
        ? new Promise((r) => (release = r))
        : Promise.resolve({ ok: true, keyId: KEY_ID, mime: MIME, kbps: 256 })
    )
    const f = fakes({ resolve })
    const onError = vi.fn()
    f.backend.onError(onError)
    f.backend.load("apple://1")
    const first = f.backend.play()
    f.backend.load("apple://2")
    release({ ok: false, code: "LICENSE_REFUSED", message: "late" })
    await first
    await f.backend.play()
    await done(f)
    expect(f.sources).toHaveLength(1)
    expect(onError).not.toHaveBeenCalled()
    expect(f.el.play).toHaveBeenCalledTimes(1)
  })

  it("play() rejects with LICENSE_REFUSED when the license fails", async () => {
    const license = vi.fn(async () => ({ ok: false, code: "LICENSE_REFUSED", message: "no subscription" }))
    const f = fakes({ license })
    f.backend.load("apple://123")
    await expect(f.backend.play()).rejects.toMatchObject({ code: "LICENSE_REFUSED" })
    expect(f.backend.getError()).toEqual({ code: "LICENSE_REFUSED", message: "no subscription" })
    expect(f.el.play).not.toHaveBeenCalled()
  })

  it("stays paused when pause() arrives while the track is still loading", async () => {
    const f = fakes()
    f.backend.load("apple://123")
    const playing = f.backend.play()
    f.backend.pause()
    await expect(playing).rejects.toMatchObject({ name: "AbortError" })
    expect(f.el.play).not.toHaveBeenCalled()
  })

  it("applies a seek made while the track is still loading", async () => {
    const f = fakes()
    f.backend.load("apple://123")
    f.backend.seek(30)
    expect(f.backend.currentTime).toBe(30)
    await f.backend.play()
    expect(f.el.currentTime).toBe(30)
  })

  it("lets the latest seek win while it reloads", async () => {
    const f = fakes()
    f.backend.load("apple://123")
    await f.backend.play()
    f.sources[0].buffer.from = 40
    f.backend.seek(5)
    f.backend.seek(12)
    await f.backend.seekSettled()
    expect(f.el.currentTime).toBe(12)
  })

  it("stays paused when paused during a reload", async () => {
    const f = fakes()
    f.backend.load("apple://123")
    await f.backend.play()
    f.el.play.mockClear()
    f.sources[0].buffer.from = 40
    f.backend.seek(5)
    f.backend.pause()
    await f.backend.seekSettled()
    expect(f.el.play).not.toHaveBeenCalled()
  })

  it("does not report the previous track's position while the next one loads", async () => {
    const f = fakes()
    f.backend.load("apple://123")
    await f.backend.play()
    f.el.currentTime = 200
    f.backend.load("apple://456")
    expect(f.backend.currentTime).toBe(0)
  })

  it("has no source after a failed load, so play loads it again", async () => {
    const license = vi.fn(async () => ({ ok: false, code: "LICENSE_REFUSED", message: "no" }))
    const f = fakes({ license })
    f.backend.load("apple://123")
    await expect(f.backend.play()).rejects.toBeTruthy()
    expect(f.backend.hasSource).toBe(false)
  })

  it("reloads the track to seek back before the evicted start", async () => {
    const f = fakes()
    f.backend.load("apple://123")
    await f.backend.play()
    f.sources[0].buffer.from = 40
    f.backend.seek(5)
    expect(f.backend.currentTime).toBe(5)
    await f.backend.seekSettled()
    expect(f.sources).toHaveLength(2)
    expect(f.el.currentTime).toBe(5)
  })

  it("applies the cubic volume taper and routes the output device", async () => {
    const f = fakes()
    expect(f.el.volume).toBeCloseTo(0.125)
    f.backend.setVolume(0.8)
    expect(f.el.volume).toBeCloseTo(0.512)
    await f.backend.setOutputDevice("dac")
    expect(f.el.setSinkId).toHaveBeenCalledWith("dac")
  })

  it("never builds a Web Audio graph around protected media", async () => {
    const context = vi.fn()
    vi.stubGlobal("AudioContext", context)
    const f = fakes()
    f.backend.load("apple://123")
    await f.backend.play()
    expect(context).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
