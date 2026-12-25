import "./mock-api.js" // must run before the app
import "../src/renderer.js"

// Tell the page holding the demo once the home screen is really painted, so its loader can hand over.
addEventListener("load", async () => {
  const deadline = Date.now() + 8000
  const painted = () => document.images.length > 0 && [...document.images].every((i) => i.complete)
  await document.fonts.ready
  while (!painted() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100))
  window.parent.postMessage({ evReady: true }, location.origin)
})
