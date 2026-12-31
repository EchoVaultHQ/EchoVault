import path from "node:path"

// The cover image, only if it lives in the covers directory; otherwise null.
function openCover(coverPath, { fs, nativeImage, coversDir }) {
  if (typeof coverPath !== "string" || !coverPath) return null

  const resolved = path.resolve(coverPath)
  const root = path.resolve(coversDir)
  if (!resolved.startsWith(root + path.sep)) return null
  if (!fs.existsSync(resolved)) return null

  const image = nativeImage.createFromPath(resolved)
  return image.isEmpty() ? null : image
}

// A small JPEG data: URL for the OS now-playing panel, which cannot read echovault://.
export function readCoverDataUrl(coverPath, deps) {
  try {
    const image = openCover(coverPath, deps)
    if (!image) return null
    const sized = image.getSize().width > 512 ? image.resize({ width: 512, quality: "good" }) : image
    return `data:image/jpeg;base64,${sized.toJPEG(85).toString("base64")}`
  } catch {
    return null
  }
}

// Reads a cover from the covers directory and returns size×size RGBA bytes for
// palette extraction, or null. Done in the main process because canvas readback
// of echovault:// images is blocked (no CORS headers on the protocol response).
export function readCoverPixels(coverPath, { fs, nativeImage, coversDir, size = 32 }) {
  try {
    const image = openCover(coverPath, { fs, nativeImage, coversDir })
    if (!image) return null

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
