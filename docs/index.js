const root = document.documentElement
// "Pause animations" in the nav is stored here and read again on load, so it behaves like the OS setting
const motionOff = (() => { try { return localStorage.getItem("ev-motion") === "off" } catch { return false } })()
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches || motionOff
if (reduce) root.classList.add("reduce")

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const ease = (t) => 1 - Math.pow(1 - t, 3)
const lerp = (a, b, t) => a + (b - a) * t

// ---------- Nav toggle ----------
const navToggle = document.querySelector(".nav-toggle")
const navLinks = document.querySelector(".nav-links")
if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const open = navLinks.classList.toggle("open")
    navToggle.setAttribute("aria-expanded", String(open))
  })
  const closeNav = () => {
    navLinks.classList.remove("open")
    navToggle.setAttribute("aria-expanded", "false")
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && navLinks.classList.contains("open")) {
      closeNav()
      navToggle.focus()
    }
  })
  document.addEventListener("click", (e) => {
    if (navLinks.classList.contains("open") && !e.target.closest(".site-nav")) closeNav()
  })
  navLinks.querySelectorAll("a").forEach((a) =>
    a.addEventListener("click", () => {
      navLinks.classList.remove("open")
      navToggle.setAttribute("aria-expanded", "false")
    }),
  )
}

// ---------- Pause animations ----------
const motionBtn = document.getElementById("motion-toggle")
if (motionBtn) {
  const osReduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  if (osReduce) {
    // the system setting already decides; nothing to toggle
    motionBtn.hidden = true
  } else {
    const label = motionOff ? "Play animations" : "Pause animations"
    motionBtn.setAttribute("aria-pressed", String(motionOff))
    motionBtn.setAttribute("aria-label", label)
    motionBtn.title = label
    const shown = motionBtn.querySelector(".motion-label")
    if (shown) shown.textContent = motionOff ? "Play motion" : "Pause motion"
    motionBtn.addEventListener("click", () => {
      try { localStorage.setItem("ev-motion", motionOff ? "on" : "off") } catch {}
      location.reload()
    })
  }
}

// ---------- Copy buttons ----------
document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const text = btn.dataset.copy
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement("textarea")
      ta.value = text
      ta.style.cssText = "position:fixed;opacity:0"
      document.body.appendChild(ta)
      ta.select()
      document.execCommand("copy")
      ta.remove()
    }
    btn.classList.add("copied")
    const label = btn.getAttribute("aria-label")
    btn.setAttribute("aria-label", "Copied!")
    setTimeout(() => {
      btn.classList.remove("copied")
      btn.setAttribute("aria-label", label)
    }, 1500)
  })
})

// ---------- Lightbox ----------
const lightbox = document.getElementById("lightbox")
const lightboxImg = document.getElementById("lightbox-img")
document.querySelectorAll(".row-shot img").forEach((img) => {
  const open = () => {
    lightboxImg.src = img.currentSrc || img.src
    lightboxImg.alt = img.alt
    lightbox.showModal()
  }
  img.tabIndex = 0
  img.setAttribute("role", "button")
  img.setAttribute("aria-label", "Enlarge: " + img.alt)
  img.addEventListener("click", open)
  img.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      open()
    }
  })
})
lightbox.addEventListener("click", (e) => {
  if (e.target === lightbox || e.target.classList.contains("lightbox-close")) lightbox.close()
})

// ---------- Visitor's OS and direct downloads ----------
const isPhone = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
const detectOS = () => {
  const ua = navigator.userAgent
  if (isPhone) return null // desktop app only
  return /Windows/i.test(ua) ? "windows" : /Mac/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) ? "linux" : null
}
const osNow = detectOS()
const osNames = { windows: "Windows", mac: "macOS", linux: "Linux" }
if (isPhone) {
  // a phone cannot install the desktop app, so say so instead of offering a download
  document.querySelectorAll("[data-os-cta]").forEach((c) => {
    c.textContent = c.dataset.osCta === "short" ? "Install" : "Get it on your computer"
  })
  const meta = document.querySelector("[data-hero-meta]")
  if (meta) meta.textContent = "EchoVault is a desktop app for Windows, macOS and Linux. Open this page on your computer to download it."
}
if (osNow) document.querySelector(`[data-os="${osNow}"]`)?.classList.add("is-detected")

