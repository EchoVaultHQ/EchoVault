import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import log from "../../logger.js"
import { INSERT_FOLDER_IF_NOT_EXISTS, GET_FOLDER_ID_BY_PATH } from "../db/queries.js"

const TAG = "enhanceOutput"
const DIR_NAME = "EchoVault Enhanced"

export function defaultOutputCandidates(getPath) {
  const out = []
  const tryPath = (key, leaf) => {
    try {
      const base = getPath(key)
      if (base) out.push(path.join(base, leaf))
    } catch (err) {
      log.warn(`${TAG} :: getPath(${key}) failed: ${err.message}`)
    }
  }
  tryPath("music", DIR_NAME)
  tryPath("home", DIR_NAME)
  tryPath("userData", "enhanced")
  return out
}

async function defaultDeps() {
  const { scanFolder } = await import("./scanner.js")
  const { watchFolders } = await import("./watcher.js")
  return { app, fs, scanFolder, watchFolders }
}

/**
 * Where the output folder will most likely be, with no side effects (no mkdir,
 * no DB registration, no scan). Used for pre-checks such as "already enhanced".
 */
export function peekOutputFolder(requested, getPath = (k) => app.getPath(k)) {
  if (requested) return requested
  return defaultOutputCandidates(getPath)[0] ?? null
}

export async function resolveOutputFolder(db, requested, deps) {
  const d = deps ?? (await defaultDeps())
  const candidates = []
  if (requested) candidates.push(requested)
  candidates.push(...defaultOutputCandidates((k) => d.app.getPath(k)))

  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i]
    try {
      d.fs.mkdirSync(p, { recursive: true })
      d.fs.accessSync(p, d.fs.constants.W_OK)
    } catch (err) {
      log.warn(`${TAG} :: ${p} unusable: ${err.message}`)
      continue
    }

    const existing = db.prepare(GET_FOLDER_ID_BY_PATH).get(p)
    let created = false
    if (!existing) {
      const res = db.prepare(INSERT_FOLDER_IF_NOT_EXISTS).run(p)
      created = res.changes === 1
    }
    const row = db.prepare(GET_FOLDER_ID_BY_PATH).get(p)
    const folderId = row.id
    if (created) {
      await d.scanFolder(db, p)
      d.watchFolders(db)
    }
    return { path: p, folderId, created, fellBack: Boolean(requested) && i > 0 }
  }
  throw new Error("No writable output folder")
}
