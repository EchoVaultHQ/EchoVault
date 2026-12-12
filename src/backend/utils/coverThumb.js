import path from "node:path"
import crypto from "node:crypto"

export const ALLOWED_WIDTHS = [64, 96, 128, 192, 256, 384, 512]

// Smallest allowed width >= n; null when n isn't a usable size.
export function snapWidth(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null
  return ALLOWED_WIDTHS.find((w) => w >= n) ?? null
}

// Same URL convention the cover protocol has always used (skip "echovault:/"),
// plus an optional ?w=<px> thumbnail request.
export function parseCoverRequest(url) {
  const q = url.indexOf("?")
  const base = q === -1 ? url : url.slice(0, q)
  const query = q === -1 ? "" : url.slice(q + 1)

  let filePath = base.substring(11)
  const wslMatch = filePath.match(/^\/([A-Za-z])\/(.*)$/)
  if (wslMatch) filePath = `${wslMatch[1].toUpperCase()}:/${wslMatch[2]}`
  filePath = decodeURIComponent(path.normalize(filePath))

  const raw = new URLSearchParams(query).get("w")
  const width = raw === null ? null : snapWidth(Number(raw))
  return { filePath, width }
}

// Paths we've already learned need no thumbnail (image smaller than the request).
const noThumbNeeded = new Set()

// Returns the cached thumbnail path (creating it) or the original path when a
// thumbnail isn't needed/possible. Never throws.
export async function getThumbPath(filePath, width, { fs, nativeImage, cacheDir }) {
  try {
    const { mtimeMs } = fs.statSync(filePath)
    const key = crypto.createHash("sha1").update(`${filePath}|${mtimeMs}|${width}`).digest("hex")
    if (noThumbNeeded.has(key)) return filePath

    const thumb = path.join(cacheDir, `${key}-${width}.jpg`)
    if (fs.existsSync(thumb)) return thumb

    const image = nativeImage.createFromBuffer(fs.readFileSync(filePath))
    if (image.isEmpty()) return filePath
    if (image.getSize().width <= width) {
      noThumbNeeded.add(key)
      return filePath
    }

    const jpeg = image.resize({ width, quality: "good" }).toJPEG(82)
    fs.mkdirSync(cacheDir, { recursive: true })
    const tmp = `${thumb}.${process.pid}.tmp`
    fs.writeFileSync(tmp, jpeg)
    fs.renameSync(tmp, thumb)
    return thumb
  } catch {
    return filePath
  }
}
