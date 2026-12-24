import fs from "node:fs"

// Smallest size the main window allows (see main.js).
const MIN_WIDTH = 350
const MIN_HEIGHT = 634

const onScreen = ({ x, y, width }, { workArea: a }) =>
  x < a.x + a.width && x + width > a.x && y >= a.y && y < a.y + a.height

export function readWindowState(file, displays) {
  let s
  try {
    s = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return null
  }
  if (!(s?.width >= MIN_WIDTH && s.height >= MIN_HEIGHT)) return null
  const state = { width: s.width, height: s.height, maximized: s.maximized === true }
  // A monitor may have been unplugged since; then let the OS place the window.
  if (Number.isFinite(s.x) && Number.isFinite(s.y) && displays.some((d) => onScreen(s, d))) {
    Object.assign(state, { x: s.x, y: s.y })
  }
  return state
}

export function writeWindowState(file, win) {
  // The mini player is a fixed size; keep the last normal one.
  if (win.isDestroyed() || !win.isResizable()) return
  try {
    fs.writeFileSync(file, JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }))
  } catch {
    // losing the window size is not worth interrupting anyone
  }
}
