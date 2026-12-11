export function prefersReducedMotion() {
  if (document.documentElement.dataset.motion === "reduced") return true
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
}

// Runs `update` inside a View Transition when supported and allowed; otherwise
// runs it directly. Always resolves after `update` completes and rejects if it throws.
export async function withViewTransition(update) {
  if (prefersReducedMotion() || typeof document.startViewTransition !== "function") {
    await update()
    return
  }
  const transition = document.startViewTransition(update)
  await transition.updateCallbackDone
  try {
    await transition.finished
  } catch {
    // A skipped/aborted visual transition is not an error; the update already ran.
  }
}
