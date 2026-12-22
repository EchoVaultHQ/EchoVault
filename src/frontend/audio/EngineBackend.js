import { PlaybackBackend } from "./PlaybackBackend.js"

// MediaError codes, so the store's existing failure messages work unchanged.
const MEDIA_ERR = { NETWORK: 2, DECODE: 3, SRC_NOT_SUPPORTED: 4 }

/** Engine error code -> the MediaError-shaped { code, message } the store expects. */
export function toMediaError(code, message) {
  switch (code) {
    case "file_not_found":
      return { code: MEDIA_ERR.NETWORK, message: message || "file not found" }
    case "unsupported_format":
      // The store keys its "format isn't supported" toast on this text.
      return { code: MEDIA_ERR.SRC_NOT_SUPPORTED, message: `DECODER_ERROR_NOT_SUPPORTED: ${message || code}` }
    case "decode_failed":
      return { code: MEDIA_ERR.DECODE, message: message || "decode failed" }
    default:
      return { code: 0, message: message ? `${code}: ${message}` : String(code) }
  }
}

/** The engine's `output_info` event in the shape the app uses. */
export function toOutputInfo(ev) {
  return {
    deviceName: ev.device_name || "",
    mode: ev.mode === "exclusive" ? "exclusive" : "shared",
    sampleRate: ev.sample_rate || 0,
    bitDepth: ev.bit_depth || 0,
    float: !!ev.float,
    channels: ev.channels || 0,
    converting: !!ev.converting,
    bitPerfect: !!ev.bit_perfect,
    fallbackReason: ev.fallback_reason || "",
    ...(ev.dop ? { dop: true } : {}),
  }
}

/**
 * Electron's IPC copies arguments with the structured clone algorithm, which
 * refuses a Vue reactive Proxy ("An object could not be cloned"). Store state
 * is reactive, so every request body is turned into plain JSON data first.
 */
function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

/**
 * Plays through the native engine (a separate process, see the echovault-engine
 * repo), reached over IPC as `window.api.engine`. The engine does the decoding,
 * the equaliser, ReplayGain and the output; this class only turns the store's
 * calls into protocol requests and the engine's events back into the callbacks
 * the store expects.
 *
 * Requests run one after another, so a `load` is always finished before the
 * `play` or `seek` that follows it.
 *
 * @param {object} api   window.api.engine
 * @param {object} initial  { volume, eqGainsDb, normalizationEnabled, outputDeviceId }
 */
export class EngineBackend extends PlaybackBackend {
  #api
  #unsubscribe = []
  #chain = Promise.resolve()
  #loadResult = Promise.resolve()
  /** track_changed events still owed for loads that were sent (see #handleEvent). */
  #pendingChanges = 0

  #position = 0
  #duration = NaN
  #hasSource = false
  #lastError = null
  #state = "ready"

  /** The file the engine has been told to play after this one, or null. */
  #queuedPath = null

  #onTrackChanged = null
  #onEnded = null
  #onError = null
  #onOutputStateChange = null
  #onOutputError = null
  #onUnavailable = null
  #onOutputInfo = null
  #onSpectrum = null

  /** The device id last accepted ("" = system default) and what the engine opened. */
  #device = ""
  #outputInfo = null

  constructor(api, { volume, eqGainsDb, normalizationEnabled, outputDeviceId, outputMode = "shared", bitPerfect = false, dop = false }) {
    super()
    this.#api = api
    this.#unsubscribe.push(api.onEvent((ev) => this.#handleEvent(ev)))
    this.#unsubscribe.push(api.onState((change) => this.#handleState(change)))

    // The engine starts flat, at full volume, with no ReplayGain: bring it to
    // what the UI shows before the first track.
    this.setVolume(volume)
    this.setEq(eqGainsDb)
    this.setNormalization(normalizationEnabled)
    if (outputMode !== "shared" || bitPerfect) {
      // One request carries the device too, so the device opens once.
      this.#device = outputDeviceId || ""
      this.setOutputMode(outputMode, bitPerfect, dop).catch(() => {})
    } else if (outputDeviceId) {
      this.setOutputDevice(outputDeviceId).catch(() => {})
    }
  }

  // --- requests --------------------------------------------------------------

