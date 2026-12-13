/** "3:05" under an hour, "1:04:12" above; null/negative-safe. */
export function formatEta(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return ""
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, "0")
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}
