import path from "node:path"

/** Is `child` the same as, or inside, `parent`? Case-insensitive on Windows/macOS. */
export function relation(a, b) {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, "")
  const ci = process.platform === "win32" || process.platform === "darwin"
  const x = ci ? norm(a).toLowerCase() : norm(a)
  const y = ci ? norm(b).toLowerCase() : norm(b)
  if (x === y) return "duplicate"
  if (x.startsWith(y + path.sep)) return "inside"
  if (y.startsWith(x + path.sep)) return "contains"
  return null
}

/** The folders that are not inside another one in the list. */
export function rootFolders(paths) {
  return paths.filter((p) => !paths.some((other) => relation(p, other) === "inside"))
}
