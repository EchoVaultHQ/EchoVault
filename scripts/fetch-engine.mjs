// Puts the pinned audio engine in resources/engine/ so it ships with the app.
// Usage: node scripts/fetch-engine.mjs [platform] [arch]
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { ENGINE_MANIFEST } from "../src/backend/main/engineManifest.js"

const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex")

export async function fetchEngine({
  platform = process.platform,
  arch = process.arch,
  manifest = ENGINE_MANIFEST,
  outDir = fileURLToPath(new URL("../resources/engine", import.meta.url)),
  fetch = globalThis.fetch,
} = {}) {
  const entry = manifest.binaries[`${platform}-${arch}`]
  if (!entry) throw new Error(`engine ${manifest.version} has no binary for ${platform}-${arch}`)
  const dest = path.join(outDir, platform === "win32" ? "echovault-engine.exe" : "echovault-engine")
  if (fs.existsSync(dest) && sha256(fs.readFileSync(dest)) === entry.sha256) return dest

  const res = await fetch(`${manifest.baseUrl}/${entry.file}`)
  if (!res.ok) throw new Error(`engine download failed: HTTP ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  const actual = sha256(bytes)
  if (actual !== entry.sha256) {
    throw new Error(`engine checksum mismatch (expected ${entry.sha256}, got ${actual})`)
  }
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(dest, bytes, { mode: 0o755 })
  return dest
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [platform, arch] = process.argv.slice(2)
  // `npm run start`: a local engine build replaces the download, and macOS has no
  // binary to fetch (the app runs there, but cannot scan without a local engine).
  if (!platform && (process.env.ECHOVAULT_ENGINE_PATH || process.platform === "darwin")) process.exit(0)
  console.log(await fetchEngine({ platform, arch }))
}
