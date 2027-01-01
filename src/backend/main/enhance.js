import fs from "node:fs"
import path from "node:path"
import { spawn } from "node:child_process"
import { ipcMain } from "electron"
import { extractMetadata } from "./scanner.js"
import { serialized } from "./trackDedupe.js"
import { checkReady, sha256File, enhancerSupport } from "./downloader.js"
import {
  GET_TRACK_BY_PATH,
  INSERT_ARTIST_IF_NOT_EXISTS,
  GET_ARTIST_BY_NAME,
  UPSERT_TRACK,
  UPDATE_TRACK_ORDER,
  MARK_TRACK_ENHANCED,
} from "../db/queries.js"
import log from "../../logger.js"

const OUTPUT_FILENAME_SUFFIX = "_reconstructed"
const TITLE_SUFFIX = " (Enhanced)"

/** Maps inference.py's ERROR <CODE> to a user-facing message. */
const ERROR_MESSAGES = {
  MODEL_NOT_FOUND: "Enhancement model files are missing or corrupt.",
  INPUT_READ_FAILED: "Could not read the source audio file.",
  ORT_INIT_FAILED: "The enhancement engine failed to start on this machine.",
  GENERIC: "Enhancement failed unexpectedly.",
}

export function enhancedOutputPath(srcPath) {
  const dir = path.dirname(srcPath)
  const base = path.basename(srcPath, path.extname(srcPath))
  return path.join(dir, `${base}${OUTPUT_FILENAME_SUFFIX}.flac`)
}

export function sanitizeFileName(name) {
  // eslint-disable-next-line no-control-regex
  const cleaned = String(name ?? "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/[. ]+$/, "")
  return cleaned || "track"
}

export function uniqueOutputPath(dir, inputPath, exists = fs.existsSync) {
  const base = sanitizeFileName(path.basename(inputPath, path.extname(inputPath)))
  let candidate = path.join(dir, `${base}${OUTPUT_FILENAME_SUFFIX}.flac`)
  for (let n = 2; exists(candidate); n++) {
    candidate = path.join(dir, `${base}${OUTPUT_FILENAME_SUFFIX} (${n}).flac`)
  }
  return candidate
}

/** Rename `src` to `dest`; across devices (EXDEV) fall back to copy + unlink. */
export function moveFile(src, dest, fsImpl = fs) {
  try {
    fsImpl.renameSync(src, dest)
  } catch (err) {
    if (err?.code !== "EXDEV") throw err
    fsImpl.copyFileSync(src, dest)
    fsImpl.unlinkSync(src)
  }
}

/**
 * Starts the frozen inference binary on one file, parsing its stdout/stderr contract:
 *   stdout  PROGRESS <0-100> | DONE <path>
 *   stderr  ERROR <CODE> <message>
 * onProgress(pct) is called per PROGRESS line. Returns { promise, cancel }; a canceled
 * run rejects with an Error whose `.canceled === true`.
 */
export function startInference({ binaryPath, modelPath, configPath, input, output }, onProgress) {
  let child = null
  let canceled = false
  const promise = new Promise((resolve, reject) => {
    child = spawn(
      binaryPath,
      ["--model", modelPath, "--config", configPath, "--input", input, "--output", output, "--provider", "auto"],
      { windowsHide: true }
    )

    let stdoutBuf = ""
    let stderrTail = ""
    let errorCode = null

    child.stdout.on("data", (data) => {
      stdoutBuf += data.toString()
      let idx
      while ((idx = stdoutBuf.indexOf("\n")) !== -1) {
        const line = stdoutBuf.slice(0, idx).trim()
        stdoutBuf = stdoutBuf.slice(idx + 1)
        if (line.startsWith("PROGRESS ")) {
          const pct = parseInt(line.slice(9), 10)
          if (!Number.isNaN(pct)) onProgress(pct)
        }
        // DONE is confirmed via exit code below.
      }
    })

    child.stderr.on("data", (data) => {
      const text = data.toString()
      stderrTail = (stderrTail + text).slice(-2000)
      const match = text.match(/ERROR\s+(\w+)/)
      if (match) errorCode = match[1]
    })

    child.on("error", (err) => reject(new Error(`failed to launch enhancer: ${err.message}`)))

    child.on("close", (code) => {
      if (canceled) {
        const err = new Error("canceled")
        err.canceled = true
        return reject(err)
      }
      if (code === 0) return resolve()
      const message = ERROR_MESSAGES[errorCode] || ERROR_MESSAGES.GENERIC
      log.error(`enhance :: inference exited ${code} (${errorCode}) :: ${stderrTail}`)
      reject(new Error(message))
    })
  })

  const cancel = () => {
    if (canceled) return
    canceled = true
    if (child) child.kill()
  }
  return { promise, cancel }
}

export function runInference(args, onProgress) {
  return startInference(args, onProgress).promise
}

/**
 * Inserts the enhanced FLAC as a new track under the given folder,
 * reusing the scanner's metadata + upsert path. Returns the new track row.
 */
export async function addEnhancedTrack(
  db,
  { flacPath, folderId, sourceTrack = null, sourceTitle = null, sourceArtist = null }
) {
  const meta = (await extractMetadata(flacPath)) || {}
  const artistName = meta.artist || sourceTrack?.artist || sourceArtist || "Unknown Artist"

  const baseTitle = meta.title || sourceTrack?.title || sourceTitle || path.basename(flacPath)
  const title = baseTitle.endsWith(TITLE_SUFFIX) ? baseTitle : `${baseTitle}${TITLE_SUFFIX}`

  const hash = await sha256File(flacPath)
  const size = fs.statSync(flacPath).size

  // Same process-wide queue the scanner/watcher use: the watched output folder
  // can otherwise race this insert into a duplicate row.
  return serialized(async () => {
    db.prepare(INSERT_ARTIST_IF_NOT_EXISTS).run(artistName)
    const artistRow = db.prepare(GET_ARTIST_BY_NAME).get(artistName)
    const artistId = artistRow?.id || null

    db.prepare(UPSERT_TRACK).run(
      folderId,
      artistId,
      flacPath,
      title,
      meta.album || sourceTrack?.album || "",
      artistName,
      meta.duration || 0,
      meta.cover || null,
      size,
      hash
    )
    db.prepare(MARK_TRACK_ENHANCED).run(flacPath)
    db.prepare(UPDATE_TRACK_ORDER).run(
      meta.order?.trackNo || sourceTrack?.track_no || 0,
      meta.order?.discNo || sourceTrack?.disc_no || 0,
      meta.order?.albumArtist || sourceTrack?.album_artist || "",
      meta.order?.genre || sourceTrack?.genre || "",
      meta.order?.year || sourceTrack?.year || 0,
      flacPath
    )

    return db.prepare(GET_TRACK_BY_PATH).get(flacPath)
  })
}

export function registerEnhanceHandlers() {
  // Lets the renderer tailor copy (e.g. skip a spinner) when assets are already cached.
  ipcMain.handle("enhance:check-ready", async () => {
    try {
      return await checkReady()
    } catch (err) {
      log.error("enhance :: check-ready failed :: ", err.message)
      return { supported: enhancerSupport().supported, ready: false, totalBytes: 0, items: [] }
    }
  })
}
