import { normalizeArtistName } from "../utils/artistName.js"
import { REPOINT_PLAYLIST_TRACKS } from "../db/queries.js"

const missing = (value) => !value || /^\[?unknown( artist| album)?\]?$/.test(value)

export function songKey({ title, album, artist }) {
  const parts = [title, album].map((v) => String(v ?? "").trim().toLowerCase())
  parts.push(normalizeArtistName(artist))
  return parts.some(missing) ? null : JSON.stringify(parts)
}

/**
 * Recomputes which rows are the same song as a row from another source. The
 * local copy wins, then the server connected first. What the listener did to a
 * hidden copy (likes, plays, playlist entries) moves to the winner.
 */
export function markDuplicates(db) {
  // Only server rows are ever hidden, so without one there is nothing to do.
  if (!db.prepare("SELECT 1 FROM tracks WHERE server_id IS NOT NULL LIMIT 1").get()) return

  db.transaction(() => {
    db.prepare("UPDATE tracks SET shadowed_by = NULL WHERE shadowed_by IS NOT NULL").run()

    const rows = db
      .prepare(
        `SELECT id, server_id, title, album, artist, duration, isLiked, noOfPlays, last_played_at
         FROM tracks ORDER BY COALESCE(server_id, 0), id`
      )
      .all()
    // A hidden server row keeps its star: that is what the server says.
    const hide = db.prepare("UPDATE tracks SET shadowed_by = ?, noOfPlays = 0 WHERE id = ?")
    const take = db.prepare(
      `UPDATE tracks SET isLiked = MAX(COALESCE(isLiked, 0), ?), noOfPlays = COALESCE(noOfPlays, 0) + ?,
         last_played_at = NULLIF(MAX(COALESCE(last_played_at, ''), ?), '') WHERE id = ?`
    )
    const repoint = db.prepare(REPOINT_PLAYLIST_TRACKS)
    const drop = db.prepare("DELETE FROM playlist_tracks WHERE track_id = ?")

    const winners = new Map()
    for (const row of rows) {
      const key = row.duration > 0 ? songKey(row) : null
      if (!key) continue
      const known = winners.get(key) ?? []
      const winner = known.find((w) => w.server_id !== row.server_id && Math.abs(w.duration - row.duration) <= 2)
      if (!winner) {
        winners.set(key, [...known, row])
        continue
      }
      take.run(row.isLiked || 0, row.noOfPlays || 0, row.last_played_at || "", winner.id)
      repoint.run(winner.id, row.id)
      drop.run(row.id)
      hide.run(winner.id, row.id)
    }
  })()
}
