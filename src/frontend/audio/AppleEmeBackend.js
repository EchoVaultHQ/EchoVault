import { PlaybackBackend } from "./PlaybackBackend.js"

const CHUNK = 1024 * 1024
const WIDEVINE = "com.widevine.alpha"
const SYSTEM_ID = [
  0xed, 0xef, 0x8b, 0xa9, 0x79, 0xd6, 0x4a, 0xce, 0xa3, 0xc8, 0x27, 0xdc, 0xd5, 0x1d, 0x21, 0xed,
]
const AUDIO = ["mp4a.40.2", "mp4a.40.5"].map((codec) => ({
  contentType: `audio/mp4; codecs="${codec}"`,
}))
// How much already-played audio survives an eviction.
const BEHIND_SEC = 10

// Same taper as WebAudioBackend, so the slider means the same on both.
const volumeToGain = (volume) => (volume === 0 ? 0 : Math.pow(volume, 3))

const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]

/** The `pssh` box a Widevine CDM takes as init data for one key id. */
export function buildPssh(keyId) {
  const payload = [0x08, 0x01, 0x12, keyId.length, ...keyId, 0x1a, 0x00, 0x32, 0x00]
  return new Uint8Array([
    ...u32(32 + payload.length),
    0x70, 0x73, 0x73, 0x68, // "pssh"
    0, 0, 0, 0,
    ...SYSTEM_ID,
    ...u32(payload.length),
    ...payload,
  ])
}

const STALE = Symbol("stale load")

const nextEvent = (target, type) =>
  new Promise((resolve, reject) => {
    target.addEventListener(type, resolve, { once: true })
    target.addEventListener("error", () => reject(new Error(`media ${type} failed`)), { once: true })
  })

function unwrap(reply) {
  if (reply?.ok) return reply
  throw Object.assign(new Error(reply?.message || "Apple playback failed"), { code: reply?.code || null })
}

/**
 * Apple Music catalog tracks: an encrypted fMP4 fed through MSE, decrypted by
 * Chromium's Widevine CDM. Protected audio cannot enter Web Audio (it goes
 * silent), so this element stands alone: no EQ, no normalization.
 */
export class AppleEmeBackend extends PlaybackBackend {
  constructor({
    volume = 1,
    outputDeviceId = "",
    api,
    createAudio = () => new Audio(),
    MediaSourceImpl = globalThis.MediaSource,
    fetchImpl = (...args) => fetch(...args),
    requestAccess = (...args) => navigator.requestMediaKeySystemAccess(...args),
    createUrl = (source) => URL.createObjectURL(source),
    retryMs = 1000,
  } = {}) {
    super()
    this.injectedApi = api
    this.MediaSourceImpl = MediaSourceImpl
    this.fetchImpl = fetchImpl
    this.requestAccess = requestAccess
    this.createUrl = createUrl
    this.retryMs = retryMs
    this.el = createAudio()
    this.el.volume = volumeToGain(volume)
    if (outputDeviceId) this.setOutputDevice(outputDeviceId).catch(() => {})
    this.generation = 0
    this.filePath = null
  }

  get api() {
    return this.injectedApi ?? window.api.apple
  }

  // --- transport -----------------------------------------------------------

