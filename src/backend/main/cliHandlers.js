import { ipcMain } from "electron"
import { cliStatus, installCli, MANUAL_INSTALL } from "./cliInstall.js"

let installing = null

export function registerCliHandlers(mainWindow) {
  ipcMain.handle("cli:status", async () => ({ ...(await cliStatus()), manual: MANUAL_INSTALL }))

  // One install at a time; a second click joins the first.
  ipcMain.handle("cli:install", async () => {
    if (!installing) {
      installing = installCli((line) => {
        if (!mainWindow || mainWindow.isDestroyed?.()) return
        mainWindow.webContents.send("cli:install-log", line)
      }).finally(() => {
        installing = null
      })
    }
    return installing
  })
}
