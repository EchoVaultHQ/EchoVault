import "./mock-api.js" // must run before the app
import "../src/renderer.js"
import { useThemeStore } from "../src/frontend/store/theme.js"

// Keep the theme in step with the page holding the demo, both ways.
addEventListener("message", (e) => {
  if (e.source !== window.parent || !e.data?.evTheme) return
  const pinia = document.querySelector("#app").__vue_app__.config.globalProperties.$pinia
  useThemeStore(pinia).setTheme(e.data.evTheme)
})
new MutationObserver(() =>
  window.parent.postMessage({ evTheme: document.documentElement.dataset.theme }, location.origin)
).observe(document.documentElement, { attributeFilter: ["data-theme"] })

// Tell the page holding the demo once the home screen is really painted, so its loader can hand over.
addEventListener("load", async () => {
  const deadline = Date.now() + 8000
  const painted = () => document.images.length > 0 && [...document.images].every((i) => i.complete)
  await document.fonts.ready
  while (!painted() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100))
  window.parent.postMessage({ evReady: true }, location.origin)
})
