import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import { ENGINE_MANIFEST } from "./engineManifest.js"

/** Key into the manifest's `binaries` map, or null when no engine ships for this machine. */
export function enginePlatformKey(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`
  return key in ENGINE_MANIFEST.binaries ? key : null
}

/**
 * The engine that ships with the app: `ECHOVAULT_ENGINE_PATH` (development),
 * then `<resources>/engine/` (packaged), then `<app>/resources/engine/`, where
 * scripts/fetch-engine.mjs puts it for `npm run start`. Null when none exists.
 */
export function bundledEnginePath({
  env = process.env,
  resourcesPath = process.resourcesPath,
  appPath = app?.getAppPath?.(),
  platform = process.platform,
  exists = fs.existsSync,
} = {}) {
  const override = env.ECHOVAULT_ENGINE_PATH
  if (override && exists(override)) return override
  const name = platform === "win32" ? "echovault-engine.exe" : "echovault-engine"
  const candidates = [
    resourcesPath && path.join(resourcesPath, "engine", name),
    appPath && path.join(appPath, "resources", "engine", name),
  ]
  return candidates.find((p) => p && exists(p)) ?? null
}

/**
 * What the settings page needs to know:
 *   supported  - an engine exists for this OS and CPU
 *   installed  - it is on disk (it ships with the app)
 */
export async function engineStatus(opts = {}) {
  const platformKey = "platformKey" in opts ? opts.platformKey : enginePlatformKey()
  const file = bundledEnginePath(opts)
  return {
    supported: Boolean(platformKey || file),
    installed: Boolean(file),
    version: ENGINE_MANIFEST.version,
    path: file,
  }
}
