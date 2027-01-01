// The whole library as the Map and Stats pages see it: every track, with its
// genres and year, and each artist's country.
import { creditOf } from "../../frontend/utils/sourcePath.js"

const UNNAMED = new Set(["", "unknown", "unknown artist"])

export function createLibrary({ libraryDb, store, releaseOf, onChange = () => {}, log }) {
  const { db } = store
  const libraryTracks = () =>
    libraryDb
      .prepare(
        `SELECT t.*, a.cover AS artist_cover FROM tracks t LEFT JOIN artists a ON a.id = t.artist_id
         WHERE t.shadowed_by IS NULL`
      )
      .all()

  const setArtists = (tracks) => {
    const insert = db.prepare("INSERT OR IGNORE INTO library_artists (name) VALUES (?)")
    db.exec("DELETE FROM library_artists")
    for (const track of tracks) {
      const name = creditOf(track.artist, track.file_path)
      if (!UNNAMED.has(name.toLowerCase())) insert.run(name)
    }
  }

  // goes up whenever the streamed songs change, so open pages know to refetch
  let revision = 0
  const save = (track) => {
    store.saveStreamed(track)
    revision++
    onChange()
  }

  return {
    async played(track) {
      if (!["apple", "youtube"].includes(track?.source) || !track.file_path) return
      const known = store.streamed(track.file_path)
      const date = Number(String(track.releaseDate ?? "").slice(0, 4))
      const song = {
        ...track,
        cover: track.cover || track.coverUrl || track.coverDataUrl || null,
        year: known?.year ?? (date || null),
        album: track.album || known?.album || "",
        genres: track.genres ?? [],
      }
      save(song)
      if (song.year || song.source !== "youtube" || !releaseOf) return
      try {
        const found = await releaseOf(song.video_id, song.title, song.artist)
        if (found?.year) save({ ...song, year: found.year, album: song.album || found.album })
      } catch (err) {
        log?.info(`analytics :: release year unavailable: ${err.message}`)
      }
    },

    // Where the artist of any song is from, whatever source it plays from.
    playing(artist, filePath) {
      const name = creditOf(artist ?? "", filePath ?? "")
      if (UNNAMED.has(name.toLowerCase())) return null
      const row = store.artist(name)
      if (!row || row.status === "error") store.hear(name)
      return { name, country: row?.country ?? null, checked: Boolean(row) && row.status !== "error" }
    },

    tracks() {
      const local = libraryTracks()
      // a song with no album stands for itself, as a single does
      const streamed = store.streamedTracks().map((t) => ({ ...t, album: t.album || t.title, single: !t.album }))
      const tracks = [...local, ...streamed]
      // one transaction, or every insert is its own write to disk
      db.exec("BEGIN")
      try {
        setArtists(tracks)
        db.exec("COMMIT")
      } catch (err) {
        db.exec("ROLLBACK")
        throw err
      }
      const artistGenres = store.artistGenres()
      return tracks.map((track) => {
        const song = track.source
          ? track
          : {
              ...track,
              genres: track.genre ? track.genre.split("; ") : [],
              year: track.year || null,
              disc: track.disc_no ?? 0,
              track: track.track_no ?? 0,
            }
        // whatever the source: its own genre first, else its artist's
        if (song.genres.length) return song
        return { ...song, genres: artistGenres.get(creditOf(song.artist, song.file_path).toLowerCase()) ?? [] }
      })
    },

    status() {
      const rows = db
        .prepare("SELECT l.name AS name, a.country AS country, a.status AS status FROM library_artists l LEFT JOIN artists a ON a.name = l.name")
        .all()
      return {
        countries: Object.fromEntries(rows.filter((r) => r.country).map((r) => [r.name.toLowerCase(), r.country])),
        artists: rows.length,
        checked: rows.filter((r) => r.status).length,
        // artists' genres arriving also change what the tracks carry
        revision: revision + store.artistGenres().size,
      }
    },
  }
}
