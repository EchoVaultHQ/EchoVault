import { app, ipcMain, shell } from "electron"
import { checkForUpdates } from "./updateCheck.js"
import { canInstall, cleanUpOldBundle, downloadUpdate, installUpdate } from "./updateInstall.js"
import log from "../../logger.js"

const CHECK_DELAY_MS = 5000
// Only ever open our GitHub and project site links — renderer-supplied URLs are otherwise untrusted.
const ALLOWED_HOSTS = new Set(["github.com", "echovaulthq.github.io"])

export function registerUpdateHandlers(mainWindow) {
  const check = async () => ({ ...(await checkForUpdates()), installable: canInstall() })
  cleanUpOldBundle().catch((err) => log.warn(`update :: cleanup failed: ${err.message}`))

  ipcMain.handle("update:check", check)
  ipcMain.handle("update:download", async () => {
    try {
      await downloadUpdate()
      return { success: true }
    } catch (err) {
      log.error(`update :: download failed: ${err.message}`)
      return { success: false }
    }
  })
  ipcMain.handle("update:install", () => {
    try {
      installUpdate()
    } catch (err) {
      log.error(`update :: install failed: ${err.message}`)
    }
  })
  ipcMain.handle("app:get-version", () => app.getVersion())
  // openPath resolves "" on success, or why it could not
  ipcMain.handle("app:open-log", async () => {
    const error = await shell.openPath(log.transports.file.getFile().path)
    if (error) log.warn(`update :: could not open the log: ${error}`)
    return { success: !error }
  })

  ipcMain.handle("update:open-external", (_event, url) => {
    try {
      const parsed = new URL(url)
      if (!ALLOWED_HOSTS.has(parsed.hostname)) {
        log.warn(`update :: refused to open non-GitHub URL: ${url}`)
        return { success: false, reason: "host-not-allowed" }
      }
      shell.openExternal(url)
      return { success: true }
    } catch {
      log.warn(`update :: invalid URL: ${url}`)
      return { success: false, reason: "invalid-url" }
    }
  })

  setTimeout(async () => {
    const result = await check()
    if (result.available && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("update:available", result)
    }
  }, CHECK_DELAY_MS)
}
