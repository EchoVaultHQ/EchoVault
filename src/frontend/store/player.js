import { defineStore } from "pinia"
import { toRaw } from "vue"
import { EQ_BANDS, EQ_PRESETS } from "../utils/eqPresets.js"
import { describePlaybackFailure, mediaErrorLabel } from "../utils/playbackErrors.js"

// No forced sampleRate: matches the output device's native rate instead of
// always resampling to a fixed 48kHz regardless of the device or source file.
const audioCtx = new AudioContext()
const gainNode = audioCtx.createGain() // master gain for volume
gainNode.connect(audioCtx.destination)

// Pre-gain stage for loudness normalization, applied before EQ so the tone
// curve never skews the loudness estimate. Unity (1.0) when disabled.
const normalizationGain = audioCtx.createGain()

// Persistent 10-band graphic EQ. Created once and reused across tracks like
// gainNode above (AudioNodes other than sources aren't single-use).
const eqFilters = EQ_BANDS.map((freq) => {
  const filter = audioCtx.createBiquadFilter()
  filter.type = "peaking"
  filter.frequency.value = freq
  filter.Q.value = 1.4
  filter.gain.value = 0
  return filter
})

// Chain: audioEl -> normalizationGain -> eq[0] -> ... -> eq[9] -> gainNode -> destination
eqFilters.reduce((prev, node) => {
  prev.connect(node)
  return node
}, normalizationGain)
eqFilters[eqFilters.length - 1].connect(gainNode)

// Streamed playback: a single persistent <audio> element (never recreated,
// same pattern as gainNode/eqFilters above) whose src is swapped per track.
// Replaces the old whole-file IPC-read + decodeAudioData() approach, so a
// track no longer needs to be fully downloaded/decoded into memory before
// playback can start. createMediaElementSource can only be called once per
// element, which is exactly why it's created once here rather than per-track.
const audioEl = new Audio()
audioEl.crossOrigin = "anonymous" // pairs with the corsEnabled custom protocol, so AnalyserNode reads below aren't blocked as "tainted"
const mediaSource = audioCtx.createMediaElementSource(audioEl)
mediaSource.connect(normalizationGain)

// Parallel analysis tap for live loudness normalization — doesn't affect the
// audible signal chain above, just reads from it.
const normalizerAnalyser = audioCtx.createAnalyser()
normalizerAnalyser.fftSize = 2048
mediaSource.connect(normalizerAnalyser)

// Identifies the most recent playTrack() call. audioEl.load() aborts any
// in-flight play() promise, so a rapid skip makes the previous call fail; each
// call compares its token against this to know it has been superseded.
let playRequestId = 0

function pushTrayUpdate(track, isPlaying, shuffleEnabled) {
  window.api.updateTrayNowPlaying({
    title: track?.title || "",
    artist: track?.artist || "",
    cover: track?.cover || "",
    isPlaying,
    shuffleEnabled,
  })
}

function toStreamUrl(filePath) {
  // Fixed "local" host + encoded path in the URL's path component. This
  // scheme is registered "standard", so a bare "echovault-audio://<encoded>"
  // would put the encoded path where the HOST goes and get mangled by host
  // canonicalization - a real, non-empty host segment sidesteps that
  // entirely (and empty-host handling varies between the legacy
  // registerBufferProtocol API and the modern protocol.handle API).
  return `echovault-audio://local/${encodeURIComponent(filePath)}`
}

function readPersistedBands() {
  try {
    const raw = localStorage.getItem("eqBands")
    if (raw === null) return null
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length === EQ_BANDS.length) {
      return parsed
    }
    return null
  } catch (e) {
    console.warn("Failed to parse persisted eqBands, using defaults:", e)
    return null
  }
}

const initialEqEnabled = localStorage.getItem("eqEnabled") !== "false" // default true
const initialEqPreset = localStorage.getItem("eqPreset") || "Flat"
const initialEqBands = readPersistedBands() || EQ_PRESETS.Flat.slice()
const initialNormalizationEnabled =
  localStorage.getItem("normalizationEnabled") === "true" // default false

// Cubic taper approximates perceived loudness so the slider's range feels
// even, instead of most change being audible only near the top.
function volumeToGain(volume) {
  return volume === 0 ? 0 : Math.pow(volume, 3)
}

function readPersistedVolume(key, fallback) {
  const raw = localStorage.getItem(key)
  if (raw === null) return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.min(parsed, 1))
}

