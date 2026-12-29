// The online lyrics lookup sends the track's title, artist, album and length to a
// third party. On by default; the user can turn it off in Settings.
const KEY = "fetchLyricsOnline"

export function isOnlineLyricsEnabled() {
  try {
    return localStorage.getItem(KEY) !== "false"
  } catch {
    return false
  }
}

export function setOnlineLyricsEnabled(enabled) {
  try {
    localStorage.setItem(KEY, String(Boolean(enabled)))
  } catch {
    // storage unavailable: the choice only lasts for this session
  }
}
