import { app, ipcMain } from "electron"
import fs from "node:fs"
import path from "node:path"
import log from "../../logger.js"
import { createHelper } from "./helper.js"

const NAME = process.platform === "win32" ? "echovault-spotify.exe" : "echovault-spotify"

// ponytail: not bundled into installers yet; `npm run spotify:build` or ECHOVAULT_SPOTIFY_PATH
const findHelper = () =>
  [
    process.env.ECHOVAULT_SPOTIFY_PATH,
    path.join(app.getAppPath(), "spotify", "target", "release", NAME),
    path.join(process.resourcesPath ?? "", "spotify", NAME),
  ].find((file) => file && fs.existsSync(file))

export function registerSpotifyHandlers(mainWindow) {
  // librespot keeps the sign-in here
  const dataDir = path.join(app.getPath("userData"), "spotify")
  const helper = createHelper({
    command: findHelper,
    args: () => {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
      return [dataDir]
    },
    onEvent: (event) => {
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send("spotify:event", event)
    },
    log,
  })
  ipcMain.handle("spotify:available", () => Boolean(findHelper()))
  ipcMain.handle("spotify:call", (_e, cmd, arg) => helper.call(cmd, arg))
  ipcMain.handle("spotify:sign-out", () => {
    helper.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  })
  app.on("will-quit", () => helper.stop())
}
