// Shared cover-art URL + duration formatting, extracted out of AllSongs.vue /
// Artists.vue's near-identical local copies so SearchResults.vue doesn't add a third.

export function attachCoverUrl(track) {
  if (!track?.cover) return { ...track, coverDataUrl: null }

  const url = track.cover.startsWith("/")
    ? `echovault://${track.cover}`
    : `echovault:///${track.cover}`

  return { ...track, coverDataUrl: url }
}
