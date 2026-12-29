const root = document.documentElement
const $$ = (s) => [...document.querySelectorAll(s)]

// ---------- Nav toggle ----------
const navToggle = document.querySelector(".nav-toggle")
const navLinks = document.querySelector(".nav-links")
const setNav = (open) => {
  navLinks.classList.toggle("open", open)
  navToggle.setAttribute("aria-expanded", String(open))
}
navToggle.addEventListener("click", () => setNav(!navLinks.classList.contains("open")))
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && navLinks.classList.contains("open")) {
    setNav(false)
    navToggle.focus()
  }
})
document.addEventListener("click", (e) => {
  if (!e.target.closest(".site-nav") || e.target.closest(".nav-links a")) setNav(false)
})

// ---------- Copy buttons ----------
$$(".copy-btn").forEach((btn) => {
  const label = btn.getAttribute("aria-label")
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy)
    } catch {
      return // no clipboard access: the command stays selectable
    }
    btn.classList.add("copied")
    btn.setAttribute("aria-label", "Copied!")
    setTimeout(() => {
      btn.classList.remove("copied")
      btn.setAttribute("aria-label", label)
    }, 1500)
  })
})

// ---------- Live demo ----------
// The real app, built for the browser (npm run demo:build). Narrow screens keep the screenshot: the desktop app does not fit.
if (window.matchMedia("(min-width: 900px)").matches) {
  const frame = document.createElement("iframe")
  frame.src = "./demo/"
  frame.title = "EchoVault, running live with four public domain recordings"
  frame.allow = "autoplay; fullscreen"
  const figure = document.querySelector(".h-preview .window")
  figure.classList.add("is-live")
  figure.replaceChildren(frame)
  const ready = demoLoader(figure)
  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow) return
    if (e.data?.evReady) {
      frame.contentWindow.postMessage({ evTheme: root.dataset.theme }, location.origin)
      return ready()
    }
    if (e.data?.evTheme) return applyTheme(e.data.evTheme)
    if (typeof e.data?.evMini !== "number") return
    figure.classList.toggle("is-mini", e.data.evMini > 0)
    figure.style.height = e.data.evMini ? e.data.evMini + "px" : ""
    // hold the 740px slot, so the page below does not jump
    figure.style.marginBlock = e.data.evMini ? (740 - e.data.evMini) / 2 + "px" : ""
  })
  document.querySelector("[data-demo-caption]").textContent =
    "This is the real app, running in your browser with public domain recordings and paintings. Press play."
}

// ---------- Visitor's OS and download tabs ----------
const isPhone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
const ua = navigator.userAgent
const osNow = isPhone ? null : /Windows/i.test(ua) ? "windows" : /Mac/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) ? "linux" : null
const osNames = { windows: "Windows", mac: "macOS", linux: "Linux" }

const showOS = (os) => {
  $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== os))
  $$("[data-tab]").forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.tab === os)))
}
$$("[data-tab]").forEach((t) => t.addEventListener("click", () => showOS(t.dataset.tab)))
showOS(osNow || "windows")

if (isPhone) {
  // a phone cannot install the desktop app, so say so instead of offering a download
  $$("[data-os-cta]").forEach((c) => (c.textContent = c.dataset.osCta === "short" ? "Install" : "Get it on your computer"))
  document.querySelector("[data-hero-meta]").textContent =
    "EchoVault is a desktop app for Windows, macOS and Linux. Open this page on your computer to download it."
}

// ---------- Direct downloads ----------
// The Windows and Linux files carry the version in their name, so each button needs the real file URL.
// release.json is written next to this page by the changelog workflow whenever a release is published, so
// the visitor's browser talks to no one else. If it is missing, the buttons stay links to the releases page.
fetch("./release.json")
  .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
  .then((rel) => {
    const pick = { windows: /\.Setup\.exe$/i, mac: /\.dmg$/i, linux: /\.AppImage$/i }
    const mb = (n) => Math.round(n / 1048576) + " MB"
    const found = {}
    for (const os of Object.keys(pick)) {
      const asset = rel.assets.find((a) => pick[os].test(a.name))
      if (!asset) continue // the macOS link stays pinned to the last Mac release
      found[os] = asset
      $$(`[data-os="${os}"]`).forEach((link) => (link.href = asset.url))
      const ver = document.querySelector(`[data-panel="${os}"] [data-version]`)
      if (ver) ver.textContent = `${rel.tag} · ${mb(asset.size)}`
    }
    const deb = rel.assets.find((a) => /\.deb$/i.test(a.name))
    if (deb) $$("[data-deb]").forEach((l) => (l.href = deb.url))
    // the label says "Download" only once the button really is a file link
    if (osNow && found[osNow]) {
      $$("[data-os-cta]").forEach((c) => {
        c.href = found[osNow].url
        if (c.dataset.osCta !== "short") c.textContent = "Download for " + osNames[osNow]
      })
      document.querySelector("[data-hero-meta]").textContent =
        `${rel.tag} for ${osNames[osNow]}, ${mb(found[osNow].size)}. Free and open source under the GPL-3.0 license.`
    }
    $$("[data-footer-version]").forEach((el) => (el.textContent = " · " + rel.tag))
  })
  .catch(() => {})

// the copyright line follows the calendar
$$("[data-year]").forEach((el) => (el.textContent = String(new Date().getFullYear())))

// ---------- Theme preview (same themes as the app) ----------
const chips = $$("[data-theme-pick]")
const themeColors = { obsidian: "#000000", paper: "#f6f3ee", amber: "#0d0906", midnight: "#0a0e17", oled: "#000000" }
function applyTheme(id) {
  if (!themeColors[id]) return // the app has themes this page does not, such as Album
  root.dataset.theme = id
  chips.forEach((c) => {
    const on = c.dataset.themePick === id
    c.setAttribute("aria-checked", String(on))
    c.tabIndex = on ? 0 : -1
  })
  document.querySelector('meta[name="theme-color"]').setAttribute("content", themeColors[id])
}
chips.forEach((chip, i) => {
  chip.tabIndex = chip.getAttribute("aria-checked") === "true" ? 0 : -1
  chip.addEventListener("click", () => {
    const id = chip.dataset.themePick
    applyTheme(id)
    document.querySelector(".h-preview iframe")?.contentWindow.postMessage({ evTheme: id }, location.origin)
  })
  chip.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    const to = e.key === "Home" ? 0 : e.key === "End" ? chips.length - 1 : step ? (i + step + chips.length) % chips.length : -1
    if (to < 0) return
    e.preventDefault()
    chips[to].focus()
    chips[to].click()
  })
})
