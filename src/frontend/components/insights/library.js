// What the Map and Stats pages work out from the library's tracks.
import { coverSrc, creditOf } from "../../utils/sourcePath.js"

const dirOf = (path) => path.slice(0, path.lastIndexOf("/") + 1)
// Music server songs have no folder, so their albums are told apart by artist.
export const albumKey = (t) => `${t.server_id || t.source ? creditOf(t.artist, t.file_path) : dirOf(t.file_path)}\0${t.album}`
export const countryOf = (countries, track) =>
  countries[creditOf(track?.artist, track?.file_path ?? "").toLowerCase()] ?? null

// Albums stay together and in their own order: a guest credit on one song must
// not move it away from the rest, so each album sorts by its first artist and year.
export function playOrder(tracks) {
  const first = new Map()
  for (const t of [...tracks].sort((a, b) => a.file_path.localeCompare(b.file_path, undefined, { numeric: true }))) {
    if (!first.has(albumKey(t))) first.set(albumKey(t), t)
  }
  return [...tracks].sort((a, b) => {
    const [x, y] = [first.get(albumKey(a)), first.get(albumKey(b))]
    return (
      String(x.artist).localeCompare(String(y.artist)) ||
      (x.year ?? 0) - (y.year ?? 0) ||
      String(a.album).localeCompare(String(b.album)) ||
      x.file_path.localeCompare(y.file_path, undefined, { numeric: true }) ||
      (a.disc ?? 0) - (b.disc ?? 0) ||
      (a.track ?? 0) - (b.track ?? 0) ||
      a.file_path.localeCompare(b.file_path, undefined, { numeric: true })
    )
  })
}

function groupBy(tracks, keysOf) {
  const groups = new Map()
  for (const track of tracks) {
    for (const key of keysOf(track)) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(track)
    }
  }
  return groups
}

export const byCountry = (tracks, countries) =>
  groupBy(tracks, (t) => [countryOf(countries, t)].filter(Boolean))

export const byGenre = (tracks) =>
  [...groupBy(tracks, (t) => t.genres)]
    .map(([name, list]) => ({ name, tracks: list, count: list.length }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

export const albumsOf = (tracks) =>
  [...groupBy(tracks, (t) => (t.album ? [albumKey(t)] : []))].map(([key, list]) => ({
    key,
    title: list[0].album,
    artist: creditOf(list[0].artist, list[0].file_path),
    year: list.find((t) => t.year)?.year ?? null,
    // the album's own art, failing that the artist's
    cover: list.find((t) => t.cover)?.cover ?? list.find((t) => t.artist_cover)?.artist_cover ?? null,
    tracks: list,
  }))

export function summarise(tracks) {
  return {
    tracks: tracks.length,
    albums: albumsOf(tracks).length,
    artists: new Set(tracks.map((t) => creditOf(t.artist, t.file_path).toLowerCase())).size,
    genres: new Set(tracks.flatMap((t) => t.genres)).size,
    longest: tracks.reduce((longest, t) => (t.duration > (longest?.duration ?? 0) ? t : longest), null),
  }
}

export const artistsOf = (tracks) => [...new Set(tracks.map((t) => creditOf(t.artist, t.file_path)))]

const YEAR_STEPS = [1, 2, 5, 10, 20, 50]

// One column per span of years, using the narrowest span whose columns still
// fit a readable cover. `albums` must be sorted by year.
export function yearColumns(albums, width, minColumn = 44) {
  if (!albums.length) return []
  const first = albums[0].year
  const last = albums.at(-1).year
  const countFor = (step) => Math.floor(last / step) - Math.floor(first / step) + 1
  const step = YEAR_STEPS.find((s) => countFor(s) * minColumn <= width) ?? YEAR_STEPS.at(-1)
  const base = Math.floor(first / step) * step
  const columns = Array.from({ length: countFor(step) }, (_, i) => ({
    from: base + i * step,
    to: base + i * step + step - 1,
    albums: [],
  }))
  for (const album of albums) columns[Math.floor((album.year - base) / step)].albums.push(album)
  return columns
}

export const totalSeconds = (tracks) => tracks.reduce((sum, t) => sum + (t.duration || 0), 0)

export const topPlayed = (tracks, limit = 5) =>
  tracks
    .filter((t) => t.noOfPlays > 0)
    .sort((a, b) => b.noOfPlays - a.noOfPlays || String(a.title).localeCompare(String(b.title)))
    .slice(0, limit)

const formatOf = (t) => {
  if (t.source) return "streamed"
  if (t.server_id) return "server"
  return /\.([a-z0-9]+)$/i.exec(t.file_path)?.[1].toUpperCase() ?? "other"
}

export const formatsOf = (tracks) =>
  [...groupBy(tracks, (t) => [formatOf(t)])]
    .map(([name, list]) => ({ name, count: list.length }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))

// the player reads a track's art from coverDataUrl
export const playable = (tracks) => tracks.map((s) => ({ ...s, coverDataUrl: coverSrc(s.cover) }))
