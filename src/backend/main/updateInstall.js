// In-app updates. Windows uses Electron's Squirrel updater. macOS can't (it needs
// an Apple Developer ID), so the new app is downloaded, verified and swapped in here.
import { app, autoUpdater } from "electron"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { downloadTo, sha256File } from "./downloader.js"
import { fetchJson, RELEASES_URL } from "./updateCheck.js"

const run = promisify(execFile)
// Squirrel reads RELEASES and the .nupkg straight from the latest release's assets.
const SQUIRREL_FEED = "https://github.com/ACS-lessgo/EchoVault/releases/latest/download"

/**
 * The .app that can be replaced, or null: run from the disk image, translocated by
 * Gatekeeper, or in a folder this user can't write.
 */
export function replaceableBundle(execPath = process.execPath) {
  const bundle = path.resolve(execPath, "../../..")
  if (!bundle.endsWith(".app") || bundle.startsWith("/Volumes/") || bundle.includes("/AppTranslocation/")) return null
  try {
    fs.accessSync(path.dirname(bundle), fs.constants.W_OK)
    return bundle
  } catch {
    return null
  }
}

export function canInstall() {
  if (!app.isPackaged) return false
  if (process.platform === "win32") return true
  return process.platform === "darwin" && replaceableBundle() !== null
}

/** Moves `next` into `current`'s place; the old one stays at `.old`. Restores it on failure. */
export function swapBundle(current, next) {
  const old = `${current}.old`
  fs.renameSync(current, old)
  try {
    fs.renameSync(next, current)
  } catch (err) {
    fs.renameSync(old, current)
    throw err
  }
}

// rm(1), because Electron's fs treats app.asar as a folder and can't delete it.
const remove = (target) => run("rm", ["-rf", target])

async function stageMac() {
  const bundle = replaceableBundle()
  if (!bundle) throw new Error("this copy of the app cannot be replaced")
  const release = await fetchJson(RELEASES_URL)
  const dmg = release.assets?.find((asset) => asset.name.endsWith(".dmg"))
  const sha256 = dmg?.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1]
  if (!sha256) throw new Error("the release has no .dmg with a sha256 digest")

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "echovault-update-"))
  const file = path.join(dir, "update.dmg")
  const mount = path.join(dir, "mount")
  const staged = `${bundle}.update`
  try {
    await downloadTo(dmg.browser_download_url, file, () => {})
    if ((await sha256File(file)) !== sha256.toLowerCase()) throw new Error("update checksum mismatch")
    await run("hdiutil", ["attach", file, "-nobrowse", "-readonly", "-mountpoint", mount])
    try {
      await remove(staged)
      await run("ditto", [path.join(mount, "EchoVault.app"), staged])
    } finally {
      await run("hdiutil", ["detach", mount, "-force"])
    }
    await run("codesign", ["--verify", "--deep", "--strict", staged])
  } catch (err) {
    await remove(staged)
    throw err
  } finally {
    await remove(dir)
  }
}

function stageWindows() {
  return new Promise((resolve, reject) => {
    const events = {
      "update-downloaded": () => done(),
      "update-not-available": () => done(new Error("no update in the release feed")),
      error: (err) => done(err),
    }
    function done(err) {
      for (const [name, fn] of Object.entries(events)) autoUpdater.removeListener(name, fn)
      if (err) reject(err)
      else resolve()
    }
    for (const [name, fn] of Object.entries(events)) autoUpdater.on(name, fn)
    autoUpdater.setFeedURL({ url: SQUIRREL_FEED })
    autoUpdater.checkForUpdates()
  })
}

let staging = null
let ready = false

/** Downloads and verifies the update. Repeat calls share one download. */
export function downloadUpdate() {
  staging ??= (process.platform === "win32" ? stageWindows() : stageMac()).then(
    () => {
      ready = true
    },
    (err) => {
      staging = null
      throw err
    }
  )
  return staging
}

/** Restarts into the downloaded update. */
export function installUpdate() {
  if (!ready) return
  if (process.platform === "win32") return autoUpdater.quitAndInstall()
  const bundle = replaceableBundle()
  swapBundle(bundle, `${bundle}.update`)
  app.relaunch()
  app.quit()
}

/** Deletes the app an earlier update replaced. */
export async function cleanUpOldBundle() {
  if (process.platform !== "darwin" || !app.isPackaged) return
  const bundle = replaceableBundle()
  if (bundle) await remove(`${bundle}.old`)
}
