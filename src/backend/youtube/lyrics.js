import log from "../../logger.js"
import { fetchLyricsFromLrclib } from "../utils/lrclibClient.js"

const EMPTY = { text: null, timestamps: null, synchronized: false, source: null }

/** Online lyrics for a song that has no file to read them from. */
export async function getYouTubeLyrics(track, { fetchOnline = true } = {}, lookup = fetchLyricsFromLrclib) {
  if (!fetchOnline) return EMPTY
  try {
    const query = { artist: track.artist, title: track.title, album: track.album, duration: track.duration }
    let { lyrics, reason } = await lookup(query)
    // Several artists are joined into one string, which the lookup rarely knows.
    const first = String(track.artist ?? "").split(" • ")[0]
    if (!lyrics && first && first !== track.artist) ({ lyrics, reason } = await lookup({ ...query, artist: first }))
    return lyrics ? { ...lyrics, source: "online" } : { ...EMPTY, reason }
  } catch (err) {
    log.warn("youtube :: lyrics lookup failed ::", err.message)
    return EMPTY
  }
}