// The Windows and Linux files carry the version in their name, so each button needs the real file URL.
// release.json is written next to this page by the changelog workflow whenever a release is published, so
// the visitor's browser talks to no one else. If it is missing, every button stays a link to the install section.
async function latestRelease() {
  const res = await fetch("./release.json")
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

latestRelease()
  .then((rel) => {
    const pick = { windows: /\.Setup\.exe$/i, mac: /\.dmg$/i, linux: /\.AppImage$/i }
    const mb = (n) => Math.round(n / 1048576) + " MB"
    const found = {}
    for (const os of Object.keys(pick)) {
      const asset = rel.assets.find((a) => pick[os].test(a.name))
      if (!asset) continue
      found[os] = asset
      // the install panel and the footer both link to each installer
      document.querySelectorAll(`[data-os="${os}"]`).forEach((link) => {
        link.href = asset.url
        const small = link.querySelector("small")
        if (small) small.textContent += " · " + mb(asset.size)
      })
    }
    const deb = rel.assets.find((a) => /\.deb$/i.test(a.name))
    if (deb) document.querySelectorAll("[data-deb]").forEach((l) => (l.href = deb.url))
    // the label says "Download" only once the button really is a file link
    if (osNow && found[osNow])
      document.querySelectorAll("[data-os-cta]").forEach((c) => {
        c.href = found[osNow].url
        if (c.dataset.osCta !== "short") c.textContent = "Download for " + osNames[osNow]
      })
    const meta = document.querySelector("[data-hero-meta]")
    if (meta && osNow && found[osNow]) {
      meta.textContent = `${rel.tag} for ${osNames[osNow]}, ${mb(found[osNow].size)}. Free and open source under the MIT license.`
    }
    const v = document.querySelector("[data-version]")
    if (v) v.textContent = "Latest: " + rel.tag + "."
    document.querySelectorAll("[data-footer-version]").forEach((el) => (el.textContent = " · " + rel.tag))
  })
  .catch(() => {})

// the copyright line follows the calendar
document.querySelectorAll("[data-year]").forEach((el) => (el.textContent = String(new Date().getFullYear())))

// ---------- Word-by-word headline reveal ----------
document.querySelectorAll("[data-split]").forEach((el) => {
  const text = el.textContent.trim()
  el.setAttribute("aria-label", text)
  el.textContent = ""
  text.split(/\s+/).forEach((word, i, arr) => {
    const s = document.createElement("span")
    s.className = "w"
    s.style.setProperty("--wi", i)
    s.setAttribute("aria-hidden", "true")
    s.textContent = word
    el.append(s, i < arr.length - 1 ? " " : "")
  })
})

// ---------- Reveal on scroll ----------
const revealEls = document.querySelectorAll("[data-reveal], [data-split]")
if (reduce || !("IntersectionObserver" in window)) {
  revealEls.forEach((el) => el.classList.add("in"))
} else {
  const io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in")
          io.unobserve(e.target)
        }
      }),
    { threshold: 0.18, rootMargin: "0px 0px -6% 0px" },
  )
  revealEls.forEach((el) => io.observe(el))
}

// ---------- Theme preview (same themes as the app) ----------
const chips = [...document.querySelectorAll("[data-theme-pick]")]
const themeColors = { obsidian: "#000000", paper: "#f6f3ee", amber: "#0d0906", midnight: "#0a0e17", oled: "#000000" }
chips.forEach((chip) =>
  chip.addEventListener("click", () => {
    const id = chip.dataset.themePick
    root.dataset.theme = id
    chips.forEach((c) => {
      c.setAttribute("aria-checked", String(c === chip))
      c.tabIndex = c === chip ? 0 : -1
    })
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColors[id] || "#000000")
    window.__bg?.refresh()
    readSpectroColors()
    scheduleSpectro()
  }),
)

chips.forEach((c) => (c.tabIndex = c.getAttribute("aria-checked") === "true" ? 0 : -1))
chips.forEach((chip, i) =>
  chip.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    const to = e.key === "Home" ? 0 : e.key === "End" ? chips.length - 1 : step ? (i + step + chips.length) % chips.length : -1
    if (to < 0) return
    e.preventDefault()
    chips[to].focus()
    chips[to].click()
  }),
)

// ---------- Scroll engine ----------
const $ = (s, r = document) => r.querySelector(s)
const hero = $("[data-hero]")
const heroCopy = $("[data-hero-copy]")
const heroStage = $("[data-hero-stage] .window")
const tour = $("[data-tour]")
const enhance = $("[data-enhance]")
const spectroCard = $("[data-spectro]")

