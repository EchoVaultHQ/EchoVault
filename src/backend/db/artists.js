import { INSERT_ARTIST_IF_NOT_EXISTS, GET_ARTIST_BY_NAME, GET_ARTIST_BY_NORMALIZED_NAME, UPDATE_ARTIST_COVER, DELETE_COMBINED_ARTISTS } from "./queries.js"
import { normalizeArtistName, splitArtists } from "../utils/artistName.js"

/**
 * Returns a function (name, cover) => artist id, creating the artist if needed.
 * With several artists in one name, each is created and the first one's id returned.
 */
export function artistResolver(db) {
  const insert = db.prepare(INSERT_ARTIST_IF_NOT_EXISTS)
  const exact = db.prepare(GET_ARTIST_BY_NAME)
  const normalized = db.prepare(GET_ARTIST_BY_NORMALIZED_NAME)
  const setCover = db.prepare(UPDATE_ARTIST_COVER)

  const one = (artistName, cover) => {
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
  return (name, cover) => splitArtists(name).map((part) => one(part, cover))[0]
}

/**
 * Lists every song with several artists under each of them. Rebuilt on read, so
 * no writer of `tracks` has to maintain it, and older libraries fill in too.
 */
export function linkArtists(db) {
  const resolve = artistResolver(db)
  const link = db.prepare("INSERT OR IGNORE INTO track_artists (track_id, artist_id) VALUES (?, ?)")
  const setPrimary = db.prepare("UPDATE tracks SET artist_id = ? WHERE id = ? AND artist_id IS NOT ?")
  db.transaction(() => {
    db.prepare("DELETE FROM track_artists").run()
    for (const t of db.prepare("SELECT id, artist, cover FROM tracks WHERE instr(artist, ';') > 0").all()) {
      const ids = splitArtists(t.artist).map((part) => resolve(part, t.cover))
      setPrimary.run(ids[0], t.id, ids[0])
      for (const id of ids) link.run(t.id, id)
    }
    db.prepare(DELETE_COMBINED_ARTISTS).run()
  })()
}
