// Pure helpers for matching a local album to the Apple catalogue and picking
// the rendition of its motion artwork to play.

const EDITION = /\s*[([][^)\]]*(deluxe|edition|remaster|expanded|anniversary|bonus)[^)\]]*[)\]]/g
const FEATURING = /[([]?\s*\b(feat\.?|ft\.|featuring)\s.*$/

// "- Single" and "- EP" stay: a title-track single has its own art.
export function normalizeName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Latin accents only: Japanese voicing marks stay
    .normalize("NFC")
    .toLowerCase()
    .replace(EDITION, "")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim()
}

const normalizeArtist = (value) => normalizeName(String(value || "").toLowerCase().replace(FEATURING, ""))

export function isSameAlbum(wanted, found) {
  const album = normalizeName(wanted?.album)
  const artist = normalizeArtist(wanted?.artist)
  return Boolean(album && artist) && album === normalizeName(found?.name) && artist === normalizeArtist(found?.artistName)
}

// Chromium plays one rendition of Apple's HLS natively but fails to parse the
// master list, so choose here: H.264, largest width up to maxWidth, lightest first.
export function pickVariant(master, masterUrl, maxWidth = 1080) {
  const lines = String(master || "").split("\n")
  const variants = []
  for (let i = 0; i < lines.length; i++) {
    const info = lines[i]
    if (!info.startsWith("#EXT-X-STREAM-INF") || !info.includes("avc1")) continue
    const width = Number(info.match(/RESOLUTION=(\d+)x\d+/)?.[1])
    const bandwidth = Number(info.match(/[:,]BANDWIDTH=(\d+)/)?.[1])
    const url = lines[i + 1]?.trim()
    if (url && width <= maxWidth) variants.push({ width, bandwidth, url })
  }
  variants.sort((a, b) => b.width - a.width || a.bandwidth - b.bandwidth)
  return variants.length ? new URL(variants[0].url, masterUrl).toString() : null
}
