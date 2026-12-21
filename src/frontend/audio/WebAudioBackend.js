import { EQ_BANDS } from "../utils/eqPresets.js"
import { PlaybackBackend } from "./PlaybackBackend.js"

// Cubic taper approximates perceived loudness so the slider's range feels
// even, instead of most change being audible only near the top.
function volumeToGain(volume) {
  return volume === 0 ? 0 : Math.pow(volume, 3)
}

// Catalog ids are numeric. Those streams are produced live by the Apple helper
// (no Content-Length, no byte ranges), so they cannot be seeked in the element;
// "i.…" library uploads are proxied with real Range support and can.
function appleCatalogId(filePath) {
  if (typeof filePath !== "string" || !filePath.startsWith("apple://")) return null
  const id = filePath.slice("apple://".length)
  return /^\d+$/.test(id) ? id : null
}

function toStreamUrl(filePath, startSeconds = 0) {
  if (typeof filePath === "string" && filePath.startsWith("apple://")) {
    const id = filePath.slice("apple://".length)
    const base = `echovault-audio://apple/${encodeURIComponent(id)}`
    return startSeconds > 0 ? `${base}?start=${Math.round(startSeconds * 1000)}` : base
  }
  // Fixed "local" host + encoded path in the URL's path component. This
  // scheme is registered "standard", so a bare "echovault-audio://<encoded>"
  // would put the encoded path where the HOST goes and get mangled by host
  // canonicalization - a real, non-empty host segment sidesteps that
  // entirely (and empty-host handling varies between the legacy
  // registerBufferProtocol API and the modern protocol.handle API).
  return `echovault-audio://local/${encodeURIComponent(filePath)}`
}

// Live-adaptive loudness normalization (NOT true LUFS/EBU R128, and not a
// continuous compressor/leveler either): the analyser is sampled for a short
// window at the start of each track, one RMS-based gain is computed from
// that window, then held steady for the rest of the track — matching
// "normalize per track" semantics without needing the whole file decoded
// upfront. Upgrade path: replace with a proper ITU-R BS.1770 K-weighted
// loudness meter if perceptual accuracy becomes a requirement.
const TARGET_RMS_DBFS = -18
const NORMALIZATION_MEASURE_WINDOW_SEC = 1.5
// A boost is never allowed to push the measured peak past this (just under
// full scale), since there is no limiter after the gain stage to catch it.
const NORMALIZATION_PEAK_CEILING = 0.97
// Gain already worked out for tracks heard this session, so replaying one
// (or repeat-one) starts at its right level at once instead of re-measuring
// for 1.5 s with the previous track's level.
const NORMALIZATION_CACHE_LIMIT = 500

function gainDbFromRms(rms) {
  if (rms <= 0 || !isFinite(rms)) return 0 // silent/degenerate signal: no boost
  const measuredDb = 20 * Math.log10(rms)
  const gainDb = TARGET_RMS_DBFS - measuredDb
  return Math.max(-12, Math.min(12, gainDb))
}

/**
 * The original playback path: one persistent <audio> element feeding a Web
 * Audio graph. Created once per renderer (the element and graph are never
 * rebuilt, since createMediaElementSource can only be called once per element).
 *
 * @param {object} initial
 * @param {number} initial.volume          0..1, applied before first playback
 * @param {number[]} initial.eqGainsDb     one gain per EQ band, 0s when the EQ is off
 * @param {boolean} initial.normalizationEnabled
 * @param {string} initial.outputDeviceId  "" = system default
 */
