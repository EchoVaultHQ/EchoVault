// ";" is the tag separator between several artists ("The Weeknd;Anitta"). Commas
// and "&" stay, as they are part of names ("Tyler, The Creator").
export function splitArtists(name) {
  const parts = String(name ?? "").split(";").map((p) => p.trim()).filter(Boolean)
  return parts.length ? parts : ["Unknown Artist"]
}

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
