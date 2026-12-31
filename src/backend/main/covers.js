import path from "node:path"
import fs from "node:fs"
import { app, ipcMain, nativeImage } from "electron"
import { readCoverDataUrl, readCoverPixels } from "../utils/coverPixels.js"

export function registerCoverHandlers() {
  const coversDir = path.join(app.getPath("userData"), "covers")
  ipcMain.handle("cover:pixels", (_event, coverPath) =>
    readCoverPixels(coverPath, { fs, nativeImage, coversDir })
  )
  ipcMain.handle("cover:data-url", (_event, coverPath) =>
    readCoverDataUrl(coverPath, { fs, nativeImage, coversDir })
  )
}
