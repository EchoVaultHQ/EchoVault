import path from "node:path"

// The one list of audio formats EchoVault imports and plays. The scanner, the
// file watcher and the echovault-audio stream handler all read from here, so
// they can't drift apart (they had: the watcher ignored .aac, and .opus was
// playable but never scanned).
//
// Only add a format after checking Chromium's built-in decoder actually plays
// it. ALAC in .m4a does NOT (DEMUXER_ERROR_NO_SUPPORTED_STREAMS), but AAC in
// .m4a does, so .m4a stays.
const AUDIO_FORMATS = {
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".aac": "audio/aac",
  ".opus": "audio/ogg", // Ogg Opus
}

export const AUDIO_EXTENSIONS = Object.keys(AUDIO_FORMATS)

// DSD plays only through the native engine, never in Chromium, so it is kept
// out of AUDIO_FORMATS and imported only once an engine that can play it has
// been seen on this computer.
const DSD_EXTENSIONS = [".dsf", ".dff"]
let dsdImport = false

export function setDsdImport(enabled) {
  dsdImport = !!enabled
}

/** The extensions a library scan picks up right now. */
export function importExtensions() {
  return dsdImport ? [...AUDIO_EXTENSIONS, ...DSD_EXTENSIONS] : AUDIO_EXTENSIONS
}

export function audioMimeType(filePath) {
  const ext = path.extname(filePath || "").toLowerCase()
  return Object.hasOwn(AUDIO_FORMATS, ext) ? AUDIO_FORMATS[ext] : null
}

export function isAudioFile(filePath) {
  if (audioMimeType(filePath) !== null) return true
  return dsdImport && DSD_EXTENSIONS.includes(path.extname(filePath || "").toLowerCase())
}