export class WebAudioBackend extends PlaybackBackend {
  constructor({ volume, eqGainsDb, normalizationEnabled, outputDeviceId }) {
    super()

    // No forced sampleRate: matches the output device's native rate instead of
    // always resampling to a fixed 48kHz regardless of the device or source file.
    this.ctx = new AudioContext()
    this.gainNode = this.ctx.createGain() // master gain for volume
    this.gainNode.connect(this.ctx.destination)

    // Pre-gain stage for loudness normalization, applied before EQ so the tone
    // curve never skews the loudness estimate. Unity (1.0) when disabled.
    this.normalizationGain = this.ctx.createGain()

    // Persistent 10-band graphic EQ. Created once and reused across tracks like
    // gainNode above (AudioNodes other than sources aren't single-use).
    this.eqFilters = EQ_BANDS.map((freq) => {
      const filter = this.ctx.createBiquadFilter()
      filter.type = "peaking"
      filter.frequency.value = freq
      filter.Q.value = 1.4
      filter.gain.value = 0
      return filter
    })

    // Chain: el -> normalizationGain -> eq[0] -> ... -> eq[9] -> gainNode -> destination
    this.eqFilters.reduce((prev, node) => {
      prev.connect(node)
      return node
    }, this.normalizationGain)
    this.eqFilters[this.eqFilters.length - 1].connect(this.gainNode)

    // Streamed playback: a single persistent <audio> element (never recreated,
    // same pattern as gainNode/eqFilters above) whose src is swapped per track.
    // Replaces the old whole-file IPC-read + decodeAudioData() approach, so a
    // track no longer needs to be fully downloaded/decoded into memory before
    // playback can start.
    this.el = new Audio()
    this.el.crossOrigin = "anonymous" // pairs with the corsEnabled custom protocol, so AnalyserNode reads below aren't blocked as "tainted"
    const mediaSource = this.ctx.createMediaElementSource(this.el)
    mediaSource.connect(this.normalizationGain)

    // Parallel analysis tap for live loudness normalization — doesn't affect the
    // audible signal chain above, just reads from it.
    this.normalizerAnalyser = this.ctx.createAnalyser()
    this.normalizerAnalyser.fftSize = 2048
    mediaSource.connect(this.normalizerAnalyser)

    // Normalization measurement state
    this.normalizationEnabled = normalizationEnabled
    this.normMeasureSumSquares = 0
    this.normMeasureCount = 0
    this.normMeasureStartTime = 0
    this.normMeasurePeak = 0
    this.normSettled = true
    this.normTrackKey = null
    this.normGainCache = new Map()
    this.normSampleBuffer = new Float32Array(this.normalizerAnalyser.fftSize)

    // The gain node starts at 1.0 (full scale); apply the volume the UI shows
    // before first playback, or the slider says 50% while audio plays at 100%.
    this.gainNode.gain.value = volumeToGain(volume)

    // Apply persisted gains to the real nodes before first playback.
    this.eqFilters.forEach((filter, i) => {
      filter.gain.value = eqGainsDb[i]
    })

    // Output device selection, via the Audio Output Devices API
    // (AudioContext.setSinkId) — a direct Chromium/Web Audio feature, no manual
    // MediaStreamAudioDestinationNode/hidden-<audio> routing needed.
    if (outputDeviceId && typeof this.ctx.setSinkId === "function") {
      this.ctx.setSinkId(outputDeviceId).catch((err) => {
        console.warn("Saved output device unavailable, using default:", err)
      })
    }
  }

  // --- transport -----------------------------------------------------------

