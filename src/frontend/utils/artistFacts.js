import { albumKey, albumOrder } from "./album.js"
// Pure helpers for the Artists page: per-artist facts, sorting, letter groups,
// albums derived from a track list, and the windowing maths for the tile grid.

/** Judge a library's quality mix from the lossy share, by file extension. */
export function formatTier(artist) {
  const total = artist?.track_count || 0
  if (!total) return ""
  const lossy = artist.lossy_count || 0
  if (lossy === 0) return "lossless"
  return lossy >= total ? "lossy" : "mixed"
}

export function artistFacts(artist) {
  return {
    tracks: artist?.track_count || 0,
    albums: artist?.album_count || 0,
    duration: artist?.total_duration || 0,
    tier: formatTier(artist),
  }
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })

export const SORT_KEYS = ["name", "tracks", "recent"]

export function sortArtists(list, key) {
  const byName = (a, b) => collator.compare(a.name || "", b.name || "")
  const copy = [...list]
  if (key === "tracks") return copy.sort((a, b) => (b.track_count || 0) - (a.track_count || 0) || byName(a, b))
  if (key === "recent") return copy.sort((a, b) => (b.last_track_id || 0) - (a.last_track_id || 0) || byName(a, b))
  return copy.sort(byName)
}

/** "A".."Z", or "#" for anything that doesn't start with a latin letter. */
export function letterOf(name) {
  const first = (name || "").trim().normalize("NFD").charAt(0).toUpperCase()
  return /^[A-Z]$/.test(first) ? first : "#"
}

/** First index of each letter in a name-sorted list: { A: 0, B: 12, ... }. */
export function letterIndex(sorted) {
  const out = {}
  sorted.forEach((a, i) => {
    const l = letterOf(a.name)
    if (!(l in out)) out[l] = i
  })
  return out
}

/** Group a track list into albums, in order of first appearance. */
export function albumsFromTracks(tracks) {
  const map = new Map()
  for (const t of tracks) {
    const name = (t.album || "").trim()
    if (!name) continue
    const key = albumKey(t)
    const entry = map.get(key)
    if (entry) entry.tracks.push(t)
    else map.set(key, { key, name, coverDataUrl: t.coverDataUrl || null, tracks: [t] })
  }
  return [...map.values()].map((a) => ({ ...a, count: a.tracks.length, tracks: a.tracks.sort(albumOrder) }))
}

/**
 * Which grid rows to render. All sizes in px. `top` is the distance from the
 * scroller's top edge to the grid's top edge (negative once scrolled past it).
 */
export function gridWindow({ count, columns, rowHeight, gap, top, viewport, overscan = 2 }) {
  const cols = Math.max(1, columns)
  const rows = Math.ceil(count / cols)
  if (!rows || !(rowHeight > 0)) return { start: 0, end: 0, rows, padTop: 0, padBottom: 0 }
  const stride = rowHeight + gap
  const first = Math.floor(-top / stride) - overscan
  const last = Math.ceil((viewport - top) / stride) + overscan
  const startRow = Math.max(0, Math.min(first, rows - 1))
  const endRow = Math.min(rows, Math.max(last, startRow + 1))
  return {
    start: startRow * cols,
    end: Math.min(count, endRow * cols),
    rows,
    padTop: startRow * stride,
    padBottom: Math.max(0, (rows - endRow) * stride),
  }
}

/** How many equal columns of at least `minTile` px fit in `width`. */
export function columnsFor(width, minTile, gap) {
  return Math.max(1, Math.floor((width + gap) / (minTile + gap)))
}
