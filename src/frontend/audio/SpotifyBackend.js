import { PlaybackBackend } from "./PlaybackBackend.js"

const failure = (error) => Object.assign(new Error(`Spotify playback failed: ${error}`), { code: error })

/**
 * Spotify songs play in the helper process (librespot), which drives the sound
 * card itself: no EQ, no normalization, no output device choice.
 */
export class SpotifyBackend extends PlaybackBackend {
  constructor({ volume = 1, api, now = () => performance.now() } = {}) {
    super()
    this.api = api ?? window.api.spotify
    this.now = now
    this.filePath = null
    this.#reset()
    this.unsubscribe = null
    this.setVolume(volume)
  }

  #reset() {
    this.error = null
    this.loaded = false // the helper holds this song
    this.playing = false
    this.position = 0
    this.since = 0
    this.waiting?.reject(new DOMException("superseded", "AbortError"))
    this.waiting = null
  }

  get uri() {
    return this.filePath?.slice("spotify://".length)
  }

  load(filePath, { knownDuration = null } = {}) {
    this.#reset()
    this.filePath = filePath
    this.knownDuration = knownDuration > 0 ? knownDuration : null
    this.unsubscribe ??= this.api.onEvent((event) => this.#heard(event))
  }

  async #send(cmd, arg) {
    const reply = await this.api.call(cmd, arg)
    if (!reply.ok) throw failure(reply.error)
  }

  // Resolves when the helper says sound is coming out.
  async play() {
    this.waiting?.reject(new DOMException("superseded", "AbortError"))
    const started = new Promise((resolve, reject) => (this.waiting = { resolve, reject }))
    started.catch(() => {})
    const sent = this.loaded
      ? this.#send("resume")
      : this.#send("play", { uri: this.uri, positionMs: Math.round(this.position * 1000) })
    this.loaded = true
    sent.catch((err) => {
      this.loaded = false
      this.error = { code: err.code, message: err.message }
      this.waiting?.reject(err)
    })
    await started
  }

  pause() {
    this.position = this.currentTime
    this.playing = false
    this.waiting?.reject(new DOMException("paused while loading", "AbortError"))
    this.waiting = null
    if (this.loaded) this.api.call("pause")
  }

  seek(seconds) {
    this.position = seconds
    this.since = this.now()
    if (this.loaded) this.api.call("seek", Math.round(seconds * 1000))
  }

  #heard({ event, uri, positionMs }) {
    if (event === "gone") {
      this.loaded = false
      if (!this.playing && !this.waiting) return
      return this.#fail("unavailable")
    }
    if (uri !== this.uri || !this.loaded) return
    if (event === "ended") {
      this.loaded = false
      this.playing = false
      this.position = 0
      this.endedHandler?.()
    } else if (event === "unavailable") {
      this.loaded = false
      this.#fail("unavailable")
    } else {
      this.position = positionMs / 1000
      this.since = this.now()
      if (event !== "seeked") this.playing = event === "playing"
      if (event === "playing") {
        this.waiting?.resolve()
        this.waiting = null
      }
    }
  }

  // Before the song starts, play() reports it; afterwards the error handler does.
  #fail(code) {
    const err = failure(code)
    this.error = { code, message: err.message }
    this.playing = false
    if (this.waiting) this.waiting.reject(err)
    else this.errorHandler?.()
    this.waiting = null
  }

  get hasSource() {
    return !!this.filePath && !this.error
  }

  get currentTime() {
    return this.playing ? this.position + (this.now() - this.since) / 1000 : this.position
  }

  get duration() {
    return this.knownDuration ?? NaN
  }

  poll() {
    return { currentTime: this.currentTime, duration: this.duration }
  }

  get supportsGapless() {
    return false
  }

  async setNext() {
    return false
  }

  onTrackChanged() {}

  onEnded(handler) {
    this.endedHandler = handler
  }

  onError(handler) {
    this.errorHandler = handler
  }

  getError() {
    return this.error
  }

  setVolume(volume) {
    // librespot's mixer applies its own loudness curve to this
    this.api.call("volume", Math.round(volume * 100))
  }

  setEq() {}
  setNormalization() {}
  async setOutputDevice() {}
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
  onUnavailable() {}

  dispose() {
    if (this.loaded) this.api.call("stop")
    this.#reset()
    this.filePath = null
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  diagnostics() {
    return { outputState: this.outputState, hasSource: this.hasSource, duration: this.duration }
  }
}
