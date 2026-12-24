import path from "node:path"

const normalize = (p) => {
  const resolved = path.resolve(p).replace(/[\\/]+$/, "")
  return process.platform === "win32" || process.platform === "darwin" ? resolved.toLowerCase() : resolved
}

/** Is `child` the same as, or inside, `parent`? Case-insensitive on Windows/macOS. */
export function relation(a, b) {
  const x = normalize(a)
  const y = normalize(b)
  if (x === y) return "duplicate"
  if (x.startsWith(y + path.sep)) return "inside"
  if (y.startsWith(x + path.sep)) return "contains"
  return null
}

/**
 * Map of every path to the top folder in the list that holds it. Sorted with a
 * trailing separator, a folder's descendants follow it directly, so each path is
 * compared once: there is a row per subfolder, far too many to compare in pairs.
 */
export function rootOf(paths) {
  const keyed = paths.map((p) => [normalize(p) + path.sep, p]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const roots = new Map()
  let rootKey = null
  let root = null
  for (const [key, p] of keyed) {
    if (rootKey === null || !key.startsWith(rootKey)) [rootKey, root] = [key, p]
    roots.set(p, key === rootKey ? p : root)
  }
  return roots
}

/** The folders that are not inside another one in the list. */
export function rootFolders(paths) {
  const roots = rootOf(paths)
  return paths.filter((p) => roots.get(p) === p)
}
