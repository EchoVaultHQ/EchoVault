import { defineStore } from "pinia"
import { ref } from "vue"
import { useEnhanceStore } from "./enhance.js"
import { usePlaylistsStore } from "./playlists.js"
import { isEngineError } from "../../shared/enhanceErrors.js"

const OUTPUT_KEY = "enhanceOutputDir"
const PLAYLIST_KEY = "enhancePlaylistId"

function readStorage(key) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key, value) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  } catch {
    // storage unavailable - setting just won't persist
  }
}

function logError(err) {
  window.api.error?.(`enhanceQueue store :: ${err?.message || err}`)
}

/**
 * Renderer side of the Enhance Studio queue. The main process owns the queue;
 * this store mirrors its snapshot and live job events, and holds the user's
 * output folder / auto-playlist preferences.
 */
export const useEnhanceQueueStore = defineStore("enhanceQueue", () => {
  const jobs = ref([])
  const running = ref(false)
  const concurrency = ref(1)
  const overallPct = ref(0)
  const etaSec = ref(null)
  const outputDir = ref(readStorage(OUTPUT_KEY))
  const savedPlaylist = readStorage(PLAYLIST_KEY)
  const playlistId = ref(savedPlaylist !== null && savedPlaylist !== "" ? Number(savedPlaylist) : null)
  // download: { pct, message } while first-run assets download, else null
  // error: raw message when fetching/verifying the engine failed (offline, checksum, HTTP), else null
  const engine = ref({ ready: false, supported: true, totalBytes: 0, download: null, checked: false, error: null })
  const rejected = ref([])

  // job ids whose "done" side effects already ran
  const handledDone = new Set()
  let wired = false

  function applySnapshot(s) {
    if (!s) return
    jobs.value = s.jobs ?? []
    running.value = !!s.running
    concurrency.value = s.concurrency ?? concurrency.value
    overallPct.value = s.overallPct ?? 0
    etaSec.value = s.etaSec ?? null
    if (running.value && jobs.value.some((j) => j.state === "running")) engine.value.download = null
  }

  function onJob(job) {
    if (!job) return
    const i = jobs.value.findIndex((j) => j.id === job.id)
    if (i === -1) jobs.value.push({ ...job })
    else jobs.value[i] = { ...jobs.value[i], ...job }
    if (job.state === "running") {
      engine.value.download = null
      engine.value.error = null
    }
    if (job.state === "error" && !engine.value.ready && isEngineError(job.error)) {
      engine.value.download = null
      engine.value.error = job.error
    }
    if (job.state === "done" && !handledDone.has(job.id)) {
      handledDone.add(job.id)
      useEnhanceStore().completedCount++
      if (playlistId.value !== null && job.newTrack) {
        Promise.resolve(usePlaylistsStore().addTrack(playlistId.value, job.newTrack)).catch(logError)
      }
    }
  }

  async function init() {
    if (wired) return
    wired = true
    // main starts with no saved choice; tell it before anything can be queued
    // (this only records the preference - nothing is created until Start)
    try {
      await window.api.setEnhanceOutputPref?.(outputDir.value || null)
    } catch (err) {
      logError(err)
    }
    window.api.onEnhanceJob(onJob)
    window.api.onEnhanceState(applySnapshot)
    window.api.onEnhanceBatchDone(() => {
      engine.value.download = null
      // the first run may just have downloaded the engine: refresh the status card
      refreshEngine()
    })
    window.api.onEnhanceDownloadProgress((d) => {
      engine.value.error = null
      engine.value.download = { pct: d?.pct ?? null, message: d?.message ?? "" }
    })
    try {
      applySnapshot(await window.api.enhanceQueueState())
    } catch (err) {
      logError(err)
    }
    await refreshEngine()
  }

  async function refreshEngine() {
    try {
      const r = await window.api.enhanceCheckReady()
      if (r) {
        engine.value = {
          ...engine.value,
          ready: !!r.ready,
          supported: r.supported !== false,
          totalBytes: r.totalBytes ?? 0,
        }
      }
    } catch (err) {
      logError(err)
    }
    engine.value.checked = true
  }

  async function add(input) {
    try {
      const res = await window.api.enhanceQueueAdd(input)
      if (res?.success === false && res.error) window.api.showToast?.(res.error, "error")
      // keep earlier skips (newest first, capped) so a second add doesn't erase them
      rejected.value = [...(res?.rejected ?? []), ...rejected.value].slice(0, 50)
      for (const job of res?.accepted ?? []) onJob(job)
      return res
    } catch (err) {
      logError(err)
      return null
    }
  }

  function addFiles(files) {
    const paths = Array.from(files).map((f) => window.api.pathForFile(f)).filter(Boolean)
    return add({ paths })
  }

  async function pickFiles() {
    const paths = await window.api.pickEnhanceFiles()
    if (!paths?.length) return null
    return add({ paths })
  }

  async function pickFolder() {
    try {
      const paths = await window.api.pickEnhanceFolder()
      if (!paths?.length) return null
      return add({ paths })
    } catch (err) {
      // an old preload/main (not restarted since the update) lacks the folder picker
      logError(err)
      window.api.showToast?.("Couldn't open the folder picker. Restart EchoVault and try again.", "error")
      return null
    }
  }

  function addLibraryTracks(trackIds) {
    return add({ trackIds })
  }

  async function start() {
    const res = await ensureOutputFolder()
    if (res?.error) return { success: false, error: res.error }
    return window.api.enhanceQueueStart()
  }

  const cancel = (jobId) => window.api.enhanceQueueCancel(jobId)
  // Returns the ids that were active so the caller can offer Undo (a retry of those ids).
  async function cancelAll() {
    const ids = jobs.value.filter((j) => j.state === "queued" || j.state === "running").map((j) => j.id)
    await window.api.enhanceQueueCancel()
    return ids
  }
  async function retryFailed() {
    const ids = jobs.value.filter((j) => j.state === "error").map((j) => j.id)
    await Promise.all(ids.map((id) => window.api.enhanceQueueRetry(id)))
    return ids.length
  }
  // First-run / retry: fetch the engine on its own, without queueing anything.
  async function downloadEngine() {
    engine.value.error = null
    engine.value.download = { pct: null, message: "" }
    try {
      const res = await window.api.downloadEnhanceEngine()
      engine.value.download = null
      if (res?.success === false) engine.value.error = res.error || "download failed"
      await refreshEngine()
      return res
    } catch (err) {
      engine.value.download = null
      engine.value.error = err?.message || "download failed"
      logError(err)
      return { success: false, error: engine.value.error }
    }
  }
  const dismissRejected = () => {
    rejected.value = []
  }
  const retry = (id) => window.api.enhanceQueueRetry(id)
  const remove = (id) => window.api.enhanceQueueRemove(id)

  async function clearFinished() {
    await window.api.enhanceQueueClearFinished()
    jobs.value = jobs.value.filter((j) => j.state === "queued" || j.state === "running")
  }

  async function setConcurrency(n) {
    concurrency.value = n
    await window.api.enhanceQueueSetConcurrency(n)
  }

  function setOutputDir(dir) {
    outputDir.value = dir ?? null
    writeStorage(OUTPUT_KEY, outputDir.value)
  }

  function setPlaylistId(id) {
    playlistId.value = id ?? null
    writeStorage(PLAYLIST_KEY, playlistId.value)
  }

  async function chooseOutputFolder() {
    const dir = await window.api.pickEnhanceOutputFolder()
    if (dir) setOutputDir(dir)
    return dir ?? null
  }

  async function ensureOutputFolder() {
    const res = await window.api.resolveEnhanceOutputFolder(outputDir.value || null)
    if (res?.error) window.api.showToast?.(res.error, "error")
    // A fallback is only for this run: keep the user's saved choice so it is
    // used again once it is writable.
    else if (res?.path && !res.fellBack) setOutputDir(res.path)
    return res
  }

  return {
    jobs,
    running,
    concurrency,
    overallPct,
    etaSec,
    outputDir,
    playlistId,
    engine,
    rejected,
    init,
    refreshEngine,
    addFiles,
    pickFiles,
    pickFolder,
    addLibraryTracks,
    start,
    cancel,
    cancelAll,
    retryFailed,
    downloadEngine,
    dismissRejected,
    retry,
    remove,
    clearFinished,
    setConcurrency,
    setOutputDir,
    setPlaylistId,
    chooseOutputFolder,
    ensureOutputFolder,
  }
})