let sy = scrollY
let vh = innerHeight
let tops = {}
let spyCur = null
const navAnchors = [...document.querySelectorAll(".nav-links a[href^='#']")]
let ticking = false

function measure() {
  vh = innerHeight
  const abs = (el) => (el ? el.getBoundingClientRect().top + scrollY : 0)
  tops = {
    control: abs($("#control")),
    tour: abs(tour),
    enhance: abs(enhance),
    engine: abs($("[data-engine]")),
    themes: abs($("[data-themes]")),
    about: abs($(".about")),
    install: abs($(".install")),
    heroStage: abs($("[data-hero-stage]")),
  }
  scheduleSpectro()
}

// background mode: aurora -> clouds (tour) -> rings (enhance, engine) -> clouds -> aurora, tied to sections
function bgMode(y) {
  const c = y + vh * 0.5
  const stops = [
    [0, 0],
    [tops.tour, 0.5],
    [tops.enhance - vh * 0.4, 1],
    [tops.enhance + vh * 0.6, 2],
    [tops.engine + vh * 0.3, 2],
    [tops.themes, 1],
    [tops.install, 0.2],
  ]
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, ma] = stops[i]
    const [b, mb] = stops[i + 1]
    if (c <= b) return lerp(ma, mb, ease(clamp((c - a) / Math.max(1, b - a))))
  }
  return stops[stops.length - 1][1]
}

