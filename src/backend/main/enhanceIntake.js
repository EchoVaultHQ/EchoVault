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
// `state.truncated` is set when more files existed than the limit allowed.
async function expandDir(fsp, dir, depth, out, limit, state) {
  if (depth > MAX_DEPTH) return
  let entries
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch (err) {
    log.warn(`enhanceIntake :: cannot read directory ${dir}: ${err.message}`)
    return
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    if (state.truncated) return
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) await expandDir(fsp, full, depth + 1, out, limit, state)
    else if (entry.isFile() && isMp3(entry.name)) {
      if (out.length >= limit) {
        state.truncated = true
        return
      }
      out.push(full)
    }
  }
}

// An MP3 starts with an ID3v2 tag or an MPEG frame sync (11 set bits). Anything
// else with a .mp3 name is a renamed or damaged file the model can't decode.
async function looksLikeMp3(fsp, file) {
  if (typeof fsp.open !== "function") return true
  let handle
  try {
    handle = await fsp.open(file, "r")
    const buf = Buffer.alloc(3)
    const { bytesRead } = await handle.read(buf, 0, 3, 0)
    if (bytesRead < 3) return false
    if (buf.toString("latin1") === "ID3") return true
    return buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0
  } catch {
    return true // unreadable here is reported by the stat/read paths, not guessed at
  } finally {
    await handle?.close().catch(() => {})
  }
}

const ENHANCED_SUFFIX = " (Enhanced)"
const norm = (v) => String(v ?? "").trim().toLowerCase()

// An enhanced copy sits next to its source as <name>_reconstructed.flac. In the
// shared output folder same-named files from different albums collide, so a
// library track only counts as enhanced there when the existing row's tags
// (title, artist, album) really derive from it. Plain file drops have no tags
// to compare, so they are only checked against their own folder.
function alreadyEnhanced(db, inputPath, outputDir, row) {
  const ext = path.extname(inputPath)
  const stem = path.basename(inputPath, ext)
  const stmt = db.prepare(GET_TRACK_BY_PATH)
  if (stmt.get(path.join(path.dirname(inputPath), `${stem}_reconstructed.flac`))) return true
  if (!outputDir || !row) return false
  const wantTitle = norm(row.title || stem)
  for (let n = 1; n <= 10; n++) {
    const name = n === 1 ? `${stem}_reconstructed.flac` : `${stem}_reconstructed (${n}).flac`
    const hit = stmt.get(path.join(outputDir, name))
    if (!hit) {
      if (n > 1) break
      continue
    }
    const title = String(hit.title ?? "")
    const baseTitle = title.endsWith(ENHANCED_SUFFIX) ? title.slice(0, -ENHANCED_SUFFIX.length) : title
    if (
      norm(baseTitle) === wantTitle &&
      norm(hit.artist) === norm(row.artist) &&
      norm(hit.album) === norm(row.album)
    )
      return true
  }
  return false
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
      st = await fsp.stat(p)
    } catch {
      rejected.push({ name: path.basename(p), reason: "missing" })
      continue
    }
    if (st.isDirectory()) {
      const found = []
      const state = { truncated: false }
      await expandDir(fsp, p, 1, found, MAX_FILES - expanded, state)
      expanded += found.length
      if (state.truncated) rejected.push({ name: path.basename(p) || p, reason: "truncated" })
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
    if (!(await looksLikeMp3(fsp, inputPath))) {
      rejected.push({ name, reason: "unreadable" })
      continue
    }
    let enhanced = false
    try {
      enhanced = alreadyEnhanced(db, inputPath, outputDir, row)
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
