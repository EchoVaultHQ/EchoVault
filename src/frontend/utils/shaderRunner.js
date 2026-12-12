// One shared animation loop for every ShaderBackground on screen. Instances
// register a draw(time) callback and a visibility flag; the loop only runs
// while something visible is registered, throttles to ~30fps (these are slow,
// soft backgrounds) and stops entirely while the window is hidden.

const FRAME_MS = 1000 / 30
const instances = new Set()
let raf = 0
let last = 0
let start = 0

export function motionReduced() {
  return (
    document.documentElement.dataset.motion === "reduced" ||
    (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
  )
}

function anyActive() {
  for (const i of instances) if (i.visible) return true
  return false
}

function frame(now) {
  raf = 0
  if (document.hidden || !anyActive() || motionReduced()) return
  raf = requestAnimationFrame(frame)
  if (now - last < FRAME_MS) return
  last = now
  const t = (now - start) / 1000
  for (const i of instances) if (i.visible) i.draw(t)
}

export function kick() {
  if (raf || document.hidden || motionReduced() || !anyActive()) return
  if (!start) start = performance.now()
  raf = requestAnimationFrame(frame)
}

export function register(instance) {
  instances.add(instance)
  kick()
  return () => instances.delete(instance)
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", kick)
}
