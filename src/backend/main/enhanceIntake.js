import path from "node:path"
import log from "../../logger.js"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"
import { GET_TRACK_BY_ID, GET_TRACK_BY_PATH } from "../db/queries.js"

const MAX_DEPTH = 5
const MAX_FILES = 500

function dedupeKey(p, platform) {
  const resolved = path.resolve(p)
  return platform === "win32" || platform === "darwin" ? resolved.toLowerCase() : resolved
}

function isMp3(p) {
  return path.extname(p).toLowerCase() === ".mp3"
}

// Recursively list .mp3 files (no symlink following), stopping at `limit` files.
async function expandDir(fsp, dir, depth, out, limit) {
  if (depth > MAX_DEPTH || out.length >= limit) return
  let entries
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch (err) {
    log.warn(`enhanceIntake :: cannot read directory ${dir}: ${err.message}`)
    return
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    if (out.length >= limit) return
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) await expandDir(fsp, full, depth + 1, out, limit)
    else if (entry.isFile() && isMp3(entry.name)) out.push(full)
  }
}

function alreadyEnhanced(db, inputPath, outputDir) {
  const ext = path.extname(inputPath)
  const base = `${path.basename(inputPath, ext)}_reconstructed.flac`
  const dirs = [outputDir, path.dirname(inputPath)].filter(Boolean)
  const stmt = db.prepare(GET_TRACK_BY_PATH)
  return dirs.some((d) => !!stmt.get(path.join(d, base)))
}

/**
 * Validate dropped/picked inputs.
 * @returns {Promise<{accepted: object[], rejected: {name: string, reason: string}[]}>}
 */
export async function collectInputs({ paths = [], trackIds = [] } = {}, deps, platform = process.platform) {
  const { fs, db, existingInputs = new Set(), outputDir } = deps
  const fsp = fs.promises
  const accepted = []
  const rejected = []
  const seen = new Set()
  for (const e of existingInputs) seen.add(dedupeKey(e, platform))

  // Each item: { file, name, explicit, trackRow }
  const items = []
  let expanded = 0

  for (const p of paths) {
    let st
    try {
      st = await fsp.lstat(p)
    } catch {
      rejected.push({ name: path.basename(p), reason: "missing" })
      continue
    }
    if (st.isDirectory()) {
      const found = []
      await expandDir(fsp, p, 1, found, MAX_FILES - expanded)
      expanded += found.length
      for (const f of found) items.push({ file: f, explicit: false })
    } else {
      items.push({ file: p, explicit: true })
    }
  }

  for (const id of trackIds) {
    let row
    try {
      row = db.prepare(GET_TRACK_BY_ID).get(id)
    } catch (err) {
      log.warn(`enhanceIntake :: track lookup failed for ${id}: ${err.message}`)
    }
    if (!row || !row.file_path) {
      rejected.push({ name: String(id), reason: "missing" })
      continue
    }
    items.push({ file: row.file_path, explicit: true, row })
  }

  for (const { file, row } of items) {
    const name = path.basename(file)
    const elig = getEnhanceEligibility({ file_path: file })
    if (!elig.ok) {
      rejected.push({ name, reason: elig.reason === "lossless" ? "lossless" : "not-mp3" })
      continue
    }
    const inputPath = path.resolve(file)
    const key = dedupeKey(inputPath, platform)
    if (seen.has(key)) {
      rejected.push({ name, reason: "duplicate" })
      continue
    }
    let st
    try {
      st = await fsp.stat(inputPath)
    } catch (err) {
      rejected.push({ name, reason: err.code === "ENOENT" ? "missing" : "unreadable" })
      continue
    }
    if (!st.isFile()) {
      rejected.push({ name, reason: "unreadable" })
      continue
    }
    let enhanced = false
    try {
      enhanced = alreadyEnhanced(db, inputPath, outputDir)
    } catch (err) {
      log.warn(`enhanceIntake :: already-enhanced lookup failed: ${err.message}`)
    }
    if (enhanced) {
      rejected.push({ name, reason: "already-enhanced" })
      continue
    }
    seen.add(key)
    accepted.push({
      inputPath,
      title: row?.title || path.basename(inputPath, path.extname(inputPath)),
      artist: row?.artist || "",
      sizeBytes: st.size,
      trackId: row ? row.id : null,
    })
  }

  return { accepted, rejected }
}