const initialVolume = readPersistedVolume("volume", 0.5)
const initialPreviousVolume = readPersistedVolume("previousVolume", 0.5)

// The gain node starts at 1.0 (full scale); apply the volume the UI shows
// before first playback, or the slider says 50% while audio plays at 100%.
gainNode.gain.value = volumeToGain(initialVolume)

// Apply persisted gains to the real nodes before first playback.
eqFilters.forEach((filter, i) => {
  filter.gain.value = initialEqEnabled ? initialEqBands[i] : 0
})

// Output device selection, via the Audio Output Devices API
// (AudioContext.setSinkId) — a direct Chromium/Web Audio feature, no manual
// MediaStreamAudioDestinationNode/hidden-<audio> routing needed. "" means
// the system default device.
const initialOutputDeviceId = localStorage.getItem("outputDeviceId") || ""
if (initialOutputDeviceId && typeof audioCtx.setSinkId === "function") {
  audioCtx.setSinkId(initialOutputDeviceId).catch((err) => {
    console.warn("Saved output device unavailable, using default:", err)
  })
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
let normMeasureSumSquares = 0
let normMeasureCount = 0
let normMeasureStartTime = 0
let normMeasurePeak = 0
let normSettled = true
let normTrackKey = null
// A boost is never allowed to push the measured peak past this (just under
// full scale), since there is no limiter after the gain stage to catch it.
const NORMALIZATION_PEAK_CEILING = 0.97
// Gain already worked out for tracks heard this session, so replaying one
// (or repeat-one) starts at its right level at once instead of re-measuring
// for 1.5 s with the previous track's level.
const NORMALIZATION_CACHE_LIMIT = 500
const normGainCache = new Map()
const normSampleBuffer = new Float32Array(normalizerAnalyser.fftSize)

function gainDbFromRms(rms) {
  if (rms <= 0 || !isFinite(rms)) return 0 // silent/degenerate signal: no boost
  const measuredDb = 20 * Math.log10(rms)
  const gainDb = TARGET_RMS_DBFS - measuredDb
  return Math.max(-12, Math.min(12, gainDb))
}

function resetNormalizationMeasurement() {
  normMeasureSumSquares = 0
  normMeasureCount = 0
  normMeasurePeak = 0
  normMeasureStartTime = audioCtx.currentTime
  normSettled = false
}

// Start (or skip) measuring for the track that is about to play.
function beginNormalization(filePath, normalizationEnabled) {
  normTrackKey = filePath
  const cached = normalizationEnabled ? normGainCache.get(filePath) : undefined
  if (cached === undefined) {
    resetNormalizationMeasurement()
    return
  }
  normalizationGain.gain.setTargetAtTime(cached, audioCtx.currentTime, 0.01)
  normSettled = true
}

function rememberNormalizationGain(key, linear) {
  if (!key) return
  normGainCache.delete(key) // re-insert so the oldest entry is the stalest
  normGainCache.set(key, linear)
  if (normGainCache.size > NORMALIZATION_CACHE_LIMIT) {
    normGainCache.delete(normGainCache.keys().next().value)
  }
}

function tickNormalizationMeasurement(normalizationEnabled) {
  if (!normalizationEnabled || normSettled) return

  normalizerAnalyser.getFloatTimeDomainData(normSampleBuffer)
  for (let i = 0; i < normSampleBuffer.length; i++) {
    const s = normSampleBuffer[i]
    normMeasureSumSquares += s * s
    const abs = Math.abs(s)
    if (abs > normMeasurePeak) normMeasurePeak = abs
  }
  normMeasureCount += normSampleBuffer.length

  const elapsed = audioCtx.currentTime - normMeasureStartTime
  if (elapsed < NORMALIZATION_MEASURE_WINDOW_SEC || normMeasureCount === 0) return

  const rms = Math.sqrt(normMeasureSumSquares / normMeasureCount)
  let linear = Math.pow(10, gainDbFromRms(rms) / 20)
  // Only boosts can clip: keep the loudest sample heard under full scale.
  if (linear > 1 && normMeasurePeak > 0) {
    linear = Math.max(1, Math.min(linear, NORMALIZATION_PEAK_CEILING / normMeasurePeak))
  }
  normalizationGain.gain.setTargetAtTime(linear, audioCtx.currentTime, 0.3)
  rememberNormalizationGain(normTrackKey, linear)
  normSettled = true
}

// How long to wait for AudioContext.resume() after the output was interrupted
// (e.g. a Bluetooth device dropped) before giving up on it.
const OUTPUT_RESUME_TIMEOUT_MS = 1500

// Uniform (Fisher-Yates) shuffle of queue indices. When `anchorIndex` is a
// valid index it is pinned to the front, so the track you're on plays first
// and every other track still comes after it (none are skipped).
function buildShuffleOrder(length, anchorIndex = -1) {
  const hasAnchor = anchorIndex >= 0 && anchorIndex < length
  const rest = []
  for (let i = 0; i < length; i++) {
    if (!hasAnchor || i !== anchorIndex) rest.push(i)
  }
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return hasAnchor ? [anchorIndex, ...rest] : rest
}

function isPermutation(order, length) {
  if (!Array.isArray(order) || order.length !== length) return false
  const seen = new Set()
  for (const i of order) {
    if (!Number.isInteger(i) || i < 0 || i >= length || seen.has(i)) return false
    seen.add(i)
  }
  return true
}

// The queue array the current shuffleOrder was built for. Views replace the
// queue with `player.queue = [...]`, which gives a new array; comparing the
// raw reference tells us the order no longer belongs to it.
let shuffledQueue = null

export const usePlayerStore = defineStore("player", {
  state: () => ({
    currentTrack: {},
    isPlaying: false,
    lyrics: null,
    showLyricsPanel: false,
    cacheStats: {
      hits: 0,
      misses: 0,
    },
    queue: [], // Track queue
    currentIndex: 0, // curr track index in queue
    volume: initialVolume, // 0 - 1 , default 0.5, persisted
    previousVolume: initialPreviousVolume, // remembered for mute/unmute, persisted
    likedUpdated: 0,
    repeatMode: "off", // 'off', 'all', 'one'
    shuffleEnabled: false,
    playHistory: [], // For  shuffle
    queueSource: "all", // 'all', 'artist', 'liked'
    progress: 0, // 0–1 normalized progress
    duration: 0, // total duration in seconds
    currentTime: 0, // current playback position
    scrobbleSent: false, // whether the current play has already been scrobbled to Last.fm
    shuffleOrder: [], // shuffled indices
    originalOrder: [], // original order for restoring
    eqEnabled: initialEqEnabled,
    eqPreset: initialEqPreset, // preset name, or "Custom"
    eqBands: initialEqBands, // 10 dB values, -12..12, aligned to EQ_BANDS
    normalizationEnabled: initialNormalizationEnabled,
    outputDeviceId: initialOutputDeviceId, // '' = system default
    outputDevices: [], // populated at runtime via refreshOutputDevices()
    outputSampleRate: audioCtx.sampleRate, // what the device actually runs at
  }),
  getters: {
    hasNext: (state) => state.currentIndex < state.queue.length - 1,
    hasPrevious: (state) => state.currentIndex > 0,
    queueLength: (state) => state.queue.length,
  },
  actions: {
    async setTrack(track, addToQueue = true) {
      const clonedTrack = { ...track } // Make a copy
      this.currentTrack = clonedTrack
      this.lyrics = null // Reset lyrics
      this.scrobbleSent = false
      this.getLyrics() // Fire-and-forget, don't block playback start
      this.isPlaying = true
      pushTrayUpdate(clonedTrack, true, this.shuffleEnabled)

      // Add to queue
      if (addToQueue) {
        const existingIndex = this.queue.findIndex(
          (t) => t.file_path === track.file_path
        )

        if (existingIndex === -1) {
          // add it
          this.queue.push({ ...track })
          this.currentIndex = this.queue.length - 1
        } else {
          // just update index
          this.currentIndex = existingIndex
        }
      }

      // The queue may just have changed (a view replaced it, or this track
      // was appended); make sure shuffle positions still describe it.
      this.syncShuffleOrder()

      // Play track. Stats below are only for tracks that actually started:
      // a failed, skipped-past or replaced track must not be counted.
      const started = await this.playTrack(track.file_path)
      if (!started) return

      await this.reportPlayStarted(track)
    },

    // Stats for a track that has actually started playing (first play or a
    // repeat-one replay): Last.fm now-playing and the play count.
    async reportPlayStarted(track) {
      // Last.fm now-playing update (fire-and-forget, no-op if not connected)
      if (track.artist && track.title) {
        window.api.lastfmNowPlaying({
          artist: track.artist,
          title: track.title,
          album: track.album,
          duration: track.duration,
        })
      }

      // Increment play count
      if (track.id) {
        try {
          await window.api.incrementPlayCount(track.id)
          window.api.info(`Play count incremented for: ${track.title}`)
        } catch (err) {
          console.warn("Failed to increment play count:", err)
        }
      }
    },

    // Resolves true only if this call's track actually started playing; false
    // if it failed or was superseded by a newer track/pause before starting.
    async playTrack(filePath) {
      const requestId = ++playRequestId
      try {
        window.api.info(`player :: playing ${filePath}`)

        // Drop the previous track's handler so its late events can't act on
        // this one; the catch below covers failures while this track loads.
        audioEl.onerror = null
        this.bindAudioOutputEvents()
        audioEl.pause()
        audioEl.src = toStreamUrl(filePath)
        audioEl.load()

        beginNormalization(filePath, this.normalizationEnabled)
        if (!this.normalizationEnabled) {
          normalizationGain.gain.setTargetAtTime(1.0, audioCtx.currentTime, 0.01)
        }

        if (audioCtx.state === "suspended") await audioCtx.resume()
        if (requestId !== playRequestId) return false
        await audioEl.play()
        if (requestId !== playRequestId) return false

        this.currentTime = 0
        this.progress = 0
        this.duration = isFinite(audioEl.duration) ? audioEl.duration : 0
        this.startProgressUpdater()
        this.isPlaying = true

        // Fatal decode/IO errors that surface after play() has already
        // resolved (corrupt data mid-file, file deleted, drive disconnected).
        audioEl.onerror = () => {
          if (requestId !== playRequestId) return
          this.handlePlaybackFailure(requestId, "mid-playback")
        }

        // Handle track end
        audioEl.onended = async () => {
          window.api.info("Track ended")

          if (this.repeatMode === "one") {
            audioEl.currentTime = 0
            try {
              await audioEl.play()
            } catch (err) {
              if (requestId !== playRequestId || err?.name === "AbortError") return
              await this.handlePlaybackFailure(requestId, "load", err)
              return
            }
            if (requestId !== playRequestId) return
            // Each replay is a new listen: scrobble it, count it.
            this.scrobbleSent = false
            await this.reportPlayStarted(this.currentTrack)
            return
          }

          let hasNext = await this.playNext()

          // Repeat-all: wrap back to the start of the queue instead of stopping
          if (!hasNext && this.repeatMode === "all" && this.queue.length > 0) {
            const order = this.shuffleEnabled ? this.shuffleOrder : null
            this.currentIndex = 0
            const firstTrack = order?.length
              ? this.queue[order[0]]
              : this.queue[0]
            await this.setTrack(firstTrack, false)
            hasNext = true
          }

          // Only set to false if no next track
          if (!hasNext) {
            this.isPlaying = false
            window.api.info("Queue finished")
          }
        }
        return true
      } catch (err) {
        // A newer track took over the element, or the user paused while it
        // was still loading: the interrupted play() is not a playback failure.
        if (requestId !== playRequestId || err?.name === "AbortError") return false

        await this.handlePlaybackFailure(requestId, "load", err)
        return false
      }
    },

    // Output-device problems (Bluetooth drop, unplugged DAC, system audio
    // suspend) leave the element "playing" into a dead output. Arm the
    // handlers whenever playback starts or resumes; assigning the same
    // handlers again is harmless, like onended/onerror above.
    bindAudioOutputEvents() {
      audioCtx.onstatechange = () => this.handleContextStateChange()
      audioCtx.onerror = () => this.handleOutputError()
      if (navigator.mediaDevices) {
        navigator.mediaDevices.ondevicechange = () => this.handleDeviceChange()
      }
    },

    // The context left "running" while the UI says playing. Try to bring it
    // back (a device switch often suspends it briefly); if that fails, make
    // the UI tell the truth instead of showing a silent "playing" state.
    async handleContextStateChange() {
      const state = audioCtx.state
      if (state === "running" || !this.isPlaying) return

      window.api.warn?.(`player :: audio context became ${state} while playing`)

      if (state !== "closed") {
        let timer
        const timeout = new Promise((resolve) => {
          timer = setTimeout(resolve, OUTPUT_RESUME_TIMEOUT_MS)
        })
        await Promise.race([audioCtx.resume().catch(() => {}), timeout])
        clearTimeout(timer)
        if (audioCtx.state === "running") {
          window.api.info?.("player :: audio context resumed after interruption")
          return
        }
      }

      audioEl.pause()
      this.isPlaying = false
      pushTrayUpdate(this.currentTrack, false, this.shuffleEnabled)
      window.api.showToast?.(
        "Audio output was interrupted. Press play to resume.",
        "error"
      )
    },

    // The context reported an output error. With a specific device selected,
    // that device is the likely culprit; otherwise treat it like a suspend.
    async handleOutputError() {
      window.api.warn?.("player :: audio output reported an error")
      if (this.outputDeviceId) {
        await this.fallBackToDefaultOutput("output error")
      } else if (audioCtx.state !== "running") {
        await this.handleContextStateChange()
      }
    },

    // Devices were plugged or unplugged. Only a *selected* device can go
    // missing: the system default follows the OS on its own.
    async handleDeviceChange() {
      await this.refreshOutputDevices()
      if (!this.outputDeviceId) return

      const ids = this.outputDevices.map((d) => d.deviceId).filter(Boolean)
      // Ids can be hidden until a media permission is granted; without them
      // we can't tell "gone" from "unknown", so don't touch the selection.
      if (ids.length === 0 || ids.includes(this.outputDeviceId)) return

      await this.fallBackToDefaultOutput("selected device removed")
    },

    async fallBackToDefaultOutput(why) {
      window.api.warn?.(
        `player :: output device "${this.outputDeviceId}" unavailable (${why}); switching to the system default`
      )
      await this.setOutputDevice("")
      window.api.showToast?.(
        "Your output device was disconnected. Switched to the system default.",
        "info"
      )
    },

    // Shared by the initial-load failure path and the mid-playback error
    // event: tell the user why, then move on to the next track.
    async handlePlaybackFailure(requestId, source = "load", err = null) {
      const filePath = this.currentTrack?.file_path
      const title = this.currentTrack?.title || "Unknown"
      // Capture now: starting the next track resets audioEl.error.
      const mediaError = audioEl.error
        ? { code: audioEl.error.code, message: audioEl.error.message }
        : null

      // The element reports a missing file the same way as an undecodable
      // one, so ask the main process whether the file is still readable.
      let missing = false
      if (filePath) {
        try {
          await window.api.getFileSize(filePath)
        } catch {
          missing = true
        }
      }

      const { toast, reason } = describePlaybackFailure({ title, missing, mediaError })
      // The log bridge forwards a single argument, so build one message.
      const thrown = err ? ` | threw ${err.name || "Error"}: ${err.message || err}` : ""
      window.api.error?.(
        `player :: playback failed (${source}, ${reason}) for "${filePath}" | media error ${mediaErrorLabel(mediaError)}${thrown}`
      )

      // The user may have moved on while we were checking.
      if (requestId !== playRequestId) return

      window.api.showToast?.(toast, "error")

      const hasNext = await this.playNext()
      if (!hasNext) {
        this.isPlaying = false
        window.api.info("No playable tracks left in queue.")
      }
    },

    // In shuffle mode `currentIndex` is a position in `shuffleOrder`, but views
    // replace `queue` and write `currentIndex` as a plain queue index. Rebuild
    // the order when it no longer fits the queue, then re-derive the position
    // from the track that is actually playing.
    syncShuffleOrder() {
      if (!this.shuffleEnabled) return

      const length = this.queue.length
      const anchor = this.queue.findIndex(
        (t) => t.file_path === this.currentTrack?.file_path
      )
      if (toRaw(this.queue) !== shuffledQueue || !isPermutation(this.shuffleOrder, length)) {
        this.shuffleOrder = buildShuffleOrder(length, anchor)
        shuffledQueue = toRaw(this.queue)
      }
      if (anchor >= 0) this.currentIndex = this.shuffleOrder.indexOf(anchor)
    },

    async playPrevious() {
      this.syncShuffleOrder()
      if (this.progressTimer) clearInterval(this.progressTimer)
      this.currentTime = 0
      this.progress = 0

      const order = this.shuffleEnabled
        ? this.shuffleOrder
        : this.originalOrder.length
          ? this.originalOrder
          : null

      if (this.shuffleEnabled && order?.length) {
        const prevIndexInOrder = this.currentIndex - 1

        if (prevIndexInOrder >= 0) {
          this.currentIndex = prevIndexInOrder
          const prevTrack = this.queue[order[prevIndexInOrder]]
          await this.setTrack(prevTrack, false)
          return true
        }
      } else if (this.hasPrevious) {
        this.currentIndex--
        await this.setTrack(this.queue[this.currentIndex], false)
        return true
      }

      window.api.info("No previous track")
      return false
    },

    async playNext() {
      this.syncShuffleOrder()
      if (this.progressTimer) clearInterval(this.progressTimer)
      this.currentTime = 0
      this.progress = 0

      const order = this.shuffleEnabled
        ? this.shuffleOrder
        : this.originalOrder.length
          ? this.originalOrder
          : null

      if (this.shuffleEnabled && order?.length) {
        const currentRealIndex = order[this.currentIndex]
        const nextIndexInOrder = this.currentIndex + 1

        if (nextIndexInOrder < order.length) {
          this.currentIndex = nextIndexInOrder
          const nextTrack = this.queue[order[nextIndexInOrder]]
          await this.setTrack(nextTrack, false)
          return true
        }
      } else if (this.hasNext) {
        this.currentIndex++
        await this.setTrack(this.queue[this.currentIndex], false)
        return true
      }

      window.api.info("No next track")
      return false
    },

    // Clear queue
    clearQueue() {
      if (this.progressTimer) clearInterval(this.progressTimer)

      this.queue = []
      this.currentIndex = 0
      this.shuffleOrder = []
      this.originalOrder = []
    },

    // Set currentIndex to point at `track`, in whichever index space
    // (shuffleOrder vs queue) playback currently uses.
    playFromQueue(track) {
      if (this.shuffleEnabled && this.shuffleOrder?.length) {
        const posInOrder = this.shuffleOrder.findIndex(
          (i) => this.queue[i]?.file_path === track.file_path
        )
        if (posInOrder !== -1) this.currentIndex = posInOrder
      } else {
        const idx = this.queue.findIndex((t) => t.file_path === track.file_path)
        if (idx !== -1) this.currentIndex = idx
      }
    },

    // Remove track from queue, identified by track rather than a
    // display-order index (the queue sidebar shows a rotated view, so a
    // raw positional index doesn't map 1:1 onto this.queue/shuffleOrder).
    removeFromQueue(track) {
      const queueIndex = this.queue.findIndex(
        (t) => t.file_path === track.file_path
      )
      if (queueIndex === -1) return

      this.queue.splice(queueIndex, 1)

      if (this.shuffleEnabled && this.shuffleOrder?.length) {
        const removedOrderIndex = this.shuffleOrder.indexOf(queueIndex)
        this.shuffleOrder = this.shuffleOrder
          .filter((i) => i !== queueIndex)
          .map((i) => (i > queueIndex ? i - 1 : i))

        if (removedOrderIndex !== -1 && removedOrderIndex < this.currentIndex) {
          this.currentIndex--
        }
        if (this.currentIndex >= this.shuffleOrder.length) {
          this.currentIndex = Math.max(this.shuffleOrder.length - 1, 0)
        }
      } else if (this.currentIndex >= this.queue.length) {
        this.currentIndex = Math.max(this.queue.length - 1, 0)
      } else if (queueIndex < this.currentIndex) {
        this.currentIndex--
      }
    },

    async togglePlay() {
      if (!this.currentTrack?.file_path) return

      // play - pause
      if (this.isPlaying) {
        audioEl.pause()
        this.isPlaying = false
        pushTrayUpdate(this.currentTrack, false, this.shuffleEnabled)
        return
      }

      this.bindAudioOutputEvents()
      if (audioCtx.state === "suspended") await audioCtx.resume()

      // pause - play (track already loaded) vs play new track
      if (audioEl.src) {
        await audioEl.play()
      } else {
        await this.playTrack(this.currentTrack.file_path)
      }
      this.isPlaying = true
      pushTrayUpdate(this.currentTrack, true, this.shuffleEnabled)
    },

    setVolume(level) {
      this.volume = Math.max(0, Math.min(level, 1))
      gainNode.gain.setTargetAtTime(
        volumeToGain(this.volume),
        audioCtx.currentTime,
        0.01
      )
      localStorage.setItem("volume", String(this.volume))
    },

    toggleMute() {
      if (this.volume > 0) {
        this.previousVolume = this.volume
        localStorage.setItem("previousVolume", String(this.previousVolume))
        this.setVolume(0)
      } else {
        this.setVolume(this.previousVolume || 0.5)
      }
    },

    setEQBand(index, gainDb) {
      const clamped = Math.max(-12, Math.min(12, gainDb))
      this.eqBands = this.eqBands.map((v, i) => (i === index ? clamped : v))
      this.eqPreset = "Custom"
      if (this.eqEnabled) {
        eqFilters[index].gain.setTargetAtTime(clamped, audioCtx.currentTime, 0.01)
      }
      localStorage.setItem("eqBands", JSON.stringify(this.eqBands))
      localStorage.setItem("eqPreset", "Custom")
    },

    applyEQPreset(name) {
      const bands = EQ_PRESETS[name]
      if (!bands) return
      this.eqBands = bands.slice()
      this.eqPreset = name
      if (this.eqEnabled) {
        eqFilters.forEach((filter, i) => {
          filter.gain.setTargetAtTime(this.eqBands[i], audioCtx.currentTime, 0.01)
        })
      }
      localStorage.setItem("eqBands", JSON.stringify(this.eqBands))
      localStorage.setItem("eqPreset", name)
    },

    setEQEnabled(enabled) {
      this.eqEnabled = enabled
      eqFilters.forEach((filter, i) => {
        const target = enabled ? this.eqBands[i] : 0
        filter.gain.setTargetAtTime(target, audioCtx.currentTime, 0.01)
      })
      localStorage.setItem("eqEnabled", String(enabled))
    },

    setNormalizationEnabled(enabled) {
      this.normalizationEnabled = enabled
      localStorage.setItem("normalizationEnabled", String(enabled))
      if (enabled) {
        beginNormalization(normTrackKey, true)
      } else {
        normalizationGain.gain.setTargetAtTime(1.0, audioCtx.currentTime, 0.01)
      }
    },

    async refreshOutputDevices() {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        this.outputDevices = devices.filter((d) => d.kind === "audiooutput")
      } catch (err) {
        console.error("Failed to enumerate output devices:", err)
      }
    },

    // Device labels are hidden until the user grants a media permission at
    // least once (a browser privacy measure) - request+immediately drop a
    // mic stream purely to unlock labels, then re-enumerate.
    async requestDeviceLabelsPermission() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((track) => track.stop())
        await this.refreshOutputDevices()
      } catch (err) {
        console.error("Microphone permission denied, device names unavailable:", err)
      }
    },

    async setOutputDevice(deviceId) {
      this.outputDeviceId = deviceId
      localStorage.setItem("outputDeviceId", deviceId)
      if (typeof audioCtx.setSinkId !== "function") return
      try {
        await audioCtx.setSinkId(deviceId)
      } catch (err) {
        console.error("Failed to set output device:", err)
        window.api.showToast?.("Couldn't switch to that output device.", "error")
      }
    },

    toggleLyricsPanel() {
      this.showLyricsPanel = !this.showLyricsPanel
    },

    async getLyrics() {
      if (!this.currentTrack?.file_path) {
        return
      }

      const filePath = this.currentTrack.file_path
      const fetchOnline = localStorage.getItem("fetchLyricsOnline") !== "false"

      try {
        const lyrics = await window.api.getLyrics(filePath, { fetchOnline })
        if (lyrics?.text) {
          console.log(
            `[lyrics] found via "${lyrics.source}" (synced: ${lyrics.synchronized}) for ${filePath}`
          )
        } else {
          const reasonSuffix = lyrics?.reason ? ` (reason: ${lyrics.reason})` : ""
          console.log(`[lyrics] no lyrics found for ${filePath}${reasonSuffix}`)
        }
        // Track may have changed again while this was in flight
        if (this.currentTrack.file_path === filePath) {
          this.lyrics = lyrics
        }
      } catch (err) {
        console.error("Failed to read lyrics:", err)
        if (this.currentTrack.file_path === filePath) {
          this.lyrics = null
        }
      }
    },

    // Play entire queue starting from index
    async playQueue(tracks, startIndex = 0) {
      if (!tracks || tracks.length === 0) return

      this.queue = [...tracks]
      this.currentIndex = startIndex
      await this.setTrack(this.queue[startIndex], false) // false = don't re-add to queue
    },

    notifyLikedChange() {
      this.likedUpdated++
    },

    toggleShuffle() {
      this.shuffleEnabled = !this.shuffleEnabled

      if (this.shuffleEnabled) {
        window.api.info("Shuffle enabled")

        // Build an array of indices [0, 1, 2, ...]
        this.originalOrder = [...Array(this.queue.length).keys()]

        // Current track first, everything else in uniformly random order
        const currentFile = this.currentTrack?.file_path
        const currentIndexInOriginal = this.queue.findIndex(
          (t) => t.file_path === currentFile
        )
        this.shuffleOrder = buildShuffleOrder(
          this.queue.length,
          currentIndexInOriginal
        )
        shuffledQueue = toRaw(this.queue)
        const newPos = this.shuffleOrder.indexOf(currentIndexInOriginal)
        this.currentIndex = newPos >= 0 ? newPos : 0
      } else {
        window.api.info("Shuffle disabled")

        // Restore original order
        const currentFile = this.currentTrack?.file_path
        const currentIndexInOriginal = this.queue.findIndex(
          (t) => t.file_path === currentFile
        )
        this.shuffleOrder = []
        this.currentIndex =
          currentIndexInOriginal >= 0 ? currentIndexInOriginal : 0
      }

      pushTrayUpdate(this.currentTrack, this.isPlaying, this.shuffleEnabled)
    },

    toggleRepeat() {
      // Cycle: off -> all -> one -> off
      const modes = ["off", "all", "one"]
      const currentIdx = modes.indexOf(this.repeatMode)
      this.repeatMode = modes[(currentIdx + 1) % modes.length]
      window.api.info("Repeat mode:", this.repeatMode)
    },

    checkAudioMemory() {
      window.api.info("=== Audio Memory Check ===")

      window.api.info("AudioContext state:", audioCtx.state)
      window.api.info("AudioContext sample rate:", audioCtx.sampleRate)
      window.api.info(
        "AudioContext current time:",
        audioCtx.currentTime.toFixed(2),
        "s"
      )
      window.api.info("Audio element src set:", !!audioEl.src)
      window.api.info("Audio element readyState:", audioEl.readyState)
      window.api.info("Audio element duration:", audioEl.duration)

      // Check performance memory
      if (performance.memory) {
        window.api.info("Performance memory:")
        window.api.info(
          "  JS Heap Used:",
          Math.round(performance.memory.usedJSHeapSize / 1024 / 1024),
          "MB"
        )
        window.api.info(
          "  JS Heap Total:",
          Math.round(performance.memory.totalJSHeapSize / 1024 / 1024),
          "MB"
        )
        window.api.info(
          "  JS Heap Limit:",
          Math.round(performance.memory.jsHeapSizeLimit / 1024 / 1024),
          "MB"
        )
      }

      window.api.info("======================")
    },

    // Frame-accurate playback position — used for lyric sync, which needs
    // finer-grained updates than the 200ms progress-bar interval.
    getLiveTime() {
      return audioEl.currentTime || this.currentTime
    },

    startProgressUpdater() {
      if (this.progressTimer) clearInterval(this.progressTimer)

      this.progressTimer = setInterval(() => {
        if (this.isPlaying) {
          tickNormalizationMeasurement(this.normalizationEnabled)

          this.currentTime = audioEl.currentTime
          this.duration = isFinite(audioEl.duration)
            ? audioEl.duration
            : this.duration
          this.progress =
            this.duration > 0
              ? Math.min(this.currentTime / this.duration, 1)
              : 0

          // Last.fm scrobble rule: half the track or 4 minutes, whichever
          // is lower, and only for tracks longer than 30s.
          const { artist, title, album } = this.currentTrack
          if (
            !this.scrobbleSent &&
            artist &&
            title &&
            this.duration > 30 &&
            this.currentTime >= Math.min(this.duration / 2, 240)
          ) {
            this.scrobbleSent = true
            window.api.lastfmScrobble({ artist, title, album, duration: this.duration })
          }
        }
      }, 200)
    },

    seekTo(targetTime) {
      if (!this.currentTrack?.file_path) return
      if (!isFinite(audioEl.duration)) return

      // Setting currentTime on a native media element preserves play/pause
      // state on its own — no manual "was it playing" bookkeeping needed.
      const t = Math.max(0, Math.min(targetTime, audioEl.duration))
      audioEl.currentTime = t
      this.currentTime = t
      this.progress = audioEl.duration > 0 ? t / audioEl.duration : 0
    },
  },
})
