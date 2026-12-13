import path from "node:path"

const FILE_VERSION = 1

/**
 * Only the inputs of unfinished jobs are persisted (never progress), so a quit
 * or crash during a long batch doesn't lose the queue. Restored jobs come back
 * as plain "queued" entries; nothing starts until the user presses Start.
 */
export function saveQueueInputs(fs, file, jobs) {
  const pending = jobs
    .filter((j) => j.state === "queued" || j.state === "running")
    .map((j) => ({
      inputPath: j.inputPath,
      title: j.title,
      artist: j.artist,
      sizeBytes: j.sizeBytes ?? null,
      trackId: j.trackId ?? null,
    }))
  if (!pending.length) {
    fs.rmSync(file, { force: true })
    return 0
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ version: FILE_VERSION, jobs: pending }))
  fs.renameSync(tmp, file)
  return pending.length
}

/** Returns candidates whose source file still exists; tolerates a missing or corrupt file. */
export function loadQueueInputs(fs, file) {
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return []
  }
  if (!raw || raw.version !== FILE_VERSION || !Array.isArray(raw.jobs)) return []
  const out = []
  for (const j of raw.jobs) {
    if (!j || typeof j.inputPath !== "string") continue
    if (!fs.existsSync(j.inputPath)) continue
    out.push({
      inputPath: j.inputPath,
      title: typeof j.title === "string" ? j.title : path.basename(j.inputPath),
      artist: typeof j.artist === "string" ? j.artist : "",
      sizeBytes: Number.isFinite(j.sizeBytes) ? j.sizeBytes : null,
      trackId: Number.isInteger(j.trackId) ? j.trackId : null,
    })
  }
  return out
}
