import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

/** Stands in for the engine: walks the real folders and reports like it does, with tags it "cannot read". */
export async function fakeEngine({ roots, extensions, known }, { onMessage, signal }) {
  const have = new Map(known.map((k) => [k.path, k]))
  const dirs = []
  const files = []
  const walk = (dir) => {
    if (fs.statSync(dir).isFile()) return files.push([dir, path.dirname(dir)])
    dirs.push(dir)
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (extensions.includes(path.extname(p).toLowerCase()) || have.has(p)) files.push([p, dir])
    }
  }
  roots.forEach(walk)
  await onMessage({ type: "total", total: files.length })
  for (const d of dirs) await onMessage({ type: "dir", path: d })
  for (const [p, dir] of files.sort()) {
    if (signal?.aborted) throw new Error("scan canceled")
    const { size, mtimeMs: exact } = fs.statSync(p)
    const mtimeMs = Math.floor(exact)
    const k = have.get(p)
    const unchanged = Boolean(k) && k.size === size && (k.mtimeMs == null || k.mtimeMs === mtimeMs)
    const hash = unchanged ? undefined : crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex")
    await onMessage({ type: "file", path: p, dir, size, mtimeMs, unchanged, hash, tags: null })
  }
}
