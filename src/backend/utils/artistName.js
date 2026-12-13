// Conservative artist-name key: case, dots and runs of spaces do not make a
// different artist. Anything else (collaborations, "feat.", "&") is left alone,
// because splitting those would change what the library means.
export function normalizeArtistName(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\./g, " ")
    .replace(/\s+/g, " ")
    .trim()
}
