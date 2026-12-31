import { defineStore } from "pinia"
import { isOnlineLyricsEnabled } from "../utils/lyricsOnline.js"
import { useYouTubeLibrary } from "./youtubeLibrary.js"
import { useAppleStore } from "./apple.js"
import { toRaw, watch } from "vue"
import { EQ_BANDS, EQ_PRESETS, MAX_USER_PRESETS } from "../utils/eqPresets.js"
import { WebAudioBackend } from "../audio/WebAudioBackend.js"
import { EngineBackend } from "../audio/EngineBackend.js"
import { AppleEmeBackend } from "../audio/AppleEmeBackend.js"
import { isAppleCatalogPath } from "../utils/audioFormat.js"
import { isRemotePath, isServerPath, isYouTubePath, needsConversion } from "../utils/sourcePath.js"
import { describePlaybackFailure, mediaErrorLabel } from "../utils/playbackErrors.js"
import { filterEngineDevices } from "../utils/engineDevices.js"

// What the web player cannot learn from the stream itself.
function streamOptions(filePath, track) {
  if (!isRemotePath(filePath)) return { knownDuration: undefined }
  return {
    knownDuration: track?.duration,
    converted: isServerPath(filePath) && needsConversion(track ?? {}),
  }
}

// Identifies the most recent playTrack() call. backend.load() aborts any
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

function readUserEqPresets() {
  try {
    const parsed = JSON.parse(localStorage.getItem("eqUserPresets") || "{}")
    const out = {}
    for (const [name, bands] of Object.entries(parsed || {})) {
      if (Array.isArray(bands) && bands.length === EQ_BANDS.length && bands.every(Number.isFinite)) out[name] = bands
    }
    return out
  } catch {
    return {}
  }
}

const initialEqEnabled = localStorage.getItem("eqEnabled") !== "false" // default true
const initialEqPreset = localStorage.getItem("eqPreset") || "Flat"
const initialEqBands = readPersistedBands() || EQ_PRESETS.Flat.slice()
const initialNormalizationEnabled =
  localStorage.getItem("normalizationEnabled") === "true" // default false

function readPersistedVolume(key, fallback) {
  const raw = localStorage.getItem(key)
  if (raw === null) return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(0, Math.min(parsed, 1))
}

const initialVolume = readPersistedVolume("volume", 0.5)
const initialPreviousVolume = readPersistedVolume("previousVolume", 0.5)

const initialOutputDeviceId = localStorage.getItem("outputDeviceId") || "" // "" = system default

// Everything that makes sound lives behind the backend (see ../audio). It
// applies the persisted volume, EQ gains and output device before first
// playback, so the slider never reads 50% while audio plays at 100%.
//
// It starts as the web backend. When the user has chosen the native engine,
// initPlaybackEngine() swaps `backend` for an EngineBackend once the engine is
// up (and back, if it fails), so everything below just talks to `backend`.
const webBackend = new WebAudioBackend({
  volume: initialVolume,
  eqGainsDb: initialEqBands.map((gain) => (initialEqEnabled ? gain : 0)),
  normalizationEnabled: initialNormalizationEnabled,
  outputDeviceId: initialOutputDeviceId,
})
let backend = webBackend
// Apple tracks borrow playback from the chosen backend (web or engine), which
// waits here, without touching the persisted `playbackEngine` preference.
let parkedBackend = null
let appleBackend = null
// The backend that device and output-mode choices belong to: the chosen one,
// because the list the user picks from is its own (the engine's ids mean
// nothing to `setSinkId`).
function settingsBackend() {
  return parkedBackend ?? backend
}
// True while setPlaybackEngine() is running.
let engineSwitching = false
// Unsubscribes the store from the engine's process-state events.
let stopEngineStateWatch = null
// Gapless: the file the backend has been told to play after the current track
// (null = none queued), and the watcher that keeps that in step with the queue.
let lastQueuedPath = null
// The backend still holds another track's source: load before playing.
let needsLoad = false
let stopGaplessWatch = null

// The output device is chosen per engine: the web path names devices by
// browser id, the native engine by its own.
const OUTPUT_DEVICE_KEYS = { web: "outputDeviceId", native: "engineOutputDeviceId" }

// How the native engine opens the device. Exclusive takes the device from the
// system mixer so the file's own rate reaches it; bit-perfect then also skips
// volume, EQ and ReplayGain when the samples go out as decoded.
const OUTPUT_MODE_KEY = "engineOutputMode"
const BIT_PERFECT_KEY = "engineBitPerfect"
function readOutputMode() {
  return localStorage.getItem(OUTPUT_MODE_KEY) === "exclusive" ? "exclusive" : "shared"
}
function readBitPerfect() {
  return readOutputMode() === "exclusive" && localStorage.getItem(BIT_PERFECT_KEY) === "true"
}

// Send DSD files to the DAC as DSD over PCM (exclusive mode only).
const DOP_KEY = "engineDop"
function readDop() {
  return readOutputMode() === "exclusive" && localStorage.getItem(DOP_KEY) === "true"
}

// Points of the waveform behind the seek bar.
const WAVEFORM_POINTS = 400

// How long to wait for the output to resume() after the output was interrupted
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

// Set by playQueue for a list that is still loading, so later pages are only
// appended while that same queue is the one playing.
let queueSource = null

