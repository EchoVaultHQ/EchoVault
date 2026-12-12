export function prefersReducedMotion() {
  if (document.documentElement.dataset.motion === "reduced") return true
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
}

// Runs `update` inside a View Transition when supported and allowed; otherwise
// runs it directly. Always resolves after `update` completes and rejects if it throws.
// With `origin` ({x, y} in viewport px) the new view is revealed as a circle
// growing from that point instead of cross-fading.
export async function withViewTransition(update, { origin } = {}) {
  if (prefersReducedMotion() || typeof document.startViewTransition !== "function") {
    await update()
    return
  }
  if (origin) document.documentElement.dataset.reveal = "circle"
  const transition = document.startViewTransition(update)
  if (origin) {
    transition.ready
      ?.then(() => {
        const { x, y } = origin
        const radius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y)
        )
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          {
            duration: 650,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        )
      })
      .catch(() => {}) // a skipped transition has nothing to animate
  }
  try {
    await transition.updateCallbackDone
    try {
      await transition.finished
    } catch {
      // A skipped/aborted visual transition is not an error; the update already ran.
    }
  } finally {
    delete document.documentElement.dataset.reveal
  }
}
