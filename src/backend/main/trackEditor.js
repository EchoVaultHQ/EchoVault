// "Edit info": write tags to the file, then bring its library row in line. The
// row is updated in place, so likes, plays and playlists stay with the song.
import fs from "node:fs"
import path from "node:path"
import { ipcMain } from "electron"
import { artistResolver } from "../db/artists.js"
import { DELETE_ARTIST_WITHOUT_TRACKS, GET_TRACK_BY_ID } from "../db/queries.js"
import { canWriteTags, writeTags } from "../utils/tagWriter.js"
import { parseAudioFile } from "../utils/audioMeta.js"
import { orderFieldsFromCommon } from "../utils/audioFields.js"
import { syncFiles } from "./scanner.js"
import { serialized } from "./trackDedupe.js"
import log from "../../logger.js"

const UPDATE_TRACK_TAGS = `
  UPDATE tracks SET title = @title, album = @album, artist = @artist, artist_id = @artistId,
    track_no = @trackNo, disc_no = @discNo, album_artist = @albumArtist, genre = @genre, year = @year,
    file_size = @size, content_hash = NULL
  WHERE id = @id
`

async function editOne(db, row, changes) {
  await writeTags(row.file_path, changes)
  // what the file says now, read the same way a scan reads it
  const { common } = await parseAudioFile(row.file_path)
  const artist = common.artist || "Unknown Artist"
  await serialized(() => {
    db.prepare(UPDATE_TRACK_TAGS).run({
      ...orderFieldsFromCommon(common),
      id: row.id,
      title: common.title || path.basename(row.file_path),
      album: common.album || "",
      artist,
      artistId: artistResolver(db)(artist, row.cover),
      size: fs.statSync(row.file_path).size,
    })
  })
  // The new content hash is the engine's to compute. Should it fail, the row is
  // already right and the next scan fills the hash in.
  try {
    await syncFiles(db, [row.file_path], { loose: row.folder_id === null })
  } catch (err) {
    log.warn("trackEditor :: rehash failed ::", err.message)
  }
}

/**
 * Applies the same `changes` to every track; one failure does not stop the rest.
 * @param {number[]} ids
 * @param {Record<string, string | number>} changes
 */
export async function editTags(db, ids, changes) {
  const result = { updated: [], failed: [] }
  for (const id of ids) {
    const row = db.prepare(GET_TRACK_BY_ID).get(id)
    try {
      if (!row) throw new Error("this song is no longer in the library")
      if (row.server_id || !canWriteTags(row.file_path)) throw new Error("tags cannot be written to this song")
      await editOne(db, row, changes)
      result.updated.push(db.prepare(GET_TRACK_BY_ID).get(id))
    } catch (err) {
      log.warn("trackEditor :: edit failed ::", row?.file_path, "::", err.message)
      result.failed.push({ id, title: row?.title ?? "", error: err.message })
    }
  }
  db.prepare(DELETE_ARTIST_WITHOUT_TRACKS).run()
  return result
}

// No "library:changed" here: it remounts the open page. The renderer patches its
// rows from the reply instead.
export function registerTrackEditorHandlers(db) {
  ipcMain.handle("tracks:edit-tags", (event, ids, changes) => editTags(db, ids, changes))
}
