// Cover URLs served by the echovault:// protocol accept ?w=<px> for a cached
// downscaled copy (see backend/utils/coverThumb.js). Anything else passes through.
export function thumbUrl(url, width) {
  if (!url) return ""
  if (!url.startsWith("echovault:") || url.includes("?")) return url
  return `${url}?w=${width}`
}

// <img @error> handler for thumbnail <img>s: retry once with the full-size image
// so a failed thumbnail never leaves a broken-image icon.
export function onThumbError(event) {
  const img = event.target
  const src = img.getAttribute("src") || ""
  const i = src.indexOf("?w=")
  if (i === -1 || img.dataset.thumbRetried) return
  img.dataset.thumbRetried = "1"
  img.setAttribute("src", src.slice(0, i))
}
