// Dialogs for taking playlists and likes out of the app and bringing them back.
import { dialog, ipcMain } from "electron"
import log from "../../logger.js"
import { createLibraryWriter } from "../servers/library.js"
import { serverService } from "../servers/ipc.js"
import { buildBackup, restoreBackup } from "./backup.js"
import { exportPlaylist, importPlaylist, readLimited, writeAtomic } from "./playlistFiles.js"

const MAX_BACKUP = 100 * 1024 * 1024
const M3U = [{ name: "M3U playlist", extensions: ["m3u8", "m3u"] }]
const JSON_FILE = [{ name: "EchoVault backup", extensions: ["json"] }]

export function registerTransferHandlers(mainWindow, db) {
  const writer = createLibraryWriter(db, (id) => serverService()?.accountFor(id) ?? null)

  const save = async (defaultPath, filters) => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath, filters })
    return canceled ? null : filePath
  }
  const open = async (filters) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, { properties: ["openFile"], filters })
    return canceled ? null : filePaths[0]
  }

  ipcMain.handle("transfer:export-playlist", async (event, playlistId) => {
    const name =
      playlistId === "liked" ? "Liked Songs" : db.prepare("SELECT name FROM playlists WHERE id = ?").get(playlistId)?.name
    const file = await save(`${String(name ?? "playlist").replace(/[\\/:*?"<>|]/g, "_")}.m3u8`, M3U)
    if (!file) return { canceled: true }
    const result = exportPlaylist(db, playlistId, file)
    log.info("transfer :: exported playlist ::", result.written, "written ::", result.skipped, "skipped")
    return result
  })

  ipcMain.handle("transfer:import-playlist", async () => {
    const file = await open(M3U)
    return file ? importPlaylist(db, file) : { canceled: true }
  })

  ipcMain.handle("transfer:export-backup", async () => {
    const file = await save(`echovault-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON_FILE)
    if (!file) return { canceled: true }
    const data = buildBackup(db)
    writeAtomic(file, JSON.stringify(data, null, 1))
    return { songs: data.songs.length, playlists: data.playlists.length }
  })

  ipcMain.handle("transfer:restore-backup", async () => {
    const file = await open(JSON_FILE)
    if (!file) return { canceled: true }
    const raw = readLimited(file, MAX_BACKUP).toString("utf8")
    let data
    try {
      data = JSON.parse(raw)
    } catch {
      throw new Error("backup-invalid")
    }
    return restoreBackup(db, data, (trackId) => writer.setLike(trackId, true))
  })
}