export const usePlayerStore = defineStore("player", {
  state: () => ({
    currentTrack: {},
    isPlaying: false,
    // true from the moment a track starts loading until it plays or fails
    isLoading: false,
    // { title, kind } for a track that couldn't be played, until the next track starts
    playbackError: null,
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
    // 'off', 'all', 'one'; kept across restarts, as shuffle is
    repeatMode: ["all", "one"].includes(localStorage.getItem("repeatMode")) ? localStorage.getItem("repeatMode") : "off",
    shuffleEnabled: localStorage.getItem("shuffleEnabled") === "true",
    playHistory: [], // For  shuffle
    queueSource: "all", // 'all', 'artist', 'liked'
    progress: 0, // 0–1 normalized progress
    duration: 0, // total duration in seconds
    currentTime: 0, // current playback position
    resumeAt: 0, // position to jump to when a restored session first plays
    scrobbleSent: false, // whether the current play has already been scrobbled to Last.fm
    shuffleOrder: [], // shuffled indices
    originalOrder: [], // original order for restoring
    eqEnabled: initialEqEnabled,
    eqPreset: initialEqPreset, // preset name, or "Custom"
    eqBands: initialEqBands, // 10 dB values, -12..12, aligned to EQ_BANDS
    eqUserPresets: readUserEqPresets(), // { name: [10 dB values] } the listener saved
    normalizationEnabled: initialNormalizationEnabled,
    outputDeviceId: initialOutputDeviceId, // '' = system default
    outputDevices: [], // populated at runtime via refreshOutputDevices()
    outputDevicesStatus: "idle", // idle | loading | ready | error
    deviceLabelsDenied: false, // the labels permission prompt was refused
    outputDeviceError: "", // why the last device switch failed ("" = none)
    // True while an Apple stream plays on the web backend although the native
    // engine is selected; device and mode choices then wait for the engine.
    streamOnWebBackend: false,
    // True while a Widevine track plays: no EQ, no normalization.
    appleEncrypted: false,
    outputSampleRate: backend.outputSampleRate, // what the device actually runs at
    // Native engine only: how the device is opened ("shared" | "exclusive"),
    // whether bit-perfect was asked for, and what the engine actually got
    // (null until its first output_info, and always null on the web engine).
    outputMode: readOutputMode(),
    bitPerfect: readBitPerfect(),
    dop: readDop(),
    outputInfo: null,
    // What the running native engine can do beyond playing (DSD, DoP,
    // analysis). All false on the web engine.
    engineFeatures: { phase4: false },
    waveform: [], // peak levels of the current file, [] when unknown
    // Which backend is making the sound right now ("web" | "native"). The
    // user's choice is kept in localStorage ("playbackEngine").
    playbackEngine: "web",
    // Progress of switching to the native engine, for the settings page.
    engineSwitch: { phase: "idle", pct: null, error: "" }, // idle | installing | starting | failed
    // What the running native engine reported at startup, for the player bar.
    engineInfo: { version: "", protocolVersion: null, state: "" },
  }),
  getters: {
    hasNext: (state) => state.currentIndex < state.queue.length - 1,
    hasPrevious: (state) => state.currentIndex > 0,
    queueLength: (state) => state.queue.length,
  },
  actions: {
    async setTrack(track, addToQueue = true) {
      const clonedTrack = { ...track } // Make a copy
      // Apple tracks carry the account's favorite flag from the API, plus this session's favorites.
      if (clonedTrack.source === "apple") clonedTrack.isLiked = useAppleStore().isLoved(clonedTrack)
      if (clonedTrack.source === "youtube") {
        const library = useYouTubeLibrary()
        clonedTrack.isLiked = library.isLiked(clonedTrack)
        library.load().then(() => {
          if (this.currentTrack?.file_path === clonedTrack.file_path) this.currentTrack.isLiked = library.isLiked(clonedTrack)
        })
      }
      this.currentTrack = clonedTrack
      this.resumeAt = 0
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
      if (clonedTrack.source === "youtube") this.extendRadio()

      // Play track. Stats below are only for tracks that actually started:
      // a failed, skipped-past or replaced track must not be counted.
      const started = await this.playTrack(track.file_path)
      if (!started) return

      await this.reportPlayStarted(track)
    },

    // Stats for a track that has actually started playing (first play or a
    // repeat-one replay): Last.fm now-playing and the play count.
    async reportPlayStarted(track) {
      // Streamed songs have no library row, so the Map and Stats pages are told.
      if (track.source === "apple" || track.source === "youtube") {
        // a plain copy: IPC cannot send the store's proxies
        window.api.analytics?.played(JSON.parse(JSON.stringify(track)))?.catch(() => {})
      }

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

    // A backend that was parked around an Apple stream (or idle since a switch)
    // missed the changes made meanwhile.
    applySoundSettings() {
      backend.setVolume(this.volume)
      backend.setEq(this.eqEnabled ? this.eqBands : this.eqBands.map(() => 0))
      backend.setNormalization(this.normalizationEnabled)
    },

    // Which backend makes the sound for this file: catalog tracks need
    // Widevine, library uploads are plain files for the web player, and
    // everything else plays on the listener's own choice.
    routeBackend(filePath) {
      const chosen = parkedBackend ?? backend
      let next = chosen
      if (isAppleCatalogPath(filePath)) {
        next = appleBackend ??= new AppleEmeBackend({ volume: this.volume })
      } else if (isRemotePath(filePath)) {
        next = webBackend
      }
      if (next === backend) return

      backend.onError(null)
      backend.pause()
      if (backend === appleBackend) appleBackend.dispose()
      backend = next
      parkedBackend = next === chosen ? null : chosen
      this.streamOnWebBackend = parkedBackend !== null && parkedBackend !== webBackend
      this.appleEncrypted = next === appleBackend
      if (next === appleBackend) {
        next.setOutputDevice(localStorage.getItem(OUTPUT_DEVICE_KEYS.web) || "").catch(() => {})
      }
      this.applySoundSettings()
    },

    // Resolves true only if this call's track actually started playing; false
    // if it failed or was superseded by a newer track/pause before starting.
    async playTrack(filePath) {
      const requestId = ++playRequestId
      lastQueuedPath = null // loading a track clears whatever was queued behind it
      this.isLoading = true
      this.playbackError = null
      try {
        window.api.info(`player :: playing ${filePath}`)

        const isRemote = isRemotePath(filePath)
        this.routeBackend(filePath)

        // Drop the previous track's handler so its late events can't act on
        // this one; the catch below covers failures while this track loads.
        backend.onError(null)
        this.bindAudioOutputEvents()
        // Only the native engine looks anything up; the web path stays synchronous.
        const replayGain =
          !isRemote && this.playbackEngine === "native"
            ? await this.replayGainFor(filePath)
            : undefined
        if (requestId !== playRequestId) return false
        needsLoad = false
        backend.load(filePath, {
          normalize: this.normalizationEnabled,
          replayGain,
          ...streamOptions(filePath, this.currentTrack),
        })

        if (backend.outputState === "suspended") await backend.resumeOutput()
        if (requestId !== playRequestId) return false
        await backend.play()
        if (requestId !== playRequestId) return false

        this.currentTime = 0
        this.progress = 0
        this.duration = isFinite(backend.duration) && backend.duration > 0
          ? backend.duration
          : Number(this.currentTrack?.duration) || 0
        this.startProgressUpdater()
        this.isPlaying = true
        this.syncNextTrack()

        this.bindTrackEvents(requestId)
        this.loadWaveform(filePath)
        return true
      } catch (err) {
        // A newer track took over the element, or the user paused while it
        // was still loading: the interrupted play() is not a playback failure.
        if (requestId !== playRequestId) return false
        if (err?.name === "AbortError") {
          // Paused before it started: resuming still needs the clock and the handlers.
          this.startProgressUpdater()
          this.bindTrackEvents(requestId)
          return false
        }

        await this.handlePlaybackFailure(requestId, "load", err)
        return false
      } finally {
        // a newer request owns the flag from here on
        if (requestId === playRequestId) this.isLoading = false
      }
    },

    // What happens when the loaded track fails mid-way or plays out. Bound for
    // every load (playTrack) and when a switch of engine leaves a track loaded
    // but paused, so the new backend does not just stop at the end of the song.
    bindTrackEvents(requestId) {
      // Fatal decode/IO errors that surface after play() has already
      // resolved (corrupt data mid-file, file deleted, drive disconnected).
      backend.onError(() => {
        if (requestId !== playRequestId) return
        this.handlePlaybackFailure(requestId, "mid-playback")
      })

      // Handle track end
      backend.onEnded(async () => {
        window.api.info("Track ended")

        if (this.repeatMode === "one") {
          backend.seek(0)
          try {
            await backend.play()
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
      })
    },

    // Output-device problems (Bluetooth drop, unplugged DAC, system audio
    // suspend) leave the element "playing" into a dead output. Arm the
    // handlers whenever playback starts or resumes; assigning the same
    // handlers again is harmless, like onended/onerror above.
    bindAudioOutputEvents() {
      backend.onOutputStateChange(() => this.handleContextStateChange())
      backend.onOutputError(() => this.handleOutputError())
      if (navigator.mediaDevices) {
        navigator.mediaDevices.ondevicechange = () => this.handleDeviceChange()
      }
    },

    // The context left "running" while the UI says playing. Try to bring it
    // back (a device switch often suspends it briefly); if that fails, make
    // the UI tell the truth instead of showing a silent "playing" state.
    async handleContextStateChange() {
      const state = backend.outputState
      if (state === "running" || !this.isPlaying) return

      window.api.warn?.(`player :: audio context became ${state} while playing`)

      if (state !== "closed") {
        let timer
        const timeout = new Promise((resolve) => {
          timer = setTimeout(resolve, OUTPUT_RESUME_TIMEOUT_MS)
        })
        await Promise.race([backend.resumeOutput().catch(() => {}), timeout])
        clearTimeout(timer)
        if (backend.outputState === "running") {
          window.api.info?.("player :: audio context resumed after interruption")
          return
        }
      }

      backend.pause()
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
      } else if (backend.outputState !== "running") {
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
      // Capture now: starting the next track resets the backend's error.
      const mediaError = backend.getError()

      // The element reports a missing file the same way as an undecodable
      // one, so ask the main process whether the file is still readable.
      let missing = false
      const isStream = isRemotePath(filePath)
      if (filePath && !isStream) {
        try {
          await window.api.getFileSize(filePath)
        } catch {
          missing = true
        }
      }

      const { toast, reason, kind } = describePlaybackFailure({ title, missing, mediaError })
      // The log bridge forwards a single argument, so build one message.
      const thrown = err ? ` | threw ${err.name || "Error"}: ${err.message || err}` : ""
      window.api.error?.(
        `player :: playback failed (${source}, ${reason}) for "${filePath}" | media error ${mediaErrorLabel(mediaError)}${thrown}`
      )

      // The user may have moved on while we were checking.
      if (requestId !== playRequestId) return

      window.api.showToast?.(toast, "error")
      // stays visible on the bar until another track starts (or none is left)
      this.playbackError = { title, kind }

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

    // --- gapless -------------------------------------------------------------

    // What playNext() / the end-of-track handler would play after the current
    // track, without changing anything: { track, index, kind } or null.
    // `index` is what currentIndex becomes (a position in shuffleOrder while
    // shuffling, a queue index otherwise); kind is "next", "wrap" (repeat all
    // back to the start) or "repeat" (repeat one).
    peekNext() {
      const current = this.currentTrack
      if (!current?.file_path || !this.queue.length) return null
      if (this.repeatMode === "one") {
        return { track: current, index: this.currentIndex, kind: "repeat" }
      }

      let hit = null
      if (this.shuffleEnabled) {
        const order = this.shuffleOrder
        // Not in step with the queue yet (a view just replaced it): don't guess.
        if (!isPermutation(order, this.queue.length)) return null
        const next = this.currentIndex + 1
        if (next < order.length) hit = { track: this.queue[order[next]], index: next, kind: "next" }
        else if (this.repeatMode === "all") hit = { track: this.queue[order[0]], index: 0, kind: "wrap" }
      } else if (this.currentIndex < this.queue.length - 1) {
        hit = { track: this.queue[this.currentIndex + 1], index: this.currentIndex + 1, kind: "next" }
      } else if (this.repeatMode === "all") {
        hit = { track: this.queue[0], index: 0, kind: "wrap" }
      }
      return hit?.track?.file_path ? hit : null
    },

    // What the loudness scan measured for a file, in the engine's field names;
    // undefined when there is nothing (web backend, never scanned, no answer).
    // It is sent whether or not normalization is on, so switching it on while
    // the track plays does not have to wait for the next track.
    async replayGainFor(filePath) {
      if (this.playbackEngine !== "native" || !filePath) return undefined
      try {
        return (await window.api.loudness.replayGain(filePath)) ?? undefined
      } catch {
        return undefined
      }
    },

    // Tell the backend which track to join on to the current one (or to drop
    // the queued one). Only the native engine can; for the web backend this
    // does nothing and each track is loaded when the last one ends.
    async syncNextTrack() {
      if (!backend.supportsGapless) return
      const rawNext = this.peekNext()?.track.file_path ?? null
      const wanted = isRemotePath(rawNext) ? null : rawNext
      if (wanted === lastQueuedPath) return
      lastQueuedPath = wanted
      const target = backend
      const replayGain = wanted ? await this.replayGainFor(wanted) : undefined
      if (lastQueuedPath !== wanted || target !== backend) return // superseded while looking it up
      const queued = await target.setNext(wanted, { replayGain })
      // It could not be queued: forget it, so the track is loaded normally when
      // this one ends (and a later change can try again).
      if (!queued && wanted !== null && target === backend && lastQueuedPath === wanted) {
        lastQueuedPath = null
      }
    },

    startGapless() {
      this.stopGapless()
      stopGaplessWatch = watch(
        () => this.peekNext()?.track?.file_path ?? null,
        () => this.syncNextTrack(),
        { flush: "post" }
      )
    },

    stopGapless() {
      if (stopGaplessWatch) stopGaplessWatch()
      stopGaplessWatch = null
      lastQueuedPath = null
    },

    // The backend reached the end of a track and carried straight on with the
    // one we queued (no gap, no `ended`). Do what playNext() does to the state,
    // except load anything: the sound is already playing.
    async handleGaplessJoin(path) {
      lastQueuedPath = null
      let next = this.peekNext()

      if (next?.track.file_path !== path) {
        // The queue changed after the backend was told. Follow what is really
        // playing if it is still in the queue.
        window.api.warn?.(`player :: gapless join onto ${path}, expected ${next?.track.file_path ?? "nothing"}`)
        const index = this.shuffleEnabled && this.shuffleOrder?.length
          ? this.shuffleOrder.findIndex((i) => this.queue[i]?.file_path === path)
          : this.queue.findIndex((t) => t.file_path === path)
        if (index !== -1) {
          next = { track: this.queue[this.shuffleEnabled && this.shuffleOrder?.length ? this.shuffleOrder[index] : index], index, kind: "next" }
        } else if (next) {
          await this.setTrack(next.track, false) // not queued any more: play what should play
          return
        } else {
          backend.pause() // what is playing was removed and nothing follows
          this.isPlaying = false
          return
        }
      }

      const { track, index } = next
      this.currentIndex = index
      this.currentTrack = { ...track }
      this.lyrics = null
      this.scrobbleSent = false
      this.getLyrics()
      this.currentTime = 0
      this.progress = 0
      this.duration = Number.isFinite(track.duration) ? track.duration : 0
      this.isPlaying = true
      pushTrayUpdate(this.currentTrack, true, this.shuffleEnabled)
      this.syncShuffleOrder()
      this.syncNextTrack()
      this.loadWaveform(track.file_path)
      await this.reportPlayStarted(track)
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

    // Move `track` to where `target` sits, in the order songs will play.
    moveInQueue(track, target) {
      const shuffled = this.shuffleEnabled && this.shuffleOrder?.length
      const list = shuffled ? this.shuffleOrder : this.queue
      const at = (t) => list.findIndex((x) => (shuffled ? this.queue[x] : x)?.file_path === t?.file_path)
      const from = at(track)
      const to = at(target)
      if (from === -1 || to === -1 || from === to) return
      list.splice(to, 0, ...list.splice(from, 1))
      const current = at(this.currentTrack)
      if (current !== -1) this.currentIndex = current
      this.syncNextTrack()
    },

    // Drop everything still to come; the playing song stays.
    clearUpcoming() {
      const order = this.shuffleEnabled && this.shuffleOrder?.length ? this.shuffleOrder.map((i) => this.queue[i]) : this.queue
      // on repeat all the songs already played are still to come
      const drop = order.filter((_, i) => (this.repeatMode === "all" ? i !== this.currentIndex : i > this.currentIndex))
      for (const track of drop) this.removeFromQueue(track)
      this.syncNextTrack()
    },

    // Put `track` in the queue: right after the current one (`next`) or at
    // the end. With nothing queued it just starts playing it.
    async enqueueTrack(track, { next = false } = {}) {
      if (!track?.file_path) return
      if (!this.queue.length || !this.currentTrack?.file_path) {
        await this.playQueue([track], 0)
        return
      }
      if (track.file_path === this.currentTrack.file_path) return
      this.removeFromQueue(track)

      const entry = { ...track }
      if (this.shuffleEnabled && this.shuffleOrder?.length) {
        this.queue.push(entry)
        const q = this.queue.length - 1
        const at = next ? this.currentIndex + 1 : this.shuffleOrder.length
        this.shuffleOrder.splice(at, 0, q)
      } else {
        const currentQueueIndex = this.queue.findIndex(
          (t) => t.file_path === this.currentTrack.file_path
        )
        const at = next && currentQueueIndex !== -1 ? currentQueueIndex + 1 : this.queue.length
        this.queue.splice(at, 0, entry)
        if (currentQueueIndex !== -1) this.currentIndex = currentQueueIndex
      }
      this.syncNextTrack()
    },

    async togglePlay() {
      if (!this.currentTrack?.file_path) return

      // play - pause
      if (this.isPlaying) {
        backend.pause()
        this.isPlaying = false
        pushTrayUpdate(this.currentTrack, false, this.shuffleEnabled)
        return
      }

      this.bindAudioOutputEvents()
      if (backend.outputState === "suspended") await backend.resumeOutput()

      // pause - play (track already loaded) vs play new track
      if (backend.hasSource && !needsLoad) {
        await backend.play()
        // A session restored onto the engine was loaded without playTrack.
        if (!this.progressTimer) this.startProgressUpdater()
      } else {
        const resumeAt = this.resumeAt
        this.resumeAt = 0
        if (await this.playTrack(this.currentTrack.file_path)) {
          if (resumeAt) this.seekTo(resumeAt)
          this.reportPlayStarted(this.currentTrack)
        }
      }
      this.isPlaying = true
      pushTrayUpdate(this.currentTrack, true, this.shuffleEnabled)
    },

    setVolume(level) {
      this.volume = Math.max(0, Math.min(level, 1))
      backend.setVolume(this.volume)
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
      if (this.eqEnabled) backend.setEq(this.eqBands)
      localStorage.setItem("eqBands", JSON.stringify(this.eqBands))
      localStorage.setItem("eqPreset", "Custom")
    },

    applyEQPreset(name) {
      const bands = EQ_PRESETS[name] || this.eqUserPresets[name]
      if (!bands) return
      this.eqBands = bands.slice()
      this.eqPreset = name
      if (this.eqEnabled) backend.setEq(this.eqBands)
      localStorage.setItem("eqBands", JSON.stringify(this.eqBands))
      localStorage.setItem("eqPreset", name)
    },

    // Save the current curve under a name of the listener's choosing. A name that
    // belongs to a built-in preset gets a suffix so the built-ins stay intact.
    // Returns the name it was stored under, or "" when the name is empty or a new
    // preset would go past the limit (overwriting a saved one is always fine).
    saveEQPreset(rawName) {
      let name = String(rawName ?? "").trim().slice(0, 40)
      if (!name) return ""
      if (name in EQ_PRESETS || name === "Custom") name = `${name} (mine)`
      if (!(name in this.eqUserPresets) && Object.keys(this.eqUserPresets).length >= MAX_USER_PRESETS) return ""
      this.eqUserPresets = { ...this.eqUserPresets, [name]: this.eqBands.slice() }
      this.eqPreset = name
      localStorage.setItem("eqUserPresets", JSON.stringify(this.eqUserPresets))
      localStorage.setItem("eqPreset", name)
      return name
    },

    deleteEQPreset(name) {
      if (!(name in this.eqUserPresets)) return
      const { [name]: _gone, ...rest } = this.eqUserPresets
      this.eqUserPresets = rest
      localStorage.setItem("eqUserPresets", JSON.stringify(rest))
      if (this.eqPreset === name) {
        this.eqPreset = "Custom" // the curve stays; it just has no saved name now
        localStorage.setItem("eqPreset", "Custom")
      }
    },

    setEQEnabled(enabled) {
      this.eqEnabled = enabled
      backend.setEq(enabled ? this.eqBands : this.eqBands.map(() => 0))
      localStorage.setItem("eqEnabled", String(enabled))
    },

    setNormalizationEnabled(enabled) {
      this.normalizationEnabled = enabled
      localStorage.setItem("normalizationEnabled", String(enabled))
      backend.setNormalization(enabled)
    },

    async refreshOutputDevices() {
      this.outputDevicesStatus = "loading"
      try {
        if (this.playbackEngine === "native") {
          const r = await window.api.engine.request("list_devices")
          if (!r.ok) throw new Error(r.message || r.code)
          this.outputDevices = filterEngineDevices(r.reply.devices).map((d) => ({
            deviceId: d.id,
            label: d.name,
            kind: "audiooutput",
            isDefault: d.is_default,
            // null when the engine cannot say what the device accepts.
            exclusive: d.capabilities ? !!d.capabilities.exclusive : null,
          }))
          this.outputDevicesStatus = "ready"
          return
        }
        const devices = await navigator.mediaDevices.enumerateDevices()
        this.outputDevices = devices.filter((d) => d.kind === "audiooutput")
        this.outputDevicesStatus = "ready"
      } catch (err) {
        this.outputDevicesStatus = "error"
        window.api.error?.(`player :: failed to enumerate output devices: ${err?.message}`)
      }
    },

    // Device labels are hidden until the user grants a media permission at
    // least once (a browser privacy measure) - request+immediately drop a
    // mic stream purely to unlock labels, then re-enumerate.
    async requestDeviceLabelsPermission() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        stream.getTracks().forEach((track) => track.stop())
        this.deviceLabelsDenied = false
        await this.refreshOutputDevices()
      } catch (err) {
        this.deviceLabelsDenied = true
        window.api.info?.(`player :: device-name permission denied: ${err?.message}`)
      }
    },

    // The selection only moves once the backend accepted the device, so the list
    // never shows a device as active that is not actually playing.
    // The system default always exists, so choosing it applies immediately.
    async setOutputDevice(deviceId) {
      this.outputDeviceError = ""
      const commit = () => {
        this.outputDeviceId = deviceId
        localStorage.setItem(OUTPUT_DEVICE_KEYS[this.playbackEngine], deviceId)
      }
      if (deviceId === "") commit()
      try {
        await settingsBackend().setOutputDevice(deviceId)
        // The Apple element takes browser device ids; the engine's mean nothing to it.
        if (this.appleEncrypted && this.playbackEngine === "web") await backend.setOutputDevice(deviceId)
        if (deviceId !== "") commit()
        return true
      } catch (err) {
        this.outputDeviceError = err?.message || "unknown"
        window.api.error?.(`player :: failed to set output device: ${err?.message}`)
        return false
      }
    },

    // Native engine: open the device in shared or exclusive mode. The choice is
    // kept only once the engine accepted it. Leaving exclusive switches
    // bit-perfect off, which needs exclusive access.
    async setOutputMode(mode) {
      const next = mode === "exclusive" ? "exclusive" : "shared"
      return this.applyOutputMode(next, next === "exclusive" && this.bitPerfect)
    },

    async setBitPerfect(enabled) {
      return this.applyOutputMode(this.outputMode, this.outputMode === "exclusive" && !!enabled)
    },

    async setDop(enabled) {
      return this.applyOutputMode(this.outputMode, this.bitPerfect, !!enabled)
    },

    // Only the native engine can analyse a file, and only local ones.
    async loadWaveform(filePath) {
      this.waveform = []
      if (!this.engineFeatures.phase4 || typeof backend.waveform !== "function") return
      if (!filePath || isRemotePath(filePath)) return
      const peaks = await backend.waveform(filePath, WAVEFORM_POINTS)
      if (this.currentTrack?.file_path === filePath) this.waveform = peaks
    },

    async applyOutputMode(mode, bitPerfect, dop = this.dop) {
      const nextDop = mode === "exclusive" && dop
      this.outputDeviceError = ""
      try {
        await settingsBackend().setOutputMode(mode, bitPerfect, nextDop)
        this.outputMode = mode
        this.bitPerfect = bitPerfect
        this.dop = nextDop
        localStorage.setItem(DOP_KEY, String(nextDop))
        localStorage.setItem(OUTPUT_MODE_KEY, mode)
        localStorage.setItem(BIT_PERFECT_KEY, String(bitPerfect))
        return true
      } catch (err) {
        this.outputDeviceError = err?.message || "unknown"
        window.api.error?.(`player :: failed to set output mode: ${err?.message}`)
        return false
      }
    },

    // The engine reported how it opened the device.
    handleOutputInfo(info) {
      this.outputInfo = info
      this.outputSampleRate = info?.sampleRate ?? 0
    },

    // --- choosing the playback engine ---------------------------------------

    // Called once at startup: if the user chose the native engine, bring it up.
    // A failure puts the web backend back (and says so) rather than leaving
    // the app silent.
    async initPlaybackEngine() {
      if (localStorage.getItem("playbackEngine") !== "native") return
      const ok = await this.setPlaybackEngine("native", { startup: true })
      if (!ok) window.api.warn?.("player :: native engine did not start, using the web backend")
    },

    // Switch between "web" (the <audio> element and Web Audio graph) and
    // "native" (the echovault-engine process). Downloads the engine first if
    // it is not installed. Keeps the current track and position, and resumes
    // if it was playing. Resolves true when `mode` is active afterwards.
    async setPlaybackEngine(mode, { startup = false } = {}) {
      if (mode !== "web" && mode !== "native") return false
      const isAppleActive =
        !startup &&
        (this.currentTrack?.source === "apple" ||
          isRemotePath(this.currentTrack?.file_path))
      if (mode === "native" && isAppleActive) {
        window.api.showToast?.(
          isServerPath(this.currentTrack?.file_path)
            ? "Server songs use Chromium audio only. Play a local track to switch to the native engine."
            : isYouTubePath(this.currentTrack?.file_path)
              ? "YouTube Music uses Chromium audio only. Play a local track to switch to the native engine."
              : "Apple Music currently uses Chromium audio only. Play a local track to switch to the native engine.",
          "info"
        )
        return false
      }
      if (mode === this.playbackEngine) {
        localStorage.setItem("playbackEngine", mode)
        return true
      }
      // Set before the first await: a double click must not start two switches.
      if (engineSwitching) return false
      engineSwitching = true
      try {
        let next = webBackend
        if (mode === "native") {
          next = await this.prepareNativeBackend()
          if (!next) {
            // On startup the saved choice stays, so a temporary failure does not
            // lose it; the toast tells the user the web player is in use.
            if (!startup) localStorage.setItem("playbackEngine", "web")
            return false
          }
        }

        await this.swapBackend(next, mode)
        localStorage.setItem("playbackEngine", mode)
        this.engineSwitch = { phase: "idle", pct: null, error: "" }
        return true
      } finally {
        engineSwitching = false
      }
    },

    // Install (if needed) and start the engine, and wrap it in a backend.
    // Returns null, with `engineSwitch` and a toast saying why, if it cannot.
    async prepareNativeBackend() {
      const fail = (message) => {
        this.engineSwitch = { phase: "failed", pct: null, error: message }
        window.api.error?.(`player :: native engine unavailable :: ${message}`)
        window.api.showToast?.(`Couldn't start the native audio engine: ${message}. Using the standard player.`, "error")
        return null
      }
      const api = window.api.engine
      if (!api) return fail("it is not available in this build")

      try {
        const status = await api.status()
        if (!status.supported) return fail("there is no engine for this computer")
        if (!status.installed) return fail("the engine is missing from this install")

        this.engineSwitch = { phase: "starting", pct: null, error: "" }
        const started = await api.start()
        if (!started.ok) return fail(started.message || started.code)
        this.engineInfo = {
          version: started.version || "",
          protocolVersion: started.protocolVersion ?? null,
          state: "ready",
        }
        this.engineFeatures = started.features ?? { phase4: false }
      } catch (err) {
        return fail(err.message || String(err))
      }

      const key = OUTPUT_DEVICE_KEYS.native
      return new EngineBackend(api, {
        volume: this.volume,
        eqGainsDb: this.eqBands.map((gain) => (this.eqEnabled ? gain : 0)),
        normalizationEnabled: this.normalizationEnabled,
        outputDeviceId: localStorage.getItem(key) || "",
        outputMode: readOutputMode(),
        bitPerfect: readBitPerfect(),
        dop: this.engineFeatures.phase4 && readDop(),
      })
    },

    // Make `next` the active backend and carry the current track across.
    async swapBackend(next, mode) {
      const previous = backend
      const track = this.currentTrack?.file_path
      const wasPlaying = this.isPlaying
      const position = previous.currentTime || this.currentTime

      // The old backend must not report anything into the new session.
      previous.onEnded(null)
      previous.onError(null)
      previous.onUnavailable(null)
      previous.onOutputStateChange(null)
      previous.onOutputError(null)
      previous.onTrackChanged(null)
      previous.onOutputInfo(null)
      // The native engine is stopped below (the process ends, which silences
      // it); a pause command sent now would only fail.
      if (previous === webBackend || previous === appleBackend) previous.pause()
      this.stopGapless()
      if (stopEngineStateWatch) {
        stopEngineStateWatch()
        stopEngineStateWatch = null
      }

      // A new play request, so a track still loading in the old backend
      // cannot start itself afterwards.
      playRequestId++
      backend = next
      // An engine parked behind an Apple track goes with the switch.
      const parked = parkedBackend
      parkedBackend = null
      this.streamOnWebBackend = false
      this.appleEncrypted = false
      if (parked && parked !== next && parked !== previous) parked.dispose()
      previous.dispose()
      const hadEngine = [previous, parked].some((b) => b && b !== webBackend && b !== appleBackend)
      if (hadEngine && window.api.engine) {
        window.api.engine.stop().catch(() => {})
      }

      this.playbackEngine = mode
      if (mode === "web") this.engineInfo = { version: "", protocolVersion: null, state: "" }
      this.outputSampleRate = backend.outputSampleRate
      this.outputInfo = null
      this.waveform = []
      if (mode === "web") this.engineFeatures = { phase4: false }
      this.outputDevices = []
      this.outputDeviceId = localStorage.getItem(OUTPUT_DEVICE_KEYS[mode]) || ""

      if (mode === "web") {
        // The web graph kept its settings, but may have missed changes made
        // while the native engine was active.
        this.applySoundSettings()
        if (this.outputDeviceId) backend.setOutputDevice(this.outputDeviceId).catch(() => {})
      } else {
        backend.onUnavailable((reason) => this.handleEngineUnavailable(reason))
        backend.onOutputInfo((info) => this.handleOutputInfo(info))
        backend.onTrackChanged((path) => this.handleGaplessJoin(path))
        this.startGapless()
        // Keep the player bar's engine state (ready, restarting, ...) current.
        stopEngineStateWatch = window.api.engine.onState(({ state }) => {
          this.engineInfo = { ...this.engineInfo, state }
        })
      }

      if (!track) return
      // An Apple track has its own route. Load nothing: the next play goes
      // through playTrack, from here.
      if (!wasPlaying && isRemotePath(track)) {
        needsLoad = true
        this.resumeAt = position
        return
      }
      if (wasPlaying) {
        const started = await this.playTrack(track)
        if (started && position > 0) {
          backend.seek(position)
          this.currentTime = position
        }
      } else {
        // Loaded and positioned, paused: play() resumes from here. The new
        // backend still needs the handlers playTrack would have set, or the
        // track would just stop at its end once resumed.
        backend.onError(null)
        this.bindAudioOutputEvents()
        const replayGain = await this.replayGainFor(track)
        backend.load(track, { normalize: this.normalizationEnabled, replayGain, ...streamOptions(track, this.currentTrack) })
        this.bindTrackEvents(playRequestId)
        if (position > 0) backend.seek(position)
        this.syncNextTrack()
      }
    },

    // The native engine crashed for good (it was restarted five times in a
    // row, or speaks another protocol). Go back to the web backend.
    async handleEngineUnavailable(reason) {
      window.api.error?.(`player :: native engine unavailable (${reason}), switching to the web backend`)
      window.api.showToast?.(
        "The native audio engine stopped working. Switched back to the standard player. You can turn it on again in Settings.",
        "error"
      )
      await this.setPlaybackEngine("web")
    },

    toggleLyricsPanel() {
      this.showLyricsPanel = !this.showLyricsPanel
      const t = this.currentTrack
      window.api.info?.(
        `player :: lyrics panel ${this.showLyricsPanel ? "opened" : "closed"} source=${t?.source ?? "-"} apple_id=${t?.apple_id ?? "-"} catalog_id=${t?.catalog_id ?? "-"} file_path=${t?.file_path ?? "-"} hasLyrics=${Boolean(this.lyrics?.text)}`
      )
    },

    async getLyrics() {
      if (!this.currentTrack?.file_path) {
        return
      }

      const filePath = this.currentTrack.file_path
      const fetchOnline = isOnlineLyricsEnabled()

      try {
        let lyrics = null
        if (this.currentTrack.source === "apple") {
          window.api.info?.(
            `player :: getLyrics apple apple_id=${this.currentTrack.apple_id} catalog_id=${this.currentTrack.catalog_id} bridge=${Boolean(window.api.apple?.getLyrics)}`
          )
          // Library songs carry an "i.xxx" apple_id; the lyrics endpoint needs the numeric catalog id.
          const lyricsId = this.currentTrack.catalog_id || this.currentTrack.apple_id
          if (lyricsId && window.api.apple?.getLyrics) {
            lyrics = await window.api.apple.getLyrics(lyricsId)
          }
        } else if (this.currentTrack.source === "youtube") {
          // No file to read: the lookup goes by name.
          const { title, artist, album, duration } = this.currentTrack
          lyrics = await window.api.youtube.lyrics({ title, artist, album, duration }, { fetchOnline })
        } else {
          lyrics = await window.api.getLyrics(filePath, { fetchOnline })
        }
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
    async playQueue(tracks, startIndex = 0, sourceId = null) {
      if (!tracks || tracks.length === 0) return

      this.queue = [...tracks]
      queueSource = sourceId && { id: sourceId, queue: toRaw(this.queue) }
      this.currentIndex = startIndex
      await this.setTrack(this.queue[startIndex], false) // false = don't re-add to queue
    },

    // Several songs at once, keeping their order.
    async enqueueMany(tracks, { next = false } = {}) {
      if (!tracks.length) return
      if (!this.queue.length || !this.currentTrack?.file_path) return this.playQueue(tracks, 0)
      // each "next" lands right after the current song, so the last one goes in first
      for (const track of next ? [...tracks].reverse() : tracks) await this.enqueueTrack(track, { next })
    },

    // Past the last YouTube song the queue carries on with similar ones.
    async extendRadio() {
      const order = this.shuffleEnabled ? this.shuffleOrder : this.queue
      const last = this.queue[this.queue.length - 1]
      if (this.repeatMode !== "off" || this.currentIndex < order.length - 1 || !window.api.youtube?.radio) return
      const queue = toRaw(this.queue)
      const reply = await window.api.youtube.radio(this.currentTrack.video_id).catch(() => null)
      // the queue may have been replaced or added to meanwhile
      if (!reply?.ok || toRaw(this.queue) !== queue || this.queue[this.queue.length - 1] !== last) return
      const queued = new Set(this.queue.map((t) => t.file_path))
      this.appendToQueue(reply.data.filter((t) => !queued.has(t.file_path)))
    },

    extendQueue(sourceId, tracks) {
      if (queueSource?.id !== sourceId || toRaw(this.queue) !== queueSource.queue) return
      this.appendToQueue(tracks)
    },

    appendToQueue(tracks) {
      const oldLength = this.queue.length
      this.queue.push(...tracks)

      // Mix the new songs into what has not played yet, keeping history.
      if (this.shuffleEnabled && this.shuffleOrder.length === oldLength) {
        const rest = this.shuffleOrder.slice(this.currentIndex + 1).concat(tracks.map((_, i) => oldLength + i))
        this.shuffleOrder = this.shuffleOrder
          .slice(0, this.currentIndex + 1)
          .concat(buildShuffleOrder(rest.length).map((i) => rest[i]))
      }
      this.syncNextTrack()
    },

    notifyLikedChange() {
      this.likedUpdated++
    },

    toggleShuffle() {
      this.shuffleEnabled = !this.shuffleEnabled
      localStorage.setItem("shuffleEnabled", String(this.shuffleEnabled))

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
      localStorage.setItem("repeatMode", this.repeatMode)
      window.api.info("Repeat mode:", this.repeatMode)
    },

    checkAudioMemory() {
      window.api.info("=== Audio Memory Check ===")

      const d = backend.diagnostics()
      window.api.info("AudioContext state:", d.outputState)
      window.api.info("AudioContext sample rate:", d.outputSampleRate)
      window.api.info("AudioContext current time:", d.outputTime.toFixed(2), "s")
      window.api.info("Audio element src set:", d.hasSource)
      window.api.info("Audio element readyState:", d.readyState)
      window.api.info("Audio element duration:", d.duration)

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
      return backend.currentTime || this.currentTime
    },

    startProgressUpdater() {
      if (this.progressTimer) clearInterval(this.progressTimer)

      this.progressTimer = setInterval(() => {
        if (this.isPlaying) {
          const position = backend.poll({ normalize: this.normalizationEnabled })

          this.currentTime = position.currentTime
          this.duration = isFinite(position.duration)
            ? position.duration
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
            // the same point counts as a play in the listener's YouTube history
            if (this.currentTrack.source === "youtube") window.api.youtube?.reportPlay?.(this.currentTrack.video_id)
          }
        }
      }, 200)
    },

    seekTo(targetTime) {
      if (!this.currentTrack?.file_path) return
      const duration = backend.duration
      if (!isFinite(duration)) return

      const t = Math.max(0, Math.min(targetTime, duration))
      backend.seek(t)
      this.currentTime = t
      this.progress = duration > 0 ? t / duration : 0

      // A seek that has to reload shows the loading state.
      const settled = backend.seekSettled?.()
      if (settled) {
        const request = playRequestId
        this.isLoading = true
        settled.finally(() => {
          if (request === playRequestId) this.isLoading = false
        })
      }
    },
  },
})
