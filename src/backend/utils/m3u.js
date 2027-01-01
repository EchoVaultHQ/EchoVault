import path from "path"
import { fileURLToPath } from "url"

const oneLine = (s) => String(s ?? "").replace(/[\r\n]+/g, " ")
const label = ({ artist, title }) => oneLine(artist ? `${artist} - ${title ?? ""}` : title)

/** entries: {path, title, artist, duration}; path null = no file to point at. */
export function buildM3u({ name, entries, baseDir }) {
  const lines = ["#EXTM3U", `#PLAYLIST:${oneLine(name)}`]
  for (const entry of entries) {
    if (!entry.path) {
      lines.push(`# Not a local file: ${label(entry)}`)
      continue
    }
    const relative = path.relative(baseDir, entry.path)
    const inside = relative && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
    let file = inside ? relative.split(path.sep).join("/") : entry.path
    if (file.startsWith("#")) file = `./${file}`
    lines.push(`#EXTINF:${entry.duration > 0 ? Math.round(entry.duration) : -1},${label(entry)}`, file)
  }
  return lines.join("\n") + "\n"
}

function decode(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder("windows-1252").decode(buffer)
  }
}

function resolveEntry(line, baseDir) {
  if (/^file:/i.test(line)) {
    try {
      return fileURLToPath(line)
    } catch {
      return line
    }
  }
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(line)) return line
  const file = line.includes("/") ? line : line.replace(/\\/g, "/")
  // a Windows drive path read elsewhere has no meaning as a relative one
  return /^[a-z]:\//i.test(file) ? path.normalize(file) : path.resolve(baseDir, file)
}

export function parseM3u(buffer, baseDir) {
  let name = null
  let info = null
  const entries = []
  // TextDecoder drops the BOM
  for (const raw of decode(buffer).split(/\r\n|\r|\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith("#PLAYLIST:")) name = line.slice(10).trim() || null
    else if (line.startsWith("#EXTINF:")) {
      const match = /^#EXTINF:\s*(-?[\d.]+)[^,]*,(.*)$/.exec(line)
      if (!match) continue
      const dash = match[2].indexOf(" - ")
      info = {
        duration: Number(match[1]) > 0 ? Number(match[1]) : null,
        artist: dash < 0 ? null : match[2].slice(0, dash).trim(),
        title: (dash < 0 ? match[2] : match[2].slice(dash + 3)).trim() || null,
      }
    } else if (!line.startsWith("#")) {
      entries.push({ path: resolveEntry(line, baseDir), artist: null, title: null, duration: null, ...info })
      info = null
    }
  }
  return { name, entries }
}