function update() {
  const y = sy
  window.__bg?.set(bgMode(y), y / vh)

  // Hero: copy drifts and fades, the product window settles flat as it arrives
  if (hero && !reduce) {
    const out = clamp(y / (vh * 0.8))
    heroCopy.style.transform = `translate3d(0, ${(y * 0.22).toFixed(1)}px, 0)`
    heroCopy.style.opacity = (1 - out * 0.9).toFixed(3)
    const t = ease(clamp((y + vh * 0.95 - tops.heroStage) / (vh * 0.85)))
    heroStage.style.setProperty("--hr", (8 * (1 - t)).toFixed(2) + "deg")
    heroStage.style.setProperty("--hs", (0.95 + 0.05 * t).toFixed(4))
    heroStage.style.setProperty("--hy", (20 * (1 - t)).toFixed(1) + "px")
  }

  // nav: mark the section in view
  let cur = ""
  for (const id of ["control", "tour", "enhance", "engine", "themes", "about", "install"]) if (y + vh * 0.4 >= tops[id]) cur = id
  if (["control", "tour", "enhance", "engine"].includes(cur)) cur = "control"
  if (cur !== spyCur) {
    spyCur = cur
    navAnchors.forEach((a) => (a.hash === "#" + cur ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")))
  }

  if (reduce) return

  scheduleSpectro()
}

// Smoothed scroll value gives the page its Apple-like inertia without hijacking scrolling.
function loop() {
  const target = scrollY
  // a long jump (nav link, scrollbar drag) lands immediately instead of sweeping through every section
  if (Math.abs(target - sy) > vh * 1.5) sy = target
  sy += (target - sy) * (reduce ? 1 : 0.14)
  if (Math.abs(target - sy) < 0.1) sy = target
  update()
  if (sy !== target) requestAnimationFrame(loop)
  else ticking = false
}
function kick() {
  if (ticking) return
  ticking = true
  requestAnimationFrame(loop)
}
addEventListener("scroll", kick, { passive: true })
addEventListener("resize", () => {
  measure()
  kick()
})

// ---------- Spectrogram: MP3 vs enhanced FLAC, split view ----------
const cvs = document.getElementById("spectro")
const sctx = cvs ? cvs.getContext("2d") : null
const stateEl = $("[data-spectro-state]")
const khzEl = $("[data-spectro-khz]")
let spectroColors = { lossy: "160,160,160", rebuilt: "237,237,237", line: "237,237,237" }
let spectroQueued = false

function readSpectroColors() {
  const cs = getComputedStyle(root)
  const rgb = (v) => {
    let h = (cs.getPropertyValue(v).trim() || "#ededed").replace("#", "")
    if (h.length === 3) h = h.split("").map((x) => x + x).join("")
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(",")
  }
  spectroColors = { lossy: rgb("--text-secondary"), rebuilt: rgb("--accent"), line: rgb("--text-primary") }
}

function scheduleSpectro() {
  if (spectroQueued || !sctx) return
  spectroQueued = true
  requestAnimationFrame(() => {
    spectroQueued = false
    drawSpectro()
  })
}

// Split view: MP3 on the left of the divider, the enhanced FLAC on the right.
// Scrolling sweeps the divider; dragging it takes over.
let splitManual = null
let dragging = false

function drawSpectro() {
  if (!sctx) return
  const rect = cvs.getBoundingClientRect()
  if (rect.bottom < -50 || rect.top > innerHeight + 50) return
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const w = Math.round(rect.width * dpr)
  const h = Math.round(rect.height * dpr)
  if (cvs.width !== w || cvs.height !== h) {
    cvs.width = w
    cvs.height = h
  }
  // card centre at the viewport bottom -> 0, at the top -> 1, so it sits mid-chart when centred
  const sweep = reduce ? 0.5 : clamp((innerHeight - rect.top - rect.height * 0.5) / innerHeight)
  const split = splitManual ?? (0.03 + 0.94 * sweep)
  const divX = split * w
  const CUT = 16 / 22
  const cell = 5 * dpr
  const cols = Math.ceil(w / cell)
  const rows = Math.ceil(h / cell)
  sctx.clearRect(0, 0, w, h)
  sctx.fillStyle = `rgba(${spectroColors.rebuilt},0.07)`
  sctx.fillRect(divX, 0, w - divX, h - CUT * h)
  for (let x = 0; x < cols; x++) {
    const enhanced = x * cell >= divX
    const beat = 0.55 + 0.45 * Math.sin(x * 0.19) * Math.sin(x * 0.047 + 1.3)
    for (let y = 0; y < rows; y++) {
      const f = y / rows
      const harm = 0.6 + 0.4 * Math.sin(x * 0.31 + f * 17) * Math.sin(x * 0.07 - f * 9)
      const e = Math.pow(1 - f * 0.85, 1.4) * beat * harm
      if (e < 0.04) continue
      const added = f > CUT
      if (added && !enhanced) continue
      const col = added ? spectroColors.rebuilt : spectroColors.lossy
      const a = added ? Math.min(1, 0.55 + e * 1.0) : Math.min(0.5, e * 0.6)
      sctx.fillStyle = `rgba(${col},${a.toFixed(3)})`
      sctx.fillRect(x * cell, h - (y + 1) * cell, cell - 1.5 * dpr, cell - 1.5 * dpr)
    }
  }
  // 16 kHz cutoff guide across the whole width
  const cy = h - CUT * h
  sctx.fillStyle = `rgba(${spectroColors.line},0.35)`
  for (let x = 0; x < w; x += 10 * dpr) sctx.fillRect(x, cy, 5 * dpr, Math.max(1, dpr))
  // divider
  sctx.fillStyle = `rgba(${spectroColors.line},0.9)`
  sctx.fillRect(divX - dpr, 0, 2 * dpr, h)
  sctx.beginPath()
  sctx.arc(divX, h / 2, 14 * dpr, 0, Math.PI * 2)
  sctx.fillStyle = `rgba(${spectroColors.line},1)`
  sctx.fill()
  sctx.strokeStyle = "rgba(0,0,0,.75)"
  sctx.lineWidth = 2 * dpr
  sctx.beginPath()
  sctx.moveTo(divX - 4 * dpr, h / 2 - 5 * dpr); sctx.lineTo(divX - 8 * dpr, h / 2); sctx.lineTo(divX - 4 * dpr, h / 2 + 5 * dpr)
  sctx.moveTo(divX + 4 * dpr, h / 2 - 5 * dpr); sctx.lineTo(divX + 8 * dpr, h / 2); sctx.lineTo(divX + 4 * dpr, h / 2 + 5 * dpr)
  sctx.stroke()
  // tags sit on dark pills so they stay legible over bright cells
  sctx.font = `${11 * dpr}px "Geist Mono", ui-monospace, monospace`
  sctx.textBaseline = "middle"
  const tag = (text, x, y, right, rgb) => {
    const tw = sctx.measureText(text).width
    const pw = tw + 16 * dpr
    const ph = 22 * dpr
    const px = right ? x - pw : x
    sctx.fillStyle = "rgba(0,0,0,0.78)"
    sctx.fillRect(px, y, pw, ph)
    sctx.fillStyle = `rgba(${rgb},1)`
    sctx.textAlign = "left"
    sctx.fillText(text, px + 8 * dpr, y + ph / 2)
  }
  if (divX > 150 * dpr) tag("MP3 · ORIGINAL", 10 * dpr, 10 * dpr, false, spectroColors.lossy)
  if (w - divX > 190 * dpr) tag("FLAC · ENHANCED", w - 10 * dpr, 10 * dpr, true, spectroColors.rebuilt)
  if (w - divX > 250 * dpr) tag("+ 16–22 kHz REBUILT", Math.max(divX + 10 * dpr, w - 230 * dpr), cy + 8 * dpr, false, spectroColors.rebuilt)
  sctx.textBaseline = "alphabetic"
  const full = split > 0.97
  cvs.setAttribute("aria-valuenow", String(Math.round(split * 100)))
  cvs.setAttribute("aria-valuetext", split < 0.03 ? "Original MP3" : full ? "Enhanced FLAC" : `Enhanced FLAC from ${Math.round(split * 100)} percent across`)
  khzEl.textContent = split < 0.03 ? "16.0 kHz" : "22.0 kHz"
  stateEl.textContent = splitManual === null && split < 0.03 ? "Original MP3 · nothing above 16 kHz" : full ? "Enhanced FLAC · full range" : "Drag or scroll · original vs enhanced"
}

function splitFromEvent(e) {
  const r = cvs.getBoundingClientRect()
  splitManual = clamp((e.clientX - r.left) / r.width, 0.02, 0.98)
  drawSpectro()
}
if (cvs) {
  cvs.style.touchAction = "pan-y"
  cvs.style.cursor = "ew-resize"
  cvs.addEventListener("pointerdown", (e) => {
    dragging = true
    cvs.setPointerCapture(e.pointerId)
    splitFromEvent(e)
  })
  cvs.addEventListener("pointermove", (e) => dragging && splitFromEvent(e))
  const end = () => (dragging = false)
  cvs.addEventListener("pointerup", end)
  cvs.addEventListener("pointercancel", end)
  cvs.addEventListener("dblclick", () => {
    splitManual = null
    drawSpectro()
  })
  // arrow keys move the divider, Home/End jump to either end, Escape hands it back to scrolling
  cvs.addEventListener("keydown", (e) => {
    const cur = splitManual ?? clamp((innerHeight - cvs.getBoundingClientRect().top - cvs.clientHeight * 0.5) / innerHeight)
    const to = { ArrowRight: cur + 0.05, ArrowUp: cur + 0.05, ArrowLeft: cur - 0.05, ArrowDown: cur - 0.05, PageUp: cur + 0.2, PageDown: cur - 0.2, Home: 0.02, End: 0.98 }[e.key]
    if (e.key === "Escape") splitManual = null
    else if (to === undefined) return
    else splitManual = clamp(to, 0.02, 0.98)
    e.preventDefault()
    drawSpectro()
  })
}

readSpectroColors()
measure()
sy = scrollY
update()
document.fonts?.ready.then(() => {
  measure()
  update()
})
addEventListener("load", () => {
  measure()
  kick()
})
// lazy screenshots can still nudge the layout; keep the section positions honest
let remeasure = 0
document.addEventListener(
  "load",
  (e) => {
    if (e.target.tagName !== "IMG" || remeasure) return
    remeasure = requestAnimationFrame(() => {
      remeasure = 0
      measure()
      kick()
    })
  },
  true,
)

// ---------- Native engine: the same two songs through each player ----------
// One shared time scale. The standard player loads song two after song one ends, so a gap opens
// and it finishes later; the engine already has it queued, so it joins and finishes first.
;(() => {
  const wrap = document.querySelector("[data-gap]")
  if (!wrap) return
  const lanes = [...wrap.querySelectorAll("canvas[data-lane]")]
  const note = wrap.querySelector("[data-gap-note]")
  const ONE = 3.2, GAP = 0.6, TWO = 3.2, END = ONE + GAP + TWO, HOLD = 1.4
  const NOTES = {
    start: note ? note.textContent.trim() : "",
    one: "Song one is playing.",
    gap: "Standard player: loading song two. Native engine: already playing it.",
    two: "Song two is playing.",
    done: "The engine finished first. The standard player is still catching up.",
  }
  let colors = null
  let colorsAt = -1e9
  const readColors = (now) => {
    if (colors && now - colorsAt < 400) return colors
    const cs = getComputedStyle(root)
    const v = (n) => cs.getPropertyValue(n).trim()
    colors = { on: v("--text-primary"), off: v("--border-strong"), seam: v("--text-tertiary"), mono: v("--font-mono") }
    colorsAt = now
    return colors
  }
  // A made-up but steady waveform: loud in the middle of a song, softer at the ends.
  const amp = (seed, u) => {
    const env = Math.pow(Math.sin(Math.PI * clamp(u)), 0.35)
    const wob = Math.abs(Math.sin(u * 53 + seed) * Math.cos(u * 23 + seed * 1.7))
    return clamp(0.16 + 0.84 * env * (0.4 + 0.6 * wob))
  }
  const fit = (c) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr)
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    return dpr
  }
  function draw(c, kind, t, now) {
    const dpr = fit(c)
    const ctx = c.getContext("2d")
    const W = c.clientWidth, H = c.clientHeight, col = readColors(now)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const x = (s) => (s / END) * W
    const web = kind === "web"
    const songs = web
      ? [{ s: 0, e: ONE, seed: 1 }, { s: ONE + GAP, e: END, seed: 2.7 }]
      : [{ s: 0, e: ONE, seed: 1 }, { s: ONE, e: ONE + TWO, seed: 2.7 }]
    const finish = web ? END : ONE + TWO
    const head = x(Math.min(t, finish))
    for (const song of songs) {
      const x0 = x(song.s), x1 = x(song.e) - 2
      for (let bx = x0; bx < x1; bx += 4) {
        const h = Math.max(3, amp(song.seed, (bx - x0) / (x1 - x0)) * H * 0.82)
        ctx.fillStyle = bx < head ? col.on : col.off
        ctx.fillRect(bx, (H - h) / 2, 2, h)
      }
    }
    if (web) {
      // the silence between the songs
      ctx.strokeStyle = col.seam
      ctx.setLineDash([3, 4])
      ctx.beginPath(); ctx.moveTo(x(ONE) + 2, H / 2); ctx.lineTo(x(ONE + GAP) - 2, H / 2); ctx.stroke()
      ctx.setLineDash([])
    } else {
      // where the two songs join
      ctx.globalAlpha = t >= ONE ? 1 : 0.35
      ctx.fillStyle = col.seam
      ctx.fillRect(x(ONE) - 1, H * 0.08, 1, H * 0.84)
      ctx.globalAlpha = 1
    }
    if (t < finish + 0.02) {
      ctx.fillStyle = col.on
      ctx.fillRect(head - 0.5, 0, 1.5, H)
    }
  }
  const noteFor = (t) => (t < ONE ? NOTES.one : t < ONE + GAP ? NOTES.gap : t < ONE + TWO ? NOTES.two : NOTES.done)
  let shown = ""
  const paint = (t, now) => {
    lanes.forEach((c) => draw(c, c.dataset.lane, t, now))
    const text = noteFor(t)
    if (note && text !== shown) { shown = text; note.textContent = text }
  }

  if (reduce || !("IntersectionObserver" in window)) {
    // Still frame: right where the standard player has a gap and the engine does not.
    const still = () => paint(ONE + GAP * 0.5, 0)
    still()
    window.addEventListener("resize", still)
    return
  }
  let raf = 0, t0 = 0
  const frame = (now) => {
    const t = ((now - t0) / 1000) % (END + HOLD)
    paint(t, now)
    raf = requestAnimationFrame(frame)
  }
  new IntersectionObserver(
    (es) => {
      if (es[0].isIntersecting) {
        if (!raf) { t0 = performance.now(); raf = requestAnimationFrame(frame) }
      } else if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    },
    { threshold: 0.35 },
  ).observe(wrap)
  window.addEventListener("resize", () => { if (!raf) paint(ONE + GAP * 0.5, performance.now()) })
})()

