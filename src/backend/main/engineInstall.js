import fs from "node:fs"
import path from "node:path"
import { app } from "electron"
import log from "../../logger.js"
import { ENGINE_MANIFEST } from "./engineManifest.js"
import { downloadTo, sha256File, withRetry, pctOf } from "./downloader.js"

/** Key into the manifest's `binaries` map, or null when no engine ships for this machine. */
export function enginePlatformKey(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`
  return key in ENGINE_MANIFEST.binaries ? key : null
}

/** Where the verified binary lives (or will live) for the pinned version. */
export function installedEnginePath({
  manifest = ENGINE_MANIFEST,
  userData = app.getPath("userData"),
  platformKey = enginePlatformKey(),
} = {}) {
  if (!platformKey) return null
  return path.join(userData, "engine", manifest.version, manifest.binaries[platformKey].file)
}

/**
 * Development shortcut: `ECHOVAULT_ENGINE_PATH` names a local engine build.
 * When it points at a file that exists, the app uses it as is: nothing is
 * downloaded and the pinned checksum is not applied (it is your own build).
 */
export function engineOverride({ env = process.env, exists = fs.existsSync } = {}) {
  const p = env.ECHOVAULT_ENGINE_PATH
  return p && exists(p) ? p : null
}

/**
 * What the settings page needs to know:
 *   supported  - an engine binary exists for this OS and CPU
 *   installed  - the pinned version is on disk and its sha256 matches
 *   path       - where it is (or would be)
 */
export async function engineStatus(opts = {}) {
  const override = engineOverride(opts)
  if (override) {
    return { supported: true, installed: true, version: "local build", path: override, bytes: 0, override: true }
  }
  const manifest = opts.manifest ?? ENGINE_MANIFEST
  const platformKey = "platformKey" in opts ? opts.platformKey : enginePlatformKey()
  if (!platformKey) return { supported: false, installed: false, version: manifest.version, path: null, bytes: 0 }
  const entry = manifest.binaries[platformKey]
  const file = installedEnginePath({ ...opts, manifest, platformKey })
  let installed = false
  if (fs.existsSync(file)) {
    installed = (await sha256File(file)).toLowerCase() === entry.sha256.toLowerCase()
  }
  return { supported: true, installed, version: manifest.version, path: file, bytes: entry.bytes }
}

/**
 * Download and verify the pinned engine. A file that is already installed and
 * matches is left alone. A download that fails the checksum is deleted, never
 * kept: the engine runs with the user's permissions, so an unverified binary
 * must not be left where it could be started.
 *
 * `download` and `sha256` are injectable for tests.
 */
export async function installEngine(
  onProgress = () => {},
  {
    manifest = ENGINE_MANIFEST,
    platformKey = enginePlatformKey(),
    userData,
    download = downloadTo,
    sha256 = sha256File,
    env = process.env,
    exists = fs.existsSync,
  } = {}
) {
  const override = engineOverride({ env, exists })
  if (override) {
    onProgress({ phase: "download", pct: 100 })
    return override
  }
  if (!platformKey) throw new Error("The native engine is not available for this platform")
  const entry = manifest.binaries[platformKey]
  const dest = installedEnginePath({ manifest, platformKey, userData })

  if (fs.existsSync(dest) && (await sha256(dest)).toLowerCase() === entry.sha256.toLowerCase()) {
    onProgress({ phase: "download", pct: 100 })
    return dest
  }

  const url = `${manifest.baseUrl}/${entry.file}`
  log.info(`engine :: downloading ${url}`)
  await withRetry(
    async () => {
      let got = 0
      await download(url, dest, (delta) => {
        got += delta
        onProgress({ phase: "download", pct: pctOf(got, entry.bytes) })
      })
    },
    { attempts: 3, baseMs: 1000, label: "engine" }
  )

  const actual = await sha256(dest)
  if (actual.toLowerCase() !== entry.sha256.toLowerCase()) {
    fs.rmSync(dest, { force: true })
    throw new Error(`checksum mismatch for the engine (expected ${entry.sha256}, got ${actual})`)
  }
  if (process.platform !== "win32") fs.chmodSync(dest, 0o755)

  // Older versions are no longer needed.
  try {
    const root = path.dirname(path.dirname(dest))
    for (const name of fs.readdirSync(root)) {
      if (name !== manifest.version) fs.rmSync(path.join(root, name), { recursive: true, force: true })
    }
  } catch (err) {
    log.warn(`engine :: could not remove old versions :: ${err.message}`)
  }

  onProgress({ phase: "download", pct: 100 })
  return dest
}
