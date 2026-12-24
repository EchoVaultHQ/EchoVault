// MediaError.code values from the HTML spec
export const MEDIA_ERR = {
  ABORTED: 1,
  NETWORK: 2,
  DECODE: 3,
  SRC_NOT_SUPPORTED: 4,
}

const MEDIA_ERR_NAMES = {
  1: "ABORTED",
  2: "NETWORK",
  3: "DECODE",
  4: "SRC_NOT_SUPPORTED",
}

export function mediaErrorLabel(mediaError) {
  if (!mediaError) return "none"
  const name = MEDIA_ERR_NAMES[mediaError.code] || "UNKNOWN"
  return `${mediaError.code} (${name}) ${mediaError.message || ""}`.trim()
}

/**
 * Turns what we know about a failed track into a user-facing toast plus a short
 * machine-ish reason for the log, plus a stable `kind` the UI can translate. `mediaError` is the audio element's
 * MediaError (code + Chromium's message), `missing` means the file could no
 * longer be read from disk.
 */
export function describePlaybackFailure({ title, missing, mediaError }) {
  const base = `Track "${title}" can't be played`
  const message = mediaError?.message || ""

  if (mediaError?.code === "LICENSE_REFUSED") {
    return {
      toast: `${base} — Apple Music refused it. Check your subscription and sign in again.`,
      reason: "Apple refused the license",
      kind: "refused",
    }
  }

  if (mediaError?.code === "DRM_UNAVAILABLE") {
    return {
      toast: `${base} — the Widevine component isn't ready. Connect to the internet and restart EchoVault.`,
      reason: "Widevine unavailable",
      kind: "drm",
    }
  }

  if (missing) {
    return { toast: `${base} — the file is missing or was moved.`, reason: "file missing", kind: "missing" }
  }

  if (message.includes("DEMUXER_ERROR_COULD_NOT_OPEN")) {
    return {
      toast: `${base} — the file couldn't be opened and may be damaged.`,
      reason: "demuxer could not open the file",
      kind: "damaged",
    }
  }

  if (
    message.includes("DECODER_ERROR_NOT_SUPPORTED") ||
    message.includes("DEMUXER_ERROR_NO_SUPPORTED_STREAMS")
  ) {
    return {
      toast: `${base} — this audio format isn't supported.`,
      reason: "format not supported",
      kind: "unsupported",
    }
  }

  if (mediaError?.code === MEDIA_ERR.DECODE) {
    return {
      toast: `${base} — the audio data is corrupted.`,
      reason: "audio data could not be decoded",
      kind: "damaged",
    }
  }

  if (mediaError?.code === MEDIA_ERR.NETWORK) {
    return {
      toast: `${base} — the file couldn't be read. Check that its drive is connected.`,
      reason: "file could not be read",
      kind: "unreadable",
    }
  }

  return { toast: `${base} — unsupported or corrupted format.`, reason: "unknown", kind: "unsupported" }
}
