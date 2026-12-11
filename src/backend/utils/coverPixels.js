import path from "node:path"

// Reads a cover from the covers directory and returns size×size RGBA bytes for
// palette extraction, or null. Done in the main process because canvas readback
// of echovault:// images is blocked (no CORS headers on the protocol response).
export function readCoverPixels(coverPath, { fs, nativeImage, coversDir, size = 32 }) {
  try {
    if (typeof coverPath !== "string" || !coverPath) return null

    const resolved = path.resolve(coverPath)
    const root = path.resolve(coversDir)
    if (!resolved.startsWith(root + path.sep)) return null
    if (!fs.existsSync(resolved)) return null

    const image = nativeImage.createFromPath(resolved)
    if (image.isEmpty()) return null

    const small = image.resize({ width: size, height: size, quality: "good" })
    const bgra = small.toBitmap() // BGRA on little-endian platforms
    const rgba = new Uint8Array(bgra.length)
    for (let i = 0; i + 3 < bgra.length; i += 4) {
      rgba[i] = bgra[i + 2]
      rgba[i + 1] = bgra[i + 1]
      rgba[i + 2] = bgra[i]
      rgba[i + 3] = bgra[i + 3]
    }
    return rgba
  } catch {
    return null
  }
}
