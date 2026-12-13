import {
  GET_LOUDNESS_CANDIDATES,
  GET_LOUDNESS_COUNTS,
  UPDATE_TRACK_LOUDNESS,
  MARK_TRACK_UNMEASURABLE,
  UPDATE_TRACK_ALBUM_LOUDNESS,
  RESET_LOUDNESS,
  GET_REPLAYGAIN_BY_PATH,
} from "../db/queries.js"

/** The loudness columns of the tracks table, behind the small interface the scan job uses. */
export function createLoudnessStore(db) {
  const candidates = db.prepare(GET_LOUDNESS_CANDIDATES)
  const counts = db.prepare(GET_LOUDNESS_COUNTS)
  const saveLoudness = db.prepare(UPDATE_TRACK_LOUDNESS)
  const markUnmeasurable = db.prepare(MARK_TRACK_UNMEASURABLE)
  const saveAlbumRow = db.prepare(UPDATE_TRACK_ALBUM_LOUDNESS)
  const resetAll = db.prepare(RESET_LOUDNESS)
  const byPath = db.prepare(GET_REPLAYGAIN_BY_PATH)

  const saveAlbumRows = db.transaction((ids, { gainDb, peak }) => {
    for (const id of ids) saveAlbumRow.run(gainDb, peak, id)
  })

  return {
    candidates: () => candidates.all(),
    counts: () => {
      const c = counts.get()
      return { total: c.total, scanned: c.scanned, measured: c.measured }
    },
    saveTrack(id, m) {
      if (m) saveLoudness.run(m.lufs, m.gainDb, m.peak, id)
      else markUnmeasurable.run(id)
    },
    saveAlbum: (ids, album) => saveAlbumRows(ids, album),
    reset: () => resetAll.run(),
    /**
     * The values to hand the engine with `load` / `set_next` as `replay_gain`:
     * only the ones that exist (the engine refuses nulls), or null when the
     * track has not been measured.
     */
    replayGainFor(filePath) {
      const row = byPath.get(filePath, filePath)
      if (!row) return null
      const out = {}
      if (row.track_gain_db != null) out.track_gain_db = row.track_gain_db
      if (row.track_peak != null) out.track_peak = row.track_peak
      if (row.album_gain_db != null) out.album_gain_db = row.album_gain_db
      if (row.album_peak != null) out.album_peak = row.album_peak
      return Object.keys(out).length ? out : null
    },
  }
}
