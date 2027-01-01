// Which album a track belongs to, the order it plays in, and where its page is.
import { creditOf } from "./sourcePath.js"
import { describeFormat } from "./audioFormat.js"

const DISC_FOLDER = /(cd|dis[ck])[ _.-]*\d+[\\/]$/i
// The folder the album sits in: "Album/CD1/" and "Album/CD2/" are one album.
const dirOf = (path = "") => path.replace(/[^\\/]*$/, "").replace(DISC_FOLDER, "")

// Two albums may share a name, so they are told apart by album artist; without
// that tag by folder, and by track artist for songs that have no folder.
export const albumOwner = (t) =>
  t.album_artist?.toLowerCase() ||
  (t.server_id || t.source ? creditOf(t.artist, t.file_path).toLowerCase() : dirOf(t.origin_path || t.file_path))

export const albumKey = (t) => `${albumOwner(t)}\0${t.album}`

export const albumRoute = (t) => ({
  path: `/library/album/${encodeURIComponent(t.album)}`,
  query: { by: albumOwner(t) },
})

/** Disc, then track number (untagged songs last), then file name. */
export const albumOrder = (a, b) =>
  (a.disc_no || 1) - (b.disc_no || 1) ||
  (a.track_no || Infinity) - (b.track_no || Infinity) ||
  String(a.file_path).localeCompare(String(b.file_path), undefined, { numeric: true })

// One-line fidelity summary for an album: the codec when uniform ("FLAC"),
// with bit depth / sample rate when the track carries them; otherwise "Mixed formats".
export function albumFormat(tracks, mixedLabel) {
  const infos = tracks.map(describeFormat).filter((i) => i.tier !== "unknown")
  if (!infos.length) return ""
  const codecs = new Set(infos.map((i) => i.codec))
  if (codecs.size > 1) return mixedLabel
  const first = infos[0]
  const detail = infos.every((i) => i.detail === first.detail) && /bit/.test(first.detail) ? first.detail : ""
  return detail ? `${first.codec} · ${detail}` : first.codec
}