// ---------- Footer spectrogram: MP3 cut-off vs reconstructed FLAC ----------
// Plain 2D canvas on purpose: the page-wide background already owns the one GL context.
;(function () {
  const footer = document.getElementById("site-footer")
  const canvas = document.getElementById("footer-spectro")
  if (!footer || !canvas) return
  const ctx = canvas.getContext("2d")
  const CELL = 7
  const CUTOFF = 0.55
  const sstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)
  }
  const fract = (x) => x - Math.floor(x)
  const hash = (x, y) => {
    let px = fract(x * 123.34)
    let py = fract(y * 456.21)
    const d = px * (px + 45.32) + py * (py + 45.32)
    px += d
    py += d
    return fract(px * py)
  }
  const noise = (x) => {
    const i = Math.floor(x)
    let f = x - i
    f = f * f * (3 - 2 * f)
    return lerp(hash(i, 3), hash(i + 1, 3), f)
  }

  let W = 0
  let H = 0
  let dpr = 1
  const size = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    W = canvas.clientWidth
    H = canvas.clientHeight
    canvas.width = Math.max(2, Math.round(W * dpr))
    canvas.height = Math.max(2, Math.round(H * dpr))
  }
  size()

  // sweep drifts on its own and follows the pointer while it is over the footer
  let sweep = 0.5
  let target = null
  let last = 0
  let visible = false
  let raf = 0
  footer.addEventListener("pointermove", (e) => {
    const r = footer.getBoundingClientRect()
    target = clamp((e.clientX - r.left) / r.width, 0.06, 0.94)
  })
  footer.addEventListener("pointerleave", () => (target = null))

  function draw(ms) {
    last = ms
    const t = reduce ? 3 : ms / 1000
    const goal = target != null ? target : 0.5 + 0.38 * Math.sin(t * 0.22)
    sweep = reduce ? 0.5 : sweep + (goal - sweep) * 0.06
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const cols = Math.floor(W / CELL)
    const rows = Math.floor(H / CELL)
    if (cols < 2 || rows < 2) return
    const cw = W / cols
    const ch = H / rows
    const shift = t * 7
    const base = Math.floor(shift)
    // cells are batched by brightness (5 steps), one fill per step
    const STEPS = 5
    const lossy = Array.from({ length: STEPS }, () => new Path2D())
    const rebuilt = Array.from({ length: STEPS }, () => new Path2D())
    for (let c = 0; c <= cols + 1; c++) {
      const k = base + c
      const x = (k - shift) * cw
      if (x < -cw || x > W) continue
      const level = 0.35 + 0.65 * noise(k * 0.11)
      const f0 = 0.06 + 0.05 * noise(k * 0.04)
      const right = (x + cw / 2) / W >= sweep
      const airN = 0.5 + 0.6 * noise(k * 0.09 + 9)
      for (let j = 0; j < rows; j++) {
        const fy = j / rows
        const env = Math.pow(1 - fy, 1.7) * level
        let ridge = 0
        for (let n = 1; n < 9; n++) ridge += sstep(0.022, 0, Math.abs(fy - f0 * n * 1.55)) / n * 1.6
        const e = clamp(env * (0.25 + 0.9 * hash(k, fy * 91)) + ridge * level)
        const above = sstep(CUTOFF - 0.01, CUTOFF + 0.01, fy)
        const air = hash(k * 1.7, fy * 57) * (1 - (fy - CUTOFF) * 1.5) * airN
        const e2 = lerp(e, Math.max(e, air * 0.95), above)
        const lit = e2 * (1 - above * (right ? 0 : 1))
        const a = lit * 0.85
        if (a < 0.14) continue
        const step = Math.min(STEPS - 1, Math.floor((a / 0.85) * STEPS))
        const set = above * (right ? 1 : 0) > 0.5 ? rebuilt : lossy
        set[step].rect(x + 1, H - (j + 1) * ch + 1, cw - 2, ch - 2)
      }
    }
    // lossy band and restored highs use the same two colors as the Enhance chart
    for (let i = 0; i < STEPS; i++) {
      const level = (i + 1) / STEPS
      ctx.fillStyle = `rgba(${spectroColors.lossy},${(0.08 + level * 0.5).toFixed(2)})`
      ctx.fill(lossy[i])
      ctx.fillStyle = `rgba(${spectroColors.rebuilt},${(0.2 + level * 0.7).toFixed(2)})`
      ctx.fill(rebuilt[i])
    }
    // sweep line
    ctx.fillStyle = `rgba(${spectroColors.line},0.85)`
    ctx.fillRect(sweep * W - 1, 0, 2, H)
  }

  new ResizeObserver(() => {
    size()
    draw(last)
  }).observe(canvas)
  // 30 fps is plenty for a drifting background
  let prev = 0
  const frame = (ms) => {
    raf = 0
    if (!visible) return
    if (ms - prev >= 33) {
      prev = ms
      draw(ms)
    }
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting
    if (visible) {
      canvas.parentElement.classList.add("ready")
      if (!raf) raf = requestAnimationFrame(frame)
    }
  }).observe(footer)
})()
