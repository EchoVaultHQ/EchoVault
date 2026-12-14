import fs from "node:fs"
import path from "node:path"
import { app, dialog, ipcMain, Notification, powerSaveBlocker, shell } from "electron"
import log from "../../logger.js"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"
import { GET_TRACK_BY_ID } from "../db/queries.js"
import { createEnhanceQueue } from "./enhanceQueue.js"
import { collectInputs } from "./enhanceIntake.js"
import { resolveOutputFolder, peekOutputFolder } from "./enhanceOutput.js"
import { startInference, addEnhancedTrack, uniqueOutputPath, moveFile } from "./enhance.js"
import { checkReady, ensureEnhancerAssets, enhancerSupport } from "./downloader.js"
import { saveQueueInputs, loadQueueInputs } from "./enhanceQueueStore.js"

const FINISHED_STATES = new Set(["done", "error", "canceled"])

const INELIGIBLE_MESSAGES = {
  lossless: "Can't enhance a lossless file",
  "unsupported-format": "Only MP3 files can be enhanced",
  "already-enhanced": "This is already an enhanced track",
}

const REJECT_MESSAGES = {
  lossless: "Can't enhance a lossless file",
  "not-mp3": "Only MP3 files can be enhanced",
  "already-enhanced": "This track has already been enhanced.",
  duplicate: "This track is already in the queue.",
  missing: "Track not found.",
  unreadable: "The file could not be read.",
}

let queue = null
// set on quit so the cancel-everything pass doesn't overwrite the saved queue
let quitting = false

/** The single shared queue (null until registerEnhanceQueueHandlers has run). */
export function getEnhanceQueue() {
  return queue
}

/** Test hook: forget the singleton so a fresh register creates a new queue. */
export function resetEnhanceQueueForTests() {
  queue = null
  quitting = false
}

/** Quit hook: stop any running binary so it can't keep writing into a watched folder. */
export function cancelEnhanceQueue() {
  quitting = true
  try {
    queue?.cancel()
  } catch (err) {
    log.warn(`enhanceQueueHandlers :: cancel on quit failed :: ${err.message}`)
  }
}

