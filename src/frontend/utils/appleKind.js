// Which Apple Music page a card opens, or null when it has none.
export function kindOf(item) {
  const type = String(item?.type || "")
  const id = String(item?.id || "")
  if (type.includes("album") || id.startsWith("l.")) return "album"
  if (type.includes("playlist") || id.startsWith("p.")) return "playlist"
  if (type.includes("artist") || id.startsWith("r.")) return "artist"
  return null
}
