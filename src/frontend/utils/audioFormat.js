// Classifies a track's audio format for display.
// The scanner stores only file_path/file_size/duration today, so codec comes
// from the extension and bitrate is averaged from size/duration. bitDepth,
// sampleRate and bitrate are honoured when a track carries them.

const LOSSLESS = { flac: "FLAC", wav: "WAV", alac: "ALAC", aiff: "AIFF", aif: "AIFF" }
const LOSSY = { mp3: "MP3", aac: "AAC", ogg: "OGG", opus: "Opus" }

function extOf(path) {
  const m = /\.([a-z0-9]+)$/i.exec(path || "")
  return m ? m[1].toLowerCase() : ""
}

function kbpsDetail(track) {
  if (track.bitrate > 0) return `${Math.round(track.bitrate / 1000)} kbps`
  if (track.file_size > 0 && track.duration > 0) {
    return `${Math.round((track.file_size * 8) / track.duration / 1000)} kbps`
  }
  return ""
}

function isAppleTrack(track) {
  return track?.source === "apple" || (typeof track?.file_path === "string" && track.file_path.startsWith("apple://"))
}

function describeAppleFormat(track) {
  const codecRaw = String(track?.streamCodec || "").toLowerCase()
  const traits = Array.isArray(track?.audioTraits) ? track.audioTraits : []
  const { bitDepth, sampleRate } = track || {}

  if (codecRaw === "aac" || (!codecRaw && !traits.includes("lossless") && !traits.includes("hi-res-lossless") && traits.length > 0)) {
    return { label: "Lossy", tier: "lossy", detail: kbpsDetail(track) || "256 kbps", codec: "AAC" }
  }
  if (codecRaw === "atmos") {
    return { label: "Spatial", tier: "hires", detail: "Dolby Atmos", codec: "Atmos" }
  }

  const hires =
    bitDepth >= 24 ||
    sampleRate > 48000 ||
    (!bitDepth && !sampleRate && traits.includes("hi-res-lossless"))
  const detail =
    bitDepth && sampleRate
      ? `${bitDepth}-bit / ${+(sampleRate / 1000).toFixed(1)} kHz`
      : ""
  return {
    label: hires ? "Hi-Res" : "Lossless",
    tier: hires ? "hires" : "lossless",
    detail,
    codec: "ALAC",
  }
}

export function describeFormat(track) {
  if (track && isAppleTrack(track)) return describeAppleFormat(track)

  const ext = extOf(track?.file_path)
  if (ext === "dsf" || ext === "dff") {
    // One bit per sample: the rate says what kind of DSD it is.
    const rate = track.sampleRate
    const detail = rate
      ? `DSD${Math.round(rate / (rate % 48000 === 0 ? 48000 : 44100))} / ${+(rate / 1e6).toFixed(1)} MHz`
      : ""
    return { label: "DSD", tier: "hires", detail, codec: ext.toUpperCase() }
  }
  const lossless = LOSSLESS[ext]
  const lossy = LOSSY[ext]
  if (!track || (!lossless && !lossy)) {
    return { label: "", tier: "unknown", detail: "", codec: "" }
  }

  if (lossy) {
    return { label: "Lossy", tier: "lossy", detail: kbpsDetail(track), codec: lossy }
  }

  const { bitDepth, sampleRate } = track
  const hires = bitDepth >= 24 || sampleRate > 48000
  let detail
  if (bitDepth && sampleRate) {
    detail = `${bitDepth}-bit / ${+(sampleRate / 1000).toFixed(1)} kHz`
  } else {
    detail = kbpsDetail(track)
  }
  return {
    label: hires ? "Hi-Res" : "Lossless",
    tier: hires ? "hires" : "lossless",
    detail,
    codec: lossless,
  }
}
