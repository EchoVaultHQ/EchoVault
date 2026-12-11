// Cover URLs served by the echovault:// protocol accept ?w=<px> for a cached
// downscaled copy (see backend/utils/coverThumb.js). Anything else passes through.
export function thumbUrl(url, width) {
  if (!url) return ""
  if (!url.startsWith("echovault:") || url.includes("?")) return url
  return `${url}?w=${width}`
}
