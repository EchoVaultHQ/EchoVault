// Canvas cannot read CSS variables: this hands back the computed form of a
// colour, so var() and color-mix() follow the theme.
export function colorReader(element) {
  return (value) => {
    element.style.color = value
    return getComputedStyle(element).color
  }
}

export function watchTheme(onChange) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-scheme", "style"] })
  return () => observer.disconnect()
}

export const mixed = (percent) =>
  `color-mix(in srgb, var(--accent) ${percent}%, var(--surface-2))`

// Where a country sits between the fewest and most tracks, as an accent strength.
export const strength = (count, min, max) => Math.round(30 + 70 * (max > min ? (count - min) / (max - min) : 1))

// Sizes the canvas for the screen's pixel density and returns its CSS size.
export function fitCanvas(canvas, ctx) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { width, height, dpr }
}
