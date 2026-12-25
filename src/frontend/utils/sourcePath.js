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
