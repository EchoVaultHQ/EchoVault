// Audio files handed over by the OS: "Open with EchoVault", double-click, dock drop.
import { app, ipcMain } from "electron"
import { execFileSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import log from "electron-log/main"
import { GET_OPENED_TRACK } from "../db/queries.js"
import { syncFiles } from "./scanner.js"
import { markDuplicates } from "../servers/duplicates.js"
import { AUDIO_EXTENSIONS, isAudioFile } from "../utils/audioFormats.js"
import { audioFieldsFromFormat } from "../utils/audioFields.js"
import { parseAudioFile } from "../utils/audioMeta.js"

let pending = []
let window = null
let timer = null

/** The audio files among a command line's arguments. */
export function audioArgs(argv, cwd = process.cwd()) {
  return argv.slice(1).flatMap((arg) => {
    try {
      const file = arg.startsWith("file://") ? fileURLToPath(arg) : path.resolve(cwd, arg)
      return isAudioFile(file) && fs.statSync(file).isFile() ? [file] : []
    } catch {
      return [] // switches, the app path and files that are gone
    }
  })
}

// The OS sends one event (or one process) per selected file, so wait for the
// burst to end before telling the renderer: it becomes one queue.
export function openPaths(paths) {
  if (!paths.length) return
  pending.push(...paths)
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (!window || window.isDestroyed()) return
    window.show()
    window.webContents.send("files:opened")
  }, 300)
}

// A file outside the library plays as it is, without being imported.
async function looseTrack(file) {
  const track = { file_path: file, title: path.basename(file, path.extname(file)), artist: "Unknown Artist", album: "" }
  try {
    const { common, format } = await parseAudioFile(file, { duration: true })
    const picture = common.picture?.[0]
    if (picture) {
      const dir = path.join(app.getPath("userData"), "covers")
      track.cover = path.join(dir, `opened-${crypto.createHash("md5").update(file).digest("hex")}.jpg`)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(track.cover, picture.data)
    }
    Object.assign(track, audioFieldsFromFormat(format), {
      title: common.title || track.title,
      artist: common.artist || track.artist,
      album: common.album || "",
      duration: format.duration || 0,
    })
  } catch (err) {
    log.warn("openFiles :: tags unreadable:", file, "::", err.message)
  }
  return track
}

/** The files opened since the last call, as library tracks. New ones are imported first. */
export async function takeOpenedTracks(db) {
  const files = pending.splice(0)
  const find = db.prepare(GET_OPENED_TRACK)
  const fresh = files.filter((file) => !find.get(file, file))
  if (fresh.length) {
    try {
      await syncFiles(db, fresh, { loose: true })
      markDuplicates(db)
      if (window && !window.isDestroyed()) window.webContents.send("library:changed")
    } catch (err) {
      log.warn("openFiles :: import failed ::", err.message)
    }
  }
  // Whatever could not be imported still plays.
  return Promise.all(files.map((file) => find.get(file, file) ?? looseTrack(file)))
}

export function registerOpenFileHandlers(mainWindow, db) {
  window = mainWindow
  ipcMain.handle("files:take-opened", () => takeOpenedTracks(db))
}

const PROG_ID = "EchoVault.Audio"

// Squirrel has no file association support, so the installer events write the
// keys. OpenWithProgids only lists EchoVault under "Open with"; it does not take
// over the user's default player.
export function updateWindowsAssociations(argv = process.argv) {
  if (process.platform !== "win32") return
  const event = argv[1]
  const installing = event === "--squirrel-install" || event === "--squirrel-updated"
  if (!installing && event !== "--squirrel-uninstall") return

  const classes = "HKCU\\Software\\Classes"
  // The stub above the versioned app-x.y.z folder survives updates.
  const exe = path.resolve(process.execPath, "..", "..", path.basename(process.execPath))
  const reg = (...args) => {
    try {
      execFileSync("reg.exe", [...args, "/f"], { windowsHide: true })
    } catch (err) {
      log.warn("openFiles :: registry update failed ::", err.message)
    }
  }

  if (installing) {
    reg("add", `${classes}\\${PROG_ID}`, "/ve", "/d", "Audio file")
    reg("add", `${classes}\\${PROG_ID}\\DefaultIcon`, "/ve", "/d", `${exe},0`)
    reg("add", `${classes}\\${PROG_ID}\\shell\\open`, "/v", "FriendlyAppName", "/d", "EchoVault")
    reg("add", `${classes}\\${PROG_ID}\\shell\\open\\command`, "/ve", "/d", `"${exe}" "%1"`)
    for (const ext of AUDIO_EXTENSIONS) reg("add", `${classes}\\${ext}\\OpenWithProgids`, "/v", PROG_ID, "/d", "")
  } else {
    reg("delete", `${classes}\\${PROG_ID}`)
    for (const ext of AUDIO_EXTENSIONS) reg("delete", `${classes}\\${ext}\\OpenWithProgids`, "/v", PROG_ID)
  }
}
