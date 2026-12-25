import { INSERT_ARTIST_IF_NOT_EXISTS, GET_ARTIST_BY_NAME, GET_ARTIST_BY_NORMALIZED_NAME, UPDATE_ARTIST_COVER } from "./queries.js"
import { normalizeArtistName } from "../utils/artistName.js"

/** Returns a function (name, cover) => artist id, creating the artist if needed. */
export function artistResolver(db) {
  const insert = db.prepare(INSERT_ARTIST_IF_NOT_EXISTS)
  const exact = db.prepare(GET_ARTIST_BY_NAME)
  const normalized = db.prepare(GET_ARTIST_BY_NORMALIZED_NAME)
  const setCover = db.prepare(UPDATE_ARTIST_COVER)

  return (name, cover) => {
    const artistName = name || "Unknown Artist"
    // An exact match first; otherwise reuse an artist that differs only by case,
    // dots or spacing so the grid doesn't list "A. R. Rahman" and "A.R. Rahman" twice.
    let artist = exact.get(artistName) || normalized.get(normalizeArtistName(artistName))
    if (!artist) {
      insert.run(artistName)
      artist = exact.get(artistName)
    }
    if (!artist.cover && cover) setCover.run(cover, artist.id)
    return artist.id
  }
}
