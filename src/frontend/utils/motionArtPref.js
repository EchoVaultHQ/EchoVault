// Animated album art sends album and artist names to Apple, so it is opt-in:
// off until the user turns it on in Settings.
const KEY = "motionArtwork"

export function isMotionArtEnabled() {
  try {
    return localStorage.getItem(KEY) === "true"
  } catch {
    return false
  }
}

export function setMotionArtEnabled(enabled) {
  try {
    localStorage.setItem(KEY, String(Boolean(enabled)))
  } catch {
    // storage unavailable: the choice only lasts for this session
  }
}
