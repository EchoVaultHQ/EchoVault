import chokidar from "chokidar"
import { BrowserWindow } from "electron"
import { syncFiles } from "./scanner.js"
import { markDuplicates } from "../servers/duplicates.js"
import { promoteLocationOrDeleteTrack } from "./trackDedupe.js"
import { GET_FOLDER_PATHS } from "../db/queries.js"
import log from "../../logger.js"
import { isAudioFile } from "../utils/audioFormats.js"
import { rootFolders } from "../utils/folders.js"

let watcher = null

/** New files are collected this long, so copying an album is one engine scan. */
const BURST_MS = 300
const pending = new Set()
let flushing = null

let notifying = null

/** Open screens refetch. A burst of changes (a deleted album) is one message. */
function libraryChanged() {
  notifying ??= setTimeout(() => {
    notifying = null
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("library:changed")
  }, BURST_MS)
}

/** Resolves once the scan that includes `filePath` has been recorded. */
function importSoon(db, filePath) {
  pending.add(filePath)
  flushing ??= new Promise((resolve) => setTimeout(resolve, BURST_MS))
    .then(() => {
      flushing = null
      const files = [...pending]
      pending.clear()
      if (files.length) return syncFiles(db, files).then(() => {
        markDuplicates(db)
        libraryChanged()
      })
    })
    .catch((err) => log.warn("watchFolders :: import failed ::", err.message))
  return flushing
}

export function watchFolders(db) {
  log.info("watchFolders :: Start")
  if (watcher) watcher.close()

  const folders = db
    .prepare(GET_FOLDER_PATHS)
    .all()
    .map((f) => f.path)

  log.info("watchFolders watching these folders:", folders)

  // watch folders
  watcher = chokidar.watch(rootFolders(folders), { ignoreInitial: true })

  watcher
    .on("add", (filePath) => {
      if (isAudioFile(filePath)) return importSoon(db, filePath)
    })
    .on("unlink", (filePath) => {
      pending.delete(filePath)
      promoteLocationOrDeleteTrack(db, filePath)
      libraryChanged()
    })
  log.info("watchFolders :: End")
}
