// Maps music-metadata's `format` onto the audio columns stored on tracks.
// Missing values become 0 ("probed, unknown") so NULL can keep meaning
// "never probed" and drive the backfill in the scanner.
const clean = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)

export function audioFieldsFromFormat(format) {
  return {
    bitDepth: clean(format?.bitsPerSample),
    sampleRate: clean(format?.sampleRate),
    bitrate: clean(format?.bitrate),
  }
}

/** Album position and album artist from music-metadata's `common`. */
export function orderFieldsFromCommon(common) {
  return {
    trackNo: clean(common?.trackNumber),
    discNo: clean(common?.discNumber),
    albumArtist: common?.albumArtist || "",
  }
}
