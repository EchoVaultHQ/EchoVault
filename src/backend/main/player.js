import { app, ipcMain, BrowserWindow } from "electron"
import fs from "fs"
import path from "path"
import { readWindowState } from "../utils/windowState.js"

export async function playTrack(trackPath) {
  try {
    // Async: a large FLAC read synchronously would stall the whole app.
    const data = await fs.promises.readFile(trackPath)
    // return buffer
    return data.buffer.slice(
      data.byteOffset,
      data.byteOffset + data.byteLength
    )
  } catch (err) {
    console.error("Failed to read audio file:", err)
    throw err
  }
}

export function getFileSize(trackPath) {
  try {
    return fs.statSync(trackPath).size
  } catch (err) {
    console.error("Failed to get file size:", err)
    throw err
  }
}

const MINI_WIDTH = 350
const MINI_HEIGHT = 160
const MINI_EXPANDED_HEIGHT = 500

// The mini window is not resizable, so pin min and max to the size we want.
// Lower the minimum first or a shrink is clamped by the old one.
function setMiniHeight(win, height) {
  win.setMinimumSize(MINI_WIDTH, MINI_HEIGHT)
  win.setMaximumSize(MINI_WIDTH, height)
  win.setSize(MINI_WIDTH, height)
  win.setMinimumSize(MINI_WIDTH, height)
}

export function registerPlayerHandlers(mainWindow, db) {
  ipcMain.handle("player:play", (event, trackPath) => playTrack(trackPath))
  ipcMain.handle("player:getFileSize", (event, trackPath) => getFileSize(trackPath))

  let isProgrammaticResize = false
  let isInMiniMode = false

  ipcMain.handle("enable-mini-player", () => {
    const win = BrowserWindow.getFocusedWindow()
    if (win && !isProgrammaticResize && !isInMiniMode) {
      isProgrammaticResize = true
      isInMiniMode = true

      // Disable resizing first
      win.setResizable(false)

      // macOS would draw its traffic lights over the artwork
      win.setWindowButtonVisibility?.(false)
      setMiniHeight(win, MINI_HEIGHT)
      win.center()

      setTimeout(() => {
        isProgrammaticResize = false
      }, 600)
    }
  })

  ipcMain.handle("restore-window-size", () => {
    const win = BrowserWindow.getFocusedWindow()
    if (win && !isProgrammaticResize && isInMiniMode) {
      isProgrammaticResize = true
      isInMiniMode = false

      // Re-enable resizing first
      win.setResizable(true)
      win.setWindowButtonVisibility?.(true)

      // Remove size constraints
      const saved = readWindowState(path.join(app.getPath("userData"), "window-state.json"), [])
      const normalWidth = saved?.width || 1280
      const normalHeight = saved?.height || 700
      const minWidth = 350
      const minHeight = 634

      win.setMinimumSize(minWidth, minHeight)
      win.setMaximumSize(0, 0) // remove maximum size limit

      // Restore normal window size
      win.setSize(normalWidth, normalHeight)
      win.center()

      setTimeout(() => {
        isProgrammaticResize = false
      }, 600)
    }
  })

  // Lyrics and queue open below the card, so the window grows for them.
  ipcMain.handle("set-mini-expanded", (_event, expanded) => {
    const win = BrowserWindow.getFocusedWindow()
    if (win && isInMiniMode) setMiniHeight(win, expanded ? MINI_EXPANDED_HEIGHT : MINI_HEIGHT)
  })

  // manual window resize
  ipcMain.handle("check-mini-mode", () => {
    return isInMiniMode
  })
}