  load(filePath, { normalize = this.normalizationEnabled, knownDuration = null } = {}) {
    this.normalizationEnabled = normalize
    clearTimeout(this.seekTimer)
    this.#settleSeek()
    // Live Apple streams: where the stream starts (seconds into the track) and
    // the length the catalog gave us, since the element reports Infinity.
    this.streamOffset = 0
    this.streamId = appleCatalogId(filePath)
    this.streamDuration = this.streamId && knownDuration > 0 ? knownDuration : null
    this.el.pause()
    this.el.src = toStreamUrl(filePath)
    this.el.load()

    this.#beginNormalization(filePath)
    if (!this.normalizationEnabled) {
      this.normalizationGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.01)
    }
  }

  play() {
    return this.el.play()
  }

  pause() {
    this.el.pause()
  }

  seek(seconds) {
    if (this.streamId && this.streamDuration) {
      this.#seekLiveStream(seconds)
      return
    }
    // Setting currentTime on a native media element preserves play/pause
    // state on its own — no manual "was it playing" bookkeeping needed.
    this.el.currentTime = seconds
  }

  // A live stream can't be repositioned, so reopen it at the new offset. Rapid
  // seeks (keyboard repeat) are coalesced so only the last one opens a stream.
  #seekLiveStream(seconds) {
    const target = Math.max(0, Math.min(seconds, this.streamDuration - 0.5))
    this.seekTarget = target
    if (!this.seekPromise) this.seekPromise = new Promise((resolve) => (this.seekResolve = resolve))
    clearTimeout(this.seekTimer)
    this.seekTimer = setTimeout(() => {
      const wasPlaying = !this.el.paused || this.el.readyState < 3
      this.streamOffset = target
      this.seekTarget = null
      this.el.src = toStreamUrl(`apple://${this.streamId}`, target)
      this.el.load() // load() leaves the element paused
      if (wasPlaying) this.el.play().catch(() => {}).finally(() => this.#settleSeek())
      else this.#settleSeek()
    }, 200)
  }

  // A promise for "the reopened stream is playing again", or null when no seek
  // is pending. The store shows its loading state while it is outstanding.
  seekSettled() {
    return this.seekPromise || null
  }

  #settleSeek() {
    this.seekResolve?.()
    this.seekPromise = null
    this.seekResolve = null
  }

  get hasSource() {
    return !!this.el.src
  }

  // --- gapless ----------------------------------------------------------------

  // An <audio> element cannot join two files without a gap, so the store loads
  // each track when the last one ends.
  get supportsGapless() {
    return false
  }

  async setNext() {
    return false
  }

  onTrackChanged() {}

  // --- position ------------------------------------------------------------

  get currentTime() {
    if (this.seekTarget != null) return this.seekTarget
    return this.el.currentTime + (this.streamOffset || 0)
  }

  get duration() {
    return this.streamDuration ?? this.el.duration
  }

  poll({ normalize = this.normalizationEnabled } = {}) {
    this.normalizationEnabled = normalize
    this.#tickNormalizationMeasurement()
    return { currentTime: this.currentTime, duration: this.duration }
  }

  // --- events ----------------------------------------------------------------

  onEnded(handler) {
    this.el.onended = handler
  }

  onError(handler) {
    this.el.onerror = handler
  }

  getError() {
    const error = this.el.error
    return error ? { code: error.code, message: error.message } : null
  }

  // --- sound shaping ---------------------------------------------------------

  setVolume(volume) {
    this.gainNode.gain.setTargetAtTime(
      volumeToGain(volume),
      this.ctx.currentTime,
      0.01
    )
  }

  setEq(gainsDb) {
    this.eqFilters.forEach((filter, i) => {
      filter.gain.setTargetAtTime(gainsDb[i], this.ctx.currentTime, 0.01)
    })
  }

  setNormalization(enabled) {
    this.normalizationEnabled = enabled
    if (enabled) {
      this.#beginNormalization(this.normTrackKey)
    } else {
      this.normalizationGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.01)
    }
  }

  // --- output device ---------------------------------------------------------

  async setOutputDevice(deviceId) {
    if (typeof this.ctx.setSinkId !== "function") return
    await this.ctx.setSinkId(deviceId)
  }

  // The browser's mixer owns the device: no exclusive or bit-perfect choice.
  async setOutputMode() {}

  get outputInfo() {
    return null
  }

  onOutputInfo() {}

  get outputSampleRate() {
    return this.ctx.sampleRate
  }

  get outputState() {
    return this.ctx.state
  }

  resumeOutput() {
    return this.ctx.resume()
  }

  onOutputStateChange(handler) {
    this.ctx.onstatechange = handler
  }

  onOutputError(handler) {
    this.ctx.onerror = handler
  }

  // --- lifecycle -------------------------------------------------------------

  // Nothing can make the browser's audio stack permanently unavailable.
  onUnavailable() {}

  // The element and graph live as long as the renderer; just stop the sound.
  dispose() {
    this.el.pause()
  }

  // --- diagnostics -----------------------------------------------------------

  diagnostics() {
    return {
      outputState: this.ctx.state,
      outputSampleRate: this.ctx.sampleRate,
      outputTime: this.ctx.currentTime,
      hasSource: !!this.el.src,
      readyState: this.el.readyState,
      duration: this.el.duration,
    }
  }

  // --- loudness normalization ----------------------------------------------

  #resetNormalizationMeasurement() {
    this.normMeasureSumSquares = 0
    this.normMeasureCount = 0
    this.normMeasurePeak = 0
    this.normMeasureStartTime = this.ctx.currentTime
    this.normSettled = false
  }

  // Start (or skip) measuring for the track that is about to play.
  #beginNormalization(filePath) {
    this.normTrackKey = filePath
    const cached = this.normalizationEnabled
      ? this.normGainCache.get(filePath)
      : undefined
    if (cached === undefined) {
      this.#resetNormalizationMeasurement()
      return
    }
    this.normalizationGain.gain.setTargetAtTime(cached, this.ctx.currentTime, 0.01)
    this.normSettled = true
  }

  #rememberNormalizationGain(key, linear) {
    if (!key) return
    this.normGainCache.delete(key) // re-insert so the oldest entry is the stalest
    this.normGainCache.set(key, linear)
    if (this.normGainCache.size > NORMALIZATION_CACHE_LIMIT) {
      this.normGainCache.delete(this.normGainCache.keys().next().value)
    }
  }

  #tickNormalizationMeasurement() {
    if (!this.normalizationEnabled || this.normSettled) return

    this.normalizerAnalyser.getFloatTimeDomainData(this.normSampleBuffer)
    for (let i = 0; i < this.normSampleBuffer.length; i++) {
      const s = this.normSampleBuffer[i]
      this.normMeasureSumSquares += s * s
      const abs = Math.abs(s)
      if (abs > this.normMeasurePeak) this.normMeasurePeak = abs
    }
    this.normMeasureCount += this.normSampleBuffer.length

    const elapsed = this.ctx.currentTime - this.normMeasureStartTime
    if (elapsed < NORMALIZATION_MEASURE_WINDOW_SEC || this.normMeasureCount === 0) {
      return
    }

    const rms = Math.sqrt(this.normMeasureSumSquares / this.normMeasureCount)
    let linear = Math.pow(10, gainDbFromRms(rms) / 20)
    // Only boosts can clip: keep the loudest sample heard under full scale.
    if (linear > 1 && this.normMeasurePeak > 0) {
      linear = Math.max(
        1,
        Math.min(linear, NORMALIZATION_PEAK_CEILING / this.normMeasurePeak)
      )
    }
    this.normalizationGain.gain.setTargetAtTime(linear, this.ctx.currentTime, 0.3)
    this.#rememberNormalizationGain(this.normTrackKey, linear)
    this.normSettled = true
  }
}
