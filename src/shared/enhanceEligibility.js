// Pure JS (no node/electron imports): shared by the main process and the renderer.
import { isRemotePath } from "../frontend/utils/sourcePath.js"

export const ENHANCEABLE_EXTENSIONS = Object.freeze([".mp3"])

const LOSSLESS_EXTENSIONS = new Set([".flac", ".wav", ".aiff", ".aif"])

function extensionOf(filePath) {
  if (typeof filePath !== "string") return ""
  const sep = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"))
  const dot = filePath.lastIndexOf(".")
  if (dot === -1 || dot < sep) return ""
  return filePath.slice(dot).toLowerCase()
}

/**
 * Decide whether a track can be enhanced.
 * Precedence: platform, streaming, busy, already-enhanced, lossless, unsupported-format.
 */
export function getEnhanceEligibility(track, opts = {}) {
  const { platformSupported = true, busy = false } = opts
  if (!platformSupported) return { ok: false, reason: "platform" }
  if (track?.source === "apple" || isRemotePath(track?.file_path)) return { ok: false, reason: "streaming" }
  if (busy) return { ok: false, reason: "busy" }
  if (track?.isEnhanced) return { ok: false, reason: "already-enhanced" }
  const ext = extensionOf(track?.file_path)
  if (LOSSLESS_EXTENSIONS.has(ext)) return { ok: false, reason: "lossless" }
  if (!ENHANCEABLE_EXTENSIONS.includes(ext)) return { ok: false, reason: "unsupported-format" }
  return { ok: true }
}
