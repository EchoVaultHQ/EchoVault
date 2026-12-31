import { app, ipcMain, Menu, powerSaveBlocker } from "electron"
import fs from "node:fs"
import path from "node:path"
import log from "electron-log/main"

const prefsFile = () => path.join(app.getPath("userData"), "preferences.json")

function readPrefs() {
  try {
    return JSON.parse(fs.readFileSync(prefsFile(), "utf8")) ?? {}
  } catch {
    return {}
  }
}

// The close button hides to the tray unless the user chose to quit.
export const closeQuits = () => readPrefs().closeQuits === true

export function buildPlaybackItems(send) {
  const item = (label, action) => ({ label, click: () => send(action) })
  return [
    item("Play/Pause", "toggle-play"),
    item("Next", "next"),
    item("Previous", "previous"),
    { type: "separator" },
    item("Shuffle", "toggle-shuffle"),
    item("Repeat", "toggle-repeat"),
    { type: "separator" },
    item("Volume Up", "volume-up"),
    item("Volume Down", "volume-down"),
  ]
}

// No accelerators on playback items: those keys are the user's to set (Settings > Shortcuts).
export function buildAppMenu(send, { isMac, isDev }) {
  const settings = { label: "Settings…", accelerator: "CmdOrCtrl+,", click: () => send("open-settings") }
  const separator = { type: "separator" }
  const role = (name) => ({ role: name })
  return [
    isMac
      ? {
          label: app.name,
          submenu: [
            role("about"), separator, settings, separator, role("services"), separator,
            role("hide"), role("hideOthers"), role("unhide"), separator, role("quit"),
          ],
        }
      : { label: "File", submenu: [settings, separator, role("quit")] },
    role("editMenu"),
    { label: "Playback", submenu: buildPlaybackItems(send) },
    {
      label: "View",
      submenu: [
        ...(isDev ? [role("reload"), role("toggleDevTools"), separator] : []),
        role("resetZoom"), role("zoomIn"), role("zoomOut"), separator, role("togglefullscreen"),
      ],
    },
    role("windowMenu"),
  ]
}

export function registerOsIntegration(mainWindow) {
  const send = (action) => {
    if (action === "open-settings") mainWindow.show()
    mainWindow.webContents.send("tray:control", action)
  }
  const isMac = process.platform === "darwin"

  Menu.setApplicationMenu(Menu.buildFromTemplate(buildAppMenu(send, { isMac, isDev: !app.isPackaged })))
  app.dock?.setMenu(Menu.buildFromTemplate(buildPlaybackItems(send)))

  ipcMain.handle("app:get-close-quits", () => closeQuits())
  ipcMain.handle("app:set-close-quits", (_event, on) => {
    try {
      fs.writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), closeQuits: on === true }))
    } catch (err) {
      log.warn("osIntegration :: could not save preferences ::", err.message)
    }
    return closeQuits()
  })

  // Keeps the computer (not the display) awake while something plays. The native
  // engine is a separate process, so Chromium's own wake lock does not cover it.
  let blockerId = null
  ipcMain.on("player:playing", (_event, playing) => {
    if (playing && blockerId === null) {
      blockerId = powerSaveBlocker.start("prevent-app-suspension")
    } else if (!playing && blockerId !== null) {
      powerSaveBlocker.stop(blockerId)
      blockerId = null
    }
  })
}