  load(filePath, { knownDuration = null } = {}) {
    this.#release()
    this.filePath = filePath
    this.knownDuration = knownDuration > 0 ? knownDuration : null
    this.error = null
    this.seekTarget = null
    this.seeking = null
    this.wantsPlay = false
    const generation = this.generation
    this.loading = this.#load(filePath.slice("apple://".length), generation, this.abort.signal).catch(
      (err) => {
        if (generation !== this.generation) return
        this.error = { code: err.code ?? null, message: err.message }
        throw err
      }
    )
    this.loading.catch(() => {}) // play() reports it
  }

  async play() {
    const generation = this.generation
    this.wantsPlay = true
    await this.loading
    if (generation !== this.generation) return
    // Same outcome as the media element's: an interrupted play() is not a start.
    if (!this.wantsPlay) throw new DOMException("paused while loading", "AbortError")
    await this.el.play()
  }

  pause() {
    this.wantsPlay = false
    this.el.pause()
  }

  seek(seconds) {
    // Nothing to position yet: the latest target is applied once the source is in.
    if (this.started !== this.generation) {
      this.seekTarget = seconds
      return
    }
    const buffered = this.sourceBuffer?.buffered
    if (!buffered?.length || seconds >= buffered.start(0)) {
      this.el.currentTime = seconds
      return
    }
    // Evicted: start over and let the pump catch up to the position.
    const wantsPlay = this.wantsPlay
    this.load(this.filePath, { knownDuration: this.knownDuration })
    this.wantsPlay = wantsPlay
    this.seekTarget = seconds
    const generation = this.generation
    this.seeking = this.loading
      .then(async () => {
        if (generation === this.generation && this.wantsPlay) await this.el.play()
      })
      .catch(() => {})
      .finally(() => {
        if (generation === this.generation) this.seeking = null
      })
  }

  seekSettled() {
    return this.seeking || null
  }

  // A failed load has nothing to resume: play() must load it again.
  get hasSource() {
    return !!this.filePath && !this.error
  }

  // --- gapless ----------------------------------------------------------------

  get supportsGapless() {
    return false
  }

  async setNext() {
    return false
  }

  onTrackChanged() {}

  // --- position ------------------------------------------------------------

  get currentTime() {
    // Until the new source is in, the element still holds the previous track's position.
    return this.seekTarget ?? (this.started === this.generation ? this.el.currentTime : 0)
  }

  get duration() {
    return this.knownDuration ?? this.el.duration
  }

  poll() {
    return { currentTime: this.currentTime, duration: this.duration }
  }

  // --- events ----------------------------------------------------------------

  onEnded(handler) {
    this.el.onended = handler
  }

  onError(handler) {
    this.errorHandler = handler
    this.el.onerror = handler
  }

  getError() {
    const error = this.error ?? this.el.error
    return error ? { code: error.code, message: error.message } : null
  }

  // --- sound shaping ---------------------------------------------------------

  setVolume(volume) {
    this.el.volume = volumeToGain(volume)
  }

  setEq() {}

  setNormalization() {}

  // --- output ----------------------------------------------------------------

  async setOutputDevice(deviceId) {
    await this.el.setSinkId?.(deviceId)
  }

  async setOutputMode() {}

  get outputInfo() {
    return null
  }

  onOutputInfo() {}

  get outputSampleRate() {
    return 44100
  }

  get outputState() {
    return "running"
  }

  async resumeOutput() {}

  onOutputStateChange() {}

  onOutputError() {}

  // --- lifecycle -------------------------------------------------------------

  onUnavailable() {}

  dispose() {
    this.#release()
    this.filePath = null
  }

  diagnostics() {
    return {
      outputState: this.outputState,
      outputSampleRate: this.outputSampleRate,
      outputTime: this.el.currentTime,
      hasSource: this.hasSource,
      readyState: this.el.readyState,
      duration: this.duration,
    }
  }

  // --- loading ---------------------------------------------------------------

  // Stops everything the current track has in flight.
  #release() {
    this.generation++
    this.abort?.abort()
    this.abort = new AbortController()
    this.el.pause()
    this.session?.close().catch(() => {})
    this.session = null
    this.sourceBuffer = null
  }

  #check(generation) {
    if (generation !== this.generation) throw STALE
  }

  // One MediaKeys for the life of the element.
  #mediaKeys() {
    this.keys ??= (async () => {
      const access = await this.requestAccess(WIDEVINE, [
        { initDataTypes: ["cenc"], audioCapabilities: AUDIO },
      ])
      const keys = await access.createMediaKeys()
      await this.el.setMediaKeys(keys)
      return keys
    })().catch((err) => {
      this.keys = null
      throw Object.assign(err, { code: "DRM_UNAVAILABLE" })
    })
    return this.keys
  }

  async #license(id, info, generation) {
    const keys = await this.#mediaKeys()
    this.#check(generation)
    const session = keys.createSession()
    this.session = session
    await new Promise((resolve, reject) => {
      // Stays attached: the CDM asks again here when the license needs renewing.
      session.addEventListener("message", async (event) => {
        try {
          const { license } = unwrap(await this.api.license(id, new Uint8Array(event.message)))
          if (generation === this.generation) await session.update(license)
          resolve()
        } catch (err) {
          reject(err)
        }
      })
      session.generateRequest("cenc", buildPssh(info.keyId)).catch(reject)
    })
    this.#check(generation)
  }

  // Resolves once the first chunk is in; the rest keeps arriving behind it.
  async #load(id, generation, signal) {
    try {
      const info = unwrap(await this.api.resolve(id))
      this.#check(generation)
      await this.#license(id, info, generation)

      const source = new this.MediaSourceImpl()
      const opened = nextEvent(source, "sourceopen")
      this.el.src = this.createUrl(source)
      await opened
      this.#check(generation)
      const buffer = source.addSourceBuffer(info.mime)
      this.sourceBuffer = buffer
      if (this.knownDuration) source.duration = this.knownDuration

      await new Promise((resolve, reject) => {
        this.#pump(id, source, buffer, generation, signal, resolve).catch((err) => {
          if (generation !== this.generation) return resolve()
          reject(err)
          // After the first chunk the promise is settled: report it as a playback error.
          if (buffer === this.sourceBuffer && this.started === generation) {
            this.error = { code: err.code ?? null, message: err.message }
            this.errorHandler?.()
          }
        })
      })
      this.#check(generation)
      if (this.seekTarget != null) {
        this.el.currentTime = this.seekTarget
        this.seekTarget = null
      }
    } catch (err) {
      if (err === STALE || generation !== this.generation) return
      throw err
    }
  }

  async #pump(id, source, buffer, generation, signal, onFirst) {
    let offset = 0
    for (;;) {
      const res = await this.fetchImpl(`echovault-audio://apple-enc/${id}`, {
        headers: { Range: `bytes=${offset}-${offset + CHUNK - 1}` },
        signal,
      })
      this.#check(generation)
      if (!res.ok) throw new Error(`Apple audio HTTP ${res.status}`)
      const data = await res.arrayBuffer()
      this.#check(generation)
      await this.#append(buffer, data, generation)
      offset += data.byteLength
      this.started = generation
      onFirst()
      const total = Number(res.headers.get("content-range")?.split("/")[1])
      // No total means the server sent the whole file in one answer.
      if (!data.byteLength || !(offset < total)) break
    }
    source.endOfStream()
  }

  async #append(buffer, data, generation) {
    for (;;) {
      try {
        buffer.appendBuffer(data)
        await nextEvent(buffer, "updateend")
        this.#check(generation)
        return
      } catch (err) {
        if (err.name !== "QuotaExceededError") throw err
      }
      const end = this.el.currentTime - BEHIND_SEC
      if (buffer.buffered.length && end > buffer.buffered.start(0)) {
        buffer.remove(0, end)
        await nextEvent(buffer, "updateend")
      } else {
        // Nothing played yet to throw away: wait for playback to move on.
        await new Promise((resolve) => setTimeout(resolve, this.retryMs))
      }
      this.#check(generation)
    }
  }
}
