// Keep a popover this far from the window edge.
export const EDGE_MARGIN = 8

/**
 * Where to put a panel `width` wide whose centre would ideally be at `center`:
 * as close as it can get while staying inside [margin, viewport - margin].
 * A panel wider than the window is centred (CSS caps its width).
 */
export function clampCenter(center, width, viewport, margin = EDGE_MARGIN) {
  const half = width / 2
  const min = half + margin
  const max = viewport - half - margin
  if (min > max) return viewport / 2
  return Math.min(Math.max(center, min), max)
}
