// Pure JS: maps raw enhancer/downloader error text to a stable code the UI can translate.
export function classifyEnhanceError(message) {
  const m = String(message ?? "").toLowerCase()
  if (!m) return "unknown"
  if (/enospc|no space|disk full/.test(m)) return "disk-full"
  if (/eacces|eperm|permission denied|not writable|read-only/.test(m)) return "permission"
  if (/enotfound|econnrefused|econnreset|etimedout|eai_again|network|offline|socket hang up|getaddrinfo/.test(m)) return "offline"
  if (/sha256|checksum|integrity|mismatch/.test(m)) return "checksum"
  if (/download|http \d{3}|assets?|manifest/.test(m)) return "download"
  if (/enoent|not found|missing/.test(m)) return "missing"
  if (/corrupt|invalid|decode|unreadable|malformed/.test(m)) return "corrupt"
  if (/cancel/.test(m)) return "canceled"
  return "unknown"
}

/** True when the failure means the engine itself could not be fetched or verified. */
export function isEngineError(message) {
  const c = classifyEnhanceError(message)
  return c === "offline" || c === "checksum" || c === "download"
}