export function registerEnhanceQueueHandlers(mainWindow, db, opts = {}) {
  if (queue) return queue
  const persistFile = opts.persistFile ?? path.join(app.getPath("userData"), "enhance-queue.json")

  let outputPref = null
  let blockerId = null
  let startInFlight = null
  let tmpSeq = 0

  // Inference writes to a scratch file and is moved into the output folder only
  // on success, so a crash or quit never leaves a half-written FLAC in a watched
  // folder. Anything left over from a previous run is swept now.
  let tmpDir = null
  try {
    tmpDir = path.join(app.getPath("userData"), "enhancer-tmp")
    fs.rmSync(tmpDir, { recursive: true, force: true })
  } catch (err) {
    log.warn(`enhanceQueueHandlers :: temp sweep failed :: ${err.message}`)
  }

  const alive = () => !(mainWindow.isDestroyed && mainWindow.isDestroyed())
  const send = (channel, payload) => {
    try {
      if (alive()) mainWindow.webContents.send(channel, payload)
    } catch (err) {
      log.warn(`enhanceQueueHandlers :: send ${channel} failed :: ${err.message}`)
    }
  }

  const power = {
    start() {
      try {
        if (blockerId == null) blockerId = powerSaveBlocker.start("prevent-app-suspension")
      } catch (err) {
        log.warn(`enhanceQueueHandlers :: powerSaveBlocker.start failed :: ${err.message}`)
      }
    },
    stop() {
      try {
        if (blockerId != null) powerSaveBlocker.stop(blockerId)
      } catch (err) {
        log.warn(`enhanceQueueHandlers :: powerSaveBlocker.stop failed :: ${err.message}`)
      } finally {
        blockerId = null
      }
    },
  }

  const setProgress = (value) => {
    try {
      if (alive() && typeof mainWindow.setProgressBar === "function") mainWindow.setProgressBar(value)
    } catch (err) {
      log.warn(`enhanceQueueHandlers :: setProgressBar failed :: ${err.message}`)
    }
  }

  const notifyBatchDone = ({ done = 0, failed = 0, canceled = 0 }) => {
    try {
      if (done + failed + canceled === 0) return
      if (!Notification.isSupported()) return
      if (alive() && mainWindow.isFocused()) return
      const parts = [`${done} enhanced`]
      if (failed) parts.push(`${failed} failed`)
      if (canceled) parts.push(`${canceled} canceled`)
      new Notification({ title: "Enhancement finished", body: parts.join(", ") }).show()
    } catch (err) {
      log.warn(`enhanceQueueHandlers :: notification failed :: ${err.message}`)
    }
  }

  // Legacy per-track events (store/enhance.js) until the Studio UI replaces it.
  const legacyEvents = (job) => {
    if (job.trackId == null) return
    if (job.state === "running") {
      send("enhance:progress", { trackId: job.trackId, phase: "enhance", pct: job.pct, message: "Enhancing…" })
    } else if (job.state === "done") {
      send("enhance:done", { trackId: job.trackId, newTrack: job.newTrack })
    } else if (job.state === "error") {
      send("enhance:error", { trackId: job.trackId, error: job.error })
    } else if (job.state === "canceled") {
      // lets the legacy store drop its "Enhancing�" state (silently)
      send("enhance:error", { trackId: job.trackId, canceled: true })
    }
  }

  let persistTimer = null
  const persist = () => {
    if (quitting || persistTimer) return
    persistTimer = setTimeout(() => {
      persistTimer = null
      if (quitting) return
      try {
        saveQueueInputs(fs, persistFile, queue.snapshot().jobs)
      } catch (err) {
        log.warn(`enhanceQueueHandlers :: persisting the queue failed :: ${err.message}`)
      }
    }, 400)
    persistTimer.unref?.()
  }

  const emit = (event, payload) => {
    send(`enhance:${event}`, payload)
    if (event === "state") persist()
    if (event === "job") legacyEvents(payload)
    else if (event === "state") setProgress(payload.running ? payload.overallPct / 100 : -1)
    else if (event === "batch-done") {
      setProgress(-1)
      notifyBatchDone(payload)
    }
  }

  queue = createEnhanceQueue({
    startInference,
    addEnhancedTrack: (a) =>
      addEnhancedTrack(db, {
        flacPath: a.flacPath,
        folderId: a.folderId,
        sourceTrack: a.trackId ? db.prepare(GET_TRACK_BY_ID).get(a.trackId) : null,
        sourceTitle: a.sourceTitle,
        sourceArtist: a.sourceArtist,
      }),
    uniqueOutputPath: (dir, input, isReserved = () => false) =>
      uniqueOutputPath(dir, input, (p) => isReserved(p) || fs.existsSync(p)),
    tempPath: (finalPath) => {
      fs.mkdirSync(tmpDir, { recursive: true })
      return path.join(tmpDir, `${Date.now()}-${tmpSeq++}-${path.basename(finalPath)}`)
    },
    moveFile: (src, dest) => moveFile(src, dest),
    getPaths: () =>
      ensureEnhancerAssets((p) => send("enhance:download-progress", { phase: p.phase, pct: p.pct, message: p.message })),
    resolveOutput: () => resolveOutputFolder(db, outputPref),
    emit,
    power,
    rm: (p) => fs.rmSync(p, { force: true, maxRetries: 5, retryDelay: 100 }),
    now: () => Date.now(),
  })

  // Bring back what was queued when the app last closed (as queued; the user presses Start).
  try {
    const restored = loadQueueInputs(fs, persistFile)
    if (restored.length) queue.add(restored)
  } catch (err) {
    log.warn(`enhanceQueueHandlers :: restoring the queue failed :: ${err.message}`)
  }

  async function addToQueue(input) {
    try {
      const existingInputs = new Set(
        queue
          .snapshot()
          .jobs.filter((j) => !FINISHED_STATES.has(j.state))
          .map((j) => j.inputPath)
      )
      // Side-effect free: the folder is only created/registered when the queue starts.
      const outputDir = peekOutputFolder(outputPref)
      const { accepted, rejected } = await collectInputs(
        { paths: input?.paths || [], trackIds: input?.trackIds || [] },
        { fs, db, existingInputs, outputDir }
      )
      const jobs = accepted.length ? queue.add(accepted) : []
      return { accepted: jobs, rejected }
    } catch (err) {
      log.error(`enhanceQueueHandlers :: queue-add failed :: ${err.message}`)
      return { success: false, error: err.message, accepted: [], rejected: [] }
    }
  }

  // One start (and one download prompt) at a time; a second caller shares it.
  function startQueue() {
    if (startInFlight) return startInFlight
    startInFlight = doStartQueue().finally(() => {
      startInFlight = null
    })
    return startInFlight
  }

  async function doStartQueue() {
    if (queue.snapshot().running) {
      queue.start() // no-op; new jobs are picked up by the running queue
      return { success: true }
    }
    const status = await checkReady()
    if (!status.supported) return { success: false, error: "unsupported-platform" }
    if (!status.ready) {
      const mb = status.totalBytes ? Math.round(status.totalBytes / 1e6) : null
      const detail = mb
        ? `EchoVault needs a one-time ${mb} MB download (AI model + engine) to enhance audio.`
        : "EchoVault needs a one-time download (AI model + engine) to enhance audio."
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "question",
        buttons: ["Cancel", "Download"],
        defaultId: 1,
        cancelId: 0,
        title: "Download enhancer",
        message: "Enable AI audio enhancement?",
        detail,
      })
      if (response !== 1) return { success: false, canceled: true }
    }
    queue.start()
    return { success: true }
  }

  // Explicit engine download from the engine card: the click is the consent, so no extra dialog.
  let downloading = null
  ipcMain.handle("enhance:download-engine", async () => {
    if (downloading) return downloading
    downloading = (async () => {
      try {
        const status = await checkReady()
        if (!status.supported) return { success: false, error: "unsupported-platform" }
        if (status.ready) return { success: true }
        await ensureEnhancerAssets((p) => send("enhance:download-progress", { phase: p.phase, pct: p.pct, message: p.message }))
        return { success: true }
      } catch (err) {
        log.error(`enhanceQueueHandlers :: engine download failed :: ${err.message}`)
        return { success: false, error: err.message }
      } finally {
        downloading = null
      }
    })()
    return downloading
  })

  ipcMain.handle("enhance:queue-add", (_e, input) => addToQueue(input))

  ipcMain.handle("enhance:queue-start", async () => {
    try {
      return await startQueue()
    } catch (err) {
      log.error(`enhanceQueueHandlers :: start failed :: ${err.message}`)
      return { success: false, error: err.message }
    }
  })

  ipcMain.handle("enhance:queue-cancel", (_e, jobId) => {
    queue.cancel(jobId)
    return { success: true }
  })
  ipcMain.handle("enhance:queue-retry", (_e, jobId) => {
    queue.retry(jobId)
    return { success: true }
  })
  ipcMain.handle("enhance:queue-remove", (_e, jobId) => {
    const job = queue.snapshot().jobs.find((j) => j.id === jobId)
    queue.remove(jobId)
    if (job && job.state === "queued" && job.trackId != null) {
      legacyEvents({ ...job, state: "canceled" })
    }
    return { success: true }
  })
  ipcMain.handle("enhance:queue-clear-finished", () => {
    queue.clearFinished()
    return { success: true }
  })
  ipcMain.handle("enhance:queue-set-concurrency", (_e, n) => {
    queue.setConcurrency(n)
    return { success: true }
  })
  ipcMain.handle("enhance:queue-state", () => queue.snapshot())

  ipcMain.handle("enhance:pick-files", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "MP3 audio", extensions: ["mp3"] }],
    })
    return result.canceled ? [] : result.filePaths
  })

  // Source folder: collectInputs expands it (MP3s only, subfolders included).
  ipcMain.handle("enhance:pick-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory"] })
    return result.canceled ? [] : result.filePaths
  })

  ipcMain.handle("enhance:pick-output-folder", async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ["openDirectory", "createDirectory"],
    })
    if (result.canceled || !result.filePaths?.length) return null
    outputPref = result.filePaths[0]
    return outputPref
  })

  // Renderer pushes its saved choice at startup so every path (menu, drop, Start)
  // honours it; nothing is created or registered until the queue starts.
  ipcMain.handle("enhance:set-output-pref", (_e, dir) => {
    outputPref = typeof dir === "string" && dir ? dir : null
    return { success: true }
  })

  ipcMain.handle("enhance:resolve-output-folder", async (_e, requested) => {
    outputPref = requested || null
    try {
      return await resolveOutputFolder(db, outputPref)
    } catch (err) {
      log.error(`enhanceQueueHandlers :: resolve-output-folder failed :: ${err.message}`)
      return { path: null, error: err.message }
    }
  })

  ipcMain.handle("enhance:reveal", (_e, filePath) => {
    if (typeof filePath !== "string" || !filePath) return { success: false }
    shell.showItemInFolder(filePath)
    return { success: true }
  })

  // Legacy single-track entry point: enqueue by id and start the shared queue.
  ipcMain.handle("enhance:track", async (_event, trackId) => {
    try {
      const track = db.prepare(GET_TRACK_BY_ID).get(trackId)
      if (!track) return { success: false, error: "Track not found." }
      if (!enhancerSupport().supported) {
        return { success: false, error: "AI enhancement is not available on this platform" }
      }
      const eligibility = getEnhanceEligibility(track)
      if (!eligibility.ok) {
        return {
          success: false,
          error: INELIGIBLE_MESSAGES[eligibility.reason] || "This track can't be enhanced",
        }
      }
      const added = await addToQueue({ trackIds: [trackId] })
      if (added.success === false) return { success: false, error: added.error }
      const { accepted, rejected } = added
      if (!accepted.length) {
        const reason = rejected[0]?.reason
        return { success: false, error: REJECT_MESSAGES[reason] || "This track can't be enhanced" }
      }
      let ok = false
      try {
        const started = await startQueue()
        if (!started.success) {
          if (started.error === "unsupported-platform") {
            return { success: false, error: "AI enhancement is not available on this platform" }
          }
          return started
        }
        ok = true
        return { success: true, queued: true }
      } finally {
        // a declined/failed start must not leave the job stranded in the queue
        if (!ok) for (const job of accepted) queue.remove(job.id)
      }
    } catch (err) {
      log.error(`enhanceQueueHandlers :: enhance:track failed :: ${err.message}`)
      return { success: false, error: err.message }
    }
  })

  return queue
}
