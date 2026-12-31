// Songs on a music server are addressed as server://<servers.id>/<remote id>.
// Used by both processes, so keep it free of imports.

const RAW = new Set(["flac", "mp3", "ogg", "opus", "wav"])

// Whether the server has to convert a song before <audio> can decode it.
// An m4a with a bit depth is ALAC, which Chromium cannot play; AAC has none.
export function needsConversion({ container, bitDepth } = {}) {
  const type = String(container || "").toLowerCase()
  if (RAW.has(type)) return false
  if (type === "m4a" || type === "aac") return bitDepth > 0
  return true
}

const PATH = /^server:\/\/(\d+)\/(.+)$/s

export const isServerPath = (filePath) => typeof filePath === "string" && PATH.test(filePath)

/** Everything after the server id is the remote id, slashes and all. */
export function parseServerPath(filePath) {
  const match = typeof filePath === "string" ? PATH.exec(filePath) : null
  return match ? { serverId: Number(match[1]), remoteId: match[2] } : null
}

export function serverStreamUrl(filePath) {
  const { serverId, remoteId } = parseServerPath(filePath)
  return `echovault-audio://server/${serverId}/${encodeURIComponent(remoteId)}`
}

// YouTube Music songs are addressed as youtube://<video id>.
export const isYouTubePath = (filePath) => typeof filePath === "string" && filePath.startsWith("youtube://")

export const youtubeStreamUrl = (filePath) =>
  `echovault-audio://youtube/${encodeURIComponent(filePath.slice("youtube://".length))}`

// Apple, server and YouTube songs are not files: nothing that reads the disk applies.
export const isRemotePath = (filePath) =>
  typeof filePath === "string" &&
  (filePath.startsWith("apple://") || isServerPath(filePath) || isYouTubePath(filePath))

// A YouTube artist_id is a channel id, not a row in the library's artists table.
export const artistRoute = ({ artist_id, file_path }) =>
  isYouTubePath(file_path) ? { path: "/youtube", query: { artist: artist_id } } : `/artists/${artist_id}`

// The artist a listen is credited to: the first of a list. Tags join them with
// ";", YouTube with " • ". Commas and "&" stay, since band names contain them.
export function creditOf(artist, filePath) {
  const first = String(artist ?? "").split(";")[0]
  return (isYouTubePath(filePath) ? first.split(" • ")[0] : first).trim()
}

// A stored cover is a web URL (Apple, YouTube) or a file on disk.
export function coverSrc(cover) {
  if (!cover) return ""
  if (/^(https?|echovault):/.test(cover)) return cover
  return cover.startsWith("/") ? `echovault://${cover}` : `echovault:///${cover}`
}
