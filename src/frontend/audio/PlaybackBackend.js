// The seam between the player store (queue, shuffle, scrobbling, UI state) and
// whatever actually makes sound. Today that is WebAudioBackend (<audio> + Web
// Audio graph); the native engine gets its own implementation later.
//
// The store owns *what* plays and *when*; a backend owns *how* it is decoded,
// processed and sent to the output device. Backends never touch the store.
//
// Units: positions and durations in seconds, volume 0..1 as shown in the UI
// (the backend applies whatever taper it needs), EQ gains in dB.

export class PlaybackBackend {
  // --- transport -----------------------------------------------------------

  /**
   * Point the backend at a file, dropping whatever was loaded. Does not start
   * playback. `normalize` is the store's current normalization setting.
   */
  load(_filePath, _options) {
    throw new Error("PlaybackBackend.load not implemented")
  }

  /** Start or resume playback. Rejects if the track cannot be played. */
  async play() {
    throw new Error("PlaybackBackend.play not implemented")
  }

  pause() {
    throw new Error("PlaybackBackend.pause not implemented")
  }

  /** Jump to `seconds` in the loaded track, keeping the play/pause state. */
  seek(_seconds) {
    throw new Error("PlaybackBackend.seek not implemented")
  }

  /** True once a file has been loaded (so play() can resume instead of reloading). */
  get hasSource() {
    throw new Error("PlaybackBackend.hasSource not implemented")
  }

  // --- gapless ----------------------------------------------------------------

  /** True if this backend can join the next track without a gap (setNext works). */
  get supportsGapless() {
    throw new Error("PlaybackBackend.supportsGapless not implemented")
  }

  /**
   * Queue the track that should follow the loaded one (null clears it). When
   * the loaded track has been played out, the backend carries straight on
   * with it and calls the onTrackChanged handler; no onEnded in between.
   * Resolves true if the track was queued, false if it could not be (the
   * store then simply loads it when the current one ends).
   */
  async setNext(_filePath, _options) {
    throw new Error("PlaybackBackend.setNext not implemented")
  }

  /** The queued track has started playing: handler(filePath). */
  onTrackChanged(_handler) {
    throw new Error("PlaybackBackend.onTrackChanged not implemented")
  }

  // --- position ------------------------------------------------------------

  /** Current position in seconds. */
  get currentTime() {
    throw new Error("PlaybackBackend.currentTime not implemented")
  }

  /** Track length in seconds; NaN/Infinity while unknown. */
  get duration() {
    throw new Error("PlaybackBackend.duration not implemented")
  }

  /**
   * Called by the store roughly every 200 ms while playing. Returns the
   * current { currentTime, duration } and lets a backend do its periodic
   * housekeeping (`normalize` is the store's current normalization setting).
   * A push-style `onPosition` replaces this when a backend can only report
   * position via events (the native engine).
   */
  poll(_options) {
    throw new Error("PlaybackBackend.poll not implemented")
  }

  // --- events (one handler each; pass null to clear) -------------------------

  /** The loaded track played to its end. */
  onEnded(_handler) {
    throw new Error("PlaybackBackend.onEnded not implemented")
  }

  /** A fatal error after playback had started (decode/IO failure, file gone). */
  onError(_handler) {
    throw new Error("PlaybackBackend.onError not implemented")
  }

  /** Details of the most recent error as { code, message }, or null. */
  getError() {
    throw new Error("PlaybackBackend.getError not implemented")
  }

  // --- sound shaping ---------------------------------------------------------

  /** Master volume, 0..1 as shown in the UI. */
  setVolume(_volume) {
    throw new Error("PlaybackBackend.setVolume not implemented")
  }

  /** Per-band EQ gains in dB, already zeroed by the caller when the EQ is off. */
  setEq(_gainsDb) {
    throw new Error("PlaybackBackend.setEq not implemented")
  }

  /** Switch loudness normalization on or off. */
  setNormalization(_enabled) {
    throw new Error("PlaybackBackend.setNormalization not implemented")
  }

  // --- output device ---------------------------------------------------------

  /** Route output to a device id ("" = system default). Rejects if it fails. */
  async setOutputDevice(_deviceId) {
    throw new Error("PlaybackBackend.setOutputDevice not implemented")
  }

  /**
   * Choose how the device is opened: mode "shared" or "exclusive", and whether
   * to skip volume, EQ and ReplayGain when the stream reaches the device as
   * decoded (bit-perfect). Backends without the choice ignore it.
   */
  async setOutputMode(_mode, _bitPerfect) {}

  /**
   * What the device was actually opened as, or null if unknown:
   * { deviceName, mode, sampleRate, bitDepth, float, channels, converting,
   *   bitPerfect, fallbackReason }.
   */
  get outputInfo() {
    return null
  }

  /** The device was (re)opened; the handler gets the new outputInfo. */
  onOutputInfo(_handler) {}

  /** Sample rate the output device runs at. */
  get outputSampleRate() {
    throw new Error("PlaybackBackend.outputSampleRate not implemented")
  }

  /** "running", "suspended" or "closed". */
  get outputState() {
    throw new Error("PlaybackBackend.outputState not implemented")
  }

  /** Try to bring a suspended output back. */
  async resumeOutput() {
    throw new Error("PlaybackBackend.resumeOutput not implemented")
  }

  /** Output state changed (device dropped, system suspend). */
  onOutputStateChange(_handler) {
    throw new Error("PlaybackBackend.onOutputStateChange not implemented")
  }

  /** The output reported an error. */
  onOutputError(_handler) {
    throw new Error("PlaybackBackend.onOutputError not implemented")
  }

  // --- lifecycle -------------------------------------------------------------

  /**
   * The backend can no longer play and will not recover on its own (the native
   * engine crashed for good). The store switches to another backend. The web
   * backend never fires this.
   */
  onUnavailable(_handler) {}

  /** Release what the backend holds (listeners, processes). Safe to call twice. */
  dispose() {}

  // --- diagnostics -----------------------------------------------------------

  /** Plain-object snapshot for the "check audio memory" log. */
  diagnostics() {
    throw new Error("PlaybackBackend.diagnostics not implemented")
  }
}