  /** Queue a request behind the earlier ones. Resolves to { ok, reply | code, message }. */
  #request(cmd, fields) {
    return this.#enqueue(() => this.#api.request(cmd, plain(fields)))
  }

  #enqueue(run) {
    const result = this.#chain.then(run, run)
    this.#chain = result.catch(() => {})
    return result
  }

  /** A request nobody waits for (pause, volume, ...): report a failure instead of dropping it. */
  #fire(cmd, fields) {
    this.#request(cmd, fields)
      .then((r) => {
        if (!r.ok) window.api?.warn?.(`engine :: ${cmd} failed :: ${r.code}: ${r.message}`)
      })
      .catch((err) => window.api?.warn?.(`engine :: ${cmd} failed :: ${err.message}`))
  }

  // --- transport -------------------------------------------------------------

  /**
   * `replayGain` ({ track_gain_db, track_peak, album_gain_db, album_peak }, any
   * subset) is what the app measured for a file with the loudness scan. The
   * engine uses it in place of the tags the file carries; it only matters while
   * normalization is on.
   */
  load(filePath, { replayGain } = {}) {
    this.#hasSource = true
    this.#queuedPath = null // a load clears the engine's queue
    this.#position = 0
    this.#duration = NaN
    this.#lastError = null
    this.#pendingChanges += 1
    this.#loadResult = this.#request("load", replayGain ? { path: filePath, replay_gain: replayGain } : { path: filePath }).then((r) => {
      if (!r.ok) {
        // A failed load leaves nothing loaded and sends no track_changed.
        this.#pendingChanges = Math.max(0, this.#pendingChanges - 1)
        this.#lastError = toMediaError(r.code, r.message)
      }
      return r
    })
    // play() reports the failure; nobody else should see an unhandled rejection.
    this.#loadResult.catch(() => {})
  }

  async play() {
    // Take a place in the queue now, so a seek asked for right after play()
    // stays behind it; the failed-load check happens when it is its turn.
    const r = await this.#enqueue(async () => {
      const loaded = await this.#loadResult
      return loaded.ok ? this.#api.request("play", undefined) : loaded
    })
    if (!r.ok) {
      this.#lastError = toMediaError(r.code, r.message)
      throw Object.assign(new Error(r.message || r.code), { code: r.code })
    }
  }

  pause() {
    this.#fire("pause")
  }

  seek(seconds) {
    this.#position = seconds
    this.#fire("seek", { position_ms: Math.max(0, Math.round(seconds * 1000)) })
  }

  get hasSource() {
    return this.#hasSource
  }

  // --- gapless ---------------------------------------------------------------

  get supportsGapless() {
    return true
  }

  async setNext(filePath, { replayGain } = {}) {
    const path = filePath || null
    const r = await this.#request("set_next", path && replayGain ? { path, replay_gain: replayGain } : { path })
    if (!r.ok) {
      // The engine keeps whatever was queued before; the store falls back to
      // loading the track when this one ends.
      this.#queuedPath = null
      window.api?.warn?.(`engine :: set_next failed :: ${r.code}: ${r.message}`)
      return false
    }
    this.#queuedPath = path
    return path !== null
  }

  onTrackChanged(handler) {
    this.#onTrackChanged = handler
  }

  // --- position --------------------------------------------------------------

  get currentTime() {
    return this.#position
  }

  get duration() {
    return this.#duration
  }

  poll() {
    return { currentTime: this.#position, duration: this.#duration }
  }

  // --- events ----------------------------------------------------------------

  onEnded(handler) {
    this.#onEnded = handler
  }

  onError(handler) {
    this.#onError = handler
  }

  getError() {
    return this.#lastError
  }

  #handleEvent(ev) {
    switch (ev?.event) {
      case "track_changed":
        // Owed to a load we sent: that track is now ready.
        if (this.#pendingChanges > 0) {
          this.#pendingChanges -= 1
          return
        }
        // Otherwise the engine reached the end of the track and carried on
        // with the one we queued: same output stream, no gap, no `ended`.
        if (this.#queuedPath !== null) {
          const path = this.#queuedPath
          this.#queuedPath = null
          this.#position = 0
          this.#duration = NaN // the next position event brings the new length
          this.#onTrackChanged?.(path)
        }
        return
      case "position":
        // Until the track we asked for has started, positions belong to the last one.
        if (this.#pendingChanges > 0) return
        this.#position = ev.position_ms / 1000
        if (ev.duration_ms > 0) this.#duration = ev.duration_ms / 1000
        return
      case "output_info":
        this.#outputInfo = toOutputInfo(ev)
        this.#onOutputInfo?.(this.#outputInfo)
        return
      case "spectrum":
        this.#onSpectrum?.(ev.bands)
        return
      case "ended":
        if (this.#pendingChanges > 0) return
        this.#onEnded?.()
        return
      case "error":
        // Only unsolicited errors arrive here; a failed request comes back as its reply.
        this.#lastError = toMediaError(ev.code, ev.message)
        if (ev.code === "device_failed") this.#onOutputError?.()
        else this.#onError?.()
        return
      default:
        // Unknown events are ignored, as the protocol requires.
    }
  }

  #handleState({ state, reason }) {
    const previous = this.#state
    this.#state = state
    if (state === "ready" && previous !== "ready") {
      // The engine came back after a crash with nothing loaded and default
      // settings: whatever played is gone. The store reloads on its error path.
      this.#hasSource = false
      this.#queuedPath = null
      this.#onOutputStateChange?.()
      return
    }
    if (state === "restarting") {
      this.#lastError = { code: 0, message: `the audio engine stopped (${reason || "crashed"})` }
      this.#onOutputStateChange?.()
    }
    if (state === "failed" || state === "unavailable") {
      this.#lastError = { code: 0, message: `the audio engine is unavailable (${reason || state})` }
      this.#onUnavailable?.(reason || state)
    }
  }

  // --- sound shaping ---------------------------------------------------------

  setVolume(volume) {
    // The engine applies the same cubic taper as the web path.
    this.#fire("set_volume", { volume })
  }

  setEq(gainsDb) {
    this.#fire("set_eq", { gains_db: gainsDb })
  }

  setNormalization(enabled) {
    // The engine levels tracks that carry ReplayGain tags. Untagged files play
    // as they are for now (loudness scanning comes with the library scan).
    this.#fire("set_replaygain", { mode: enabled ? "track" : "off", preamp_db: 0 })
  }

  // --- output device ---------------------------------------------------------

  async setOutputDevice(deviceId) {
    const r = await this.#request("set_device", { device: deviceId || null })
    if (!r.ok) throw new Error(r.message || r.code)
    this.#device = deviceId || ""
  }

  async setOutputMode(mode, bitPerfect = false, dop = false) {
    const r = await this.#request("set_output", {
      device: this.#device || null,
      mode,
      bit_perfect: !!bitPerfect,
      // Left out when off, so an engine without DoP sees the request it knows.
      ...(dop ? { dop: true } : {}),
    })
    if (!r.ok) throw new Error(r.message || r.code)
  }

  get outputInfo() {
    return this.#outputInfo
  }

  onOutputInfo(handler) {
    this.#onOutputInfo = handler
  }

  get outputSampleRate() {
    // What the device runs at, from the engine's last `output_info`.
    return this.#outputInfo?.sampleRate ?? 0
  }

  get outputState() {
    return this.#state === "ready" ? "running" : "suspended"
  }

  async resumeOutput() {}

  onOutputStateChange(handler) {
    this.#onOutputStateChange = handler
  }

  onOutputError(handler) {
    this.#onOutputError = handler
  }

  onUnavailable(handler) {
    this.#onUnavailable = handler
  }

  // --- analysis --------------------------------------------------------------

  /**
   * Peak levels (0 to 1) along a file, or [] when the engine cannot say. It
   * decodes the whole file, so it stays out of the request queue: a `pause`
   * must not wait for it.
   */
  async waveform(filePath, points) {
    try {
      const r = await this.#api.request("analyze", { path: filePath, points })
      return r.ok ? (r.reply?.waveform ?? []) : []
    } catch {
      return []
    }
  }

  setSpectrum(bands) {
    this.#fire("set_spectrum", { bands })
  }

  onSpectrum(handler) {
    this.#onSpectrum = handler
  }

  // --- lifecycle -------------------------------------------------------------

  dispose() {
    this.#unsubscribe.splice(0).forEach((off) => off())
    this.#onEnded = this.#onError = this.#onOutputStateChange = this.#onTrackChanged = null
    this.#onOutputError = this.#onUnavailable = this.#onOutputInfo = this.#onSpectrum = null
    // No stop command: whoever disposes the backend stops the engine process,
    // which silences it. A command sent now would only fail ("not running").
  }

  // --- diagnostics -----------------------------------------------------------

  diagnostics() {
    return {
      backend: "native",
      // The same fields the web backend reports, which the audio memory log reads.
      outputState: this.outputState,
      outputSampleRate: this.outputSampleRate,
      outputMode: this.#outputInfo?.mode ?? "",
      bitPerfect: this.#outputInfo?.bitPerfect ?? false,
      outputTime: 0,
      readyState: 0,
      engineState: this.#state,
      hasSource: this.#hasSource,
      position: this.#position,
      duration: this.#duration,
      pendingChanges: this.#pendingChanges,
    }
  }
}
