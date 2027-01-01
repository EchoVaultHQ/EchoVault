// A song credited to several artists ("A;B") shows as "A, B" and links to each.
import { splitArtists, normalizeArtistName } from "../../backend/utils/artistName.js"
import { artistRoute } from "./sourcePath.js"

export const artistNames = (artist) => (String(artist ?? "").includes(";") ? splitArtists(artist) : artist ? [artist] : [])

export const showArtists = (artist) => artistNames(artist).join(", ")

/** The track row holds only the first artist's id, so the others are looked up by name. */
export async function openArtist(router, track, name) {
  if (name === artistNames(track.artist)[0]) return router.push(artistRoute(track))
  const wanted = normalizeArtistName(name)
  const artist = (await window.api.getArtists()).find((a) => normalizeArtistName(a.name) === wanted)
  if (artist) await router.push(`/artists/${artist.id}`)
}

/** "Go to artist" entries: one per credited artist, named when there are several. */
export function artistEntries(t, router, track) {
  const names = artistNames(track.artist)
  if (names.length < 2) {
    return [{ key: "go-artist", label: t("trackList.goToArtist"), run: () => router.push(artistRoute(track)) }]
  }
  return names.map((name, i) => ({
    key: `go-artist-${i}`,
    label: t("trackList.goToNamedArtist", { name }),
    run: () => openArtist(router, track, name),
  }))
}
