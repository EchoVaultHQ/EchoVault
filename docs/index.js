const root = document.documentElement
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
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
  navLinks.querySelectorAll("a").forEach((a) =>
    a.addEventListener("click", () => {
      navLinks.classList.remove("open")
      navToggle.setAttribute("aria-expanded", "false")
    }),
  )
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
  // the tour stacks seven shots; only the one on screen is reachable by keyboard
  img.tabIndex = img.hasAttribute("data-shot") && !reduce ? -1 : 0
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
const REPO = "EchoVaultHQ/EchoVault"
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
if (osNow) {
  document.querySelector(`[data-os="${osNow}"]`)?.classList.add("is-detected")
  document.querySelectorAll("[data-os-cta]").forEach((c) => {
    if (c.dataset.osCta !== "short") c.textContent = "Download for " + osNames[osNow]
  })
}

// The Windows and Linux files carry the version in their name, so ask GitHub which
// assets the latest release has and point each button straight at its file. Until that
// answers (or if it fails) every button keeps working as a link to the install section.
async function latestRelease() {
  try {
    const cached = JSON.parse(sessionStorage.getItem("ev-release") || "null")
    if (cached && Date.now() - cached.t < 3600e3) return cached.r
  } catch {}
  // "latest" can be a model-assets release with no installers, so take the newest release that ships the app
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: "application/vnd.github+json" } })
  if (!res.ok) throw new Error(String(res.status))
  const hasApp = (rel) => rel.assets.some((a) => /\.(Setup\.exe|dmg|AppImage)$/i.test(a.name))
  const r = (await res.json()).find((rel) => !rel.draft && hasApp(rel))
  if (!r) throw new Error("no release with installers")
  const slim = { tag: r.tag_name, assets: r.assets.map((a) => ({ name: a.name, size: a.size, url: a.browser_download_url })) }
  try {
    sessionStorage.setItem("ev-release", JSON.stringify({ t: Date.now(), r: slim }))
  } catch {}
  return slim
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
      const link = document.querySelector(`[data-os="${os}"]`)
      if (!link) continue
      link.href = asset.url
      const small = link.querySelector("small")
      if (small) small.textContent += " · " + mb(asset.size)
    }
    const deb = rel.assets.find((a) => /\.deb$/i.test(a.name))
    const debLink = document.querySelector("[data-deb]")
    if (deb && debLink) debLink.href = deb.url
    if (osNow && found[osNow]) document.querySelectorAll("[data-os-cta]").forEach((c) => (c.href = found[osNow].url))
    const meta = document.querySelector("[data-hero-meta]")
    if (meta && osNow && found[osNow]) {
      meta.textContent = `${rel.tag} for ${osNames[osNow]}, ${mb(found[osNow].size)}. Free and open source under the MIT licence.`
    }
    const v = document.querySelector("[data-version]")
    if (v) v.textContent = "Latest: " + rel.tag + "."
  })
  .catch(() => {})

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
const chapters = [...document.querySelectorAll("[data-chapter]")]
const shots = [...document.querySelectorAll("[data-shot]")]
const railBtns = [...document.querySelectorAll("[data-goto]")]
const tourCount = $("[data-tour-count]")
const enhance = $("[data-enhance]")
const spectroCard = $("[data-spectro]")

let sy = scrollY
let vh = innerHeight
let tops = {}
let tourIdx = -1
let spyCur = null
const navAnchors = [...document.querySelectorAll(".nav-links a[href^='#']")]
let ticking = false

function measure() {
  vh = innerHeight
  const abs = (el) => (el ? el.getBoundingClientRect().top + scrollY : 0)
  tops = {
    tour: abs(tour),
    enhance: abs(enhance),
    engine: abs($("[data-engine]")),
    themes: abs($("[data-themes]")),
    about: abs($(".about")),
    install: abs($(".install")),
    tourH: tour ? tour.offsetHeight : 0,
    heroStage: abs($("[data-hero-stage]")),
  }
  scheduleSpectro()
}

// background mode: aurora -> clouds -> rings (enhance, engine) -> clouds -> aurora, tied to sections
function bgMode(y) {
  const c = y + vh * 0.5
  const stops = [
    [0, 0],
    [tops.enhance - vh * 0.4, 0.4],
    [tops.enhance + vh * 0.6, 2],
    [tops.engine - vh * 0.3, 2],
    [tops.tour, 1],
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
    heroStage.style.setProperty("--hr", (16 * (1 - t)).toFixed(2) + "deg")
    heroStage.style.setProperty("--hs", (0.86 + 0.14 * t).toFixed(4))
    heroStage.style.setProperty("--hy", (40 * (1 - t)).toFixed(1) + "px")
  }

  // nav: mark the section in view
  let cur = ""
  for (const id of ["enhance", "engine", "tour", "themes", "about", "install"]) if (y + vh * 0.4 >= tops[id]) cur = id
  if (cur !== spyCur) {
    spyCur = cur
    navAnchors.forEach((a) => (a.hash === "#" + cur ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")))
  }

  if (reduce) return

  // Tour: pinned stage that steps through chapters as you scroll
  if (tour) {
    const span = tops.tourH - vh
    const p = clamp((y - tops.tour) / span)
    const idx = Math.min(chapters.length - 1, Math.floor(p * chapters.length))
    if (idx !== tourIdx) {
      tourIdx = idx
      chapters.forEach((c, i) => {
        c.classList.toggle("is-on", i === idx)
        c.setAttribute("aria-hidden", String(i !== idx))
      })
      shots.forEach((s, i) => {
        s.classList.toggle("is-on", i === idx)
        s.tabIndex = i === idx ? 0 : -1
        s.setAttribute("aria-hidden", String(i !== idx))
      })
      railBtns.forEach((b, i) => {
        b.classList.toggle("is-on", i === idx)
        b.setAttribute("aria-current", String(i === idx))
      })
      tourCount.textContent = `${String(idx + 1).padStart(2, "0")} / ${String(chapters.length).padStart(2, "0")}`
    }
  }

  scheduleSpectro()
}

railBtns.forEach((b, i) =>
  b.addEventListener("click", () => {
    if (reduce) return
    const span = tops.tourH - vh
    scrollTo({ top: tops.tour + ((i + 0.5) / chapters.length) * span, behavior: "smooth" })
  }),
)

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

// ---------- Footer: drifting field, typed tagline ----------
;(function () {
  const footer = document.getElementById("site-footer")
  const field = document.getElementById("footer-field")
  const typed = document.getElementById("footer-typed")
  if (!footer || !field) return
  let visible = false
  new IntersectionObserver(
    (es) => {
      visible = es[0].isIntersecting
      if (visible) {
        field.classList.add("ready")
        startTyping()
      }
    },
    { threshold: 0.12 },
  ).observe(footer)

  let typedOnce = false
  function startTyping() {
    if (typedOnce || !typed) return
    typedOnce = true
    const text = typed.dataset.text || ""
    if (reduce) { typed.textContent = text; return }
    typed.classList.add("typing")
    let i = 0
    const tick = () => {
      typed.textContent = text.slice(0, ++i)
      if (i < text.length) setTimeout(tick, 38)
      else setTimeout(() => typed.classList.remove("typing"), 1600)
    }
    setTimeout(tick, 500)
  }

  const fctx = field.getContext("2d")
  const size = () => {
    // field renders at low res and scales up, so it stays soft and cheap
    field.width = Math.max(2, Math.round(footer.clientWidth / 4)); field.height = Math.max(2, Math.round(footer.clientHeight / 4))
  }
  size()
  new ResizeObserver(() => { size(); if (reduce) { drawField(4) } }).observe(footer)

  // soft blobs: cool silver, warm ember and a faint violet, like the page's own field
  const blobs = [
    { x: 0.08, y: 0.95, r: 0.55, c: "245,240,230", a: 0.34, sx: 0.11, sy: 0.17 },
    { x: 0.5, y: 1.02, r: 0.5, c: "255,150,90", a: 0.26, sx: 0.15, sy: 0.12 },
    { x: 0.92, y: 0.7, r: 0.6, c: "130,110,255", a: 0.3, sx: 0.09, sy: 0.14 },
    { x: 0.3, y: 0.6, r: 0.4, c: "90,170,255", a: 0.12, sx: 0.13, sy: 0.1 },
  ]
  function drawField(t) {
    const w = field.width, h = field.height
    fctx.clearRect(0, 0, w, h)
    fctx.globalCompositeOperation = "lighter"
    blobs.forEach((b, i) => {
      const x = (b.x + Math.sin(t * b.sx + i * 2) * 0.1) * w
      const y = (b.y + Math.cos(t * b.sy + i) * 0.08) * h
      const r = b.r * Math.max(w, h)
      const g = fctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, `rgba(${b.c},${b.a})`)
      g.addColorStop(1, `rgba(${b.c},0)`)
      fctx.fillStyle = g
      fctx.fillRect(0, 0, w, h)
    })
    fctx.globalCompositeOperation = "source-over"
  }

  let raf = 0
  const frame = (ms) => {
    raf = 0
    if (!visible && !reduce) return
    const t = ms / 1000
    drawField(t)
    if (!reduce) raf = requestAnimationFrame(frame)
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame) }
  new IntersectionObserver((es) => { if (es[0].isIntersecting) kick() }).observe(footer)
  if (reduce) { drawField(4) }
})()

// ---------- Footer spectrogram (WebGL): MP3 cut-off vs reconstructed FLAC ----------
;(function () {
  const footer = document.getElementById("site-footer")
  const canvas = document.getElementById("footer-spectro")
  if (!footer || !canvas) return
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" })
  if (!gl) { canvas.parentElement.remove(); return }
  const VERT = "attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }"
  const FRAG = `
precision highp float;
uniform vec2 u_res; uniform float u_time; uniform float u_sweep;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(float x){ float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(vec2(i, 3.0)), hash(vec2(i + 1.0, 3.0)), f); }
void main(){
  vec2 uv = gl_FragCoord.xy / u_res;
  float cols = floor(u_res.x / 7.0);
  float rows = floor(u_res.y / 7.0);
  float cx = floor(uv.x * cols + u_time * 7.0);
  vec2 cell = vec2(fract(uv.x * cols + u_time * 7.0), fract(uv.y * rows));
  float fy = floor(uv.y * rows) / rows;
  // level over time + a few moving harmonic ridges, like a sustained note
  float level = 0.35 + 0.65 * noise(cx * 0.11);
  float env = pow(1.0 - fy, 1.7) * level;
  float f0 = 0.06 + 0.05 * noise(cx * 0.04);
  float ridge = 0.0;
  for (int k = 1; k < 9; k++) {
    float h = f0 * float(k) * 1.55;
    ridge += smoothstep(0.022, 0.0, abs(fy - h)) / float(k) * 1.6;
  }
  float e = clamp(env * (0.25 + 0.9 * hash(vec2(cx, fy * 91.0))) + ridge * level, 0.0, 1.0);
  // the MP3 encoder's low-pass: nothing above the cutoff until the sweep reveals the reconstruction
  float cutoff = 0.55;
  float above = smoothstep(cutoff - 0.01, cutoff + 0.01, fy);
  float isRight = step(u_sweep, uv.x);
  // restored highs: harmonics and air that the MP3 threw away
  float air = hash(vec2(cx * 1.7, fy * 57.0)) * (1.0 - (fy - cutoff) * 1.5) * (0.5 + 0.6 * noise(cx * 0.09 + 9.0));
  float e2 = mix(e, max(e, air * 0.95), above);
  float lit = e2 * (1.0 - above * (1.0 - isRight));
  // LED-style cells
  float bar = smoothstep(0.0, 0.18, cell.x) * smoothstep(1.0, 0.82, cell.x) * smoothstep(0.0, 0.18, cell.y) * smoothstep(1.0, 0.82, cell.y);
  vec3 cool = vec3(0.86, 0.9, 1.0);
  vec3 warm = vec3(1.0, 0.72, 0.45);
  vec3 col = mix(cool, warm, above * isRight);
  float a = lit * bar * 0.85;
  // sweep line
  float d = abs(uv.x - u_sweep) * u_res.x;
  float line = exp(-d * 0.35) * 0.9 + exp(-d * 0.04) * 0.14;
  vec3 lc = vec3(1.0, 0.92, 0.8);
  vec3 outc = col * a + lc * line;
  gl_FragColor = vec4(outc, clamp(max(a, line), 0.0, 1.0));
}`
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s }
  const prog = gl.createProgram()
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.parentElement.remove(); return }
  gl.useProgram(prog)
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const loc = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
  const U = {}; ;["u_res", "u_time", "u_sweep"].forEach((n) => (U[n] = gl.getUniformLocation(prog, n)))
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  const size = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    canvas.width = Math.max(2, Math.round(canvas.clientWidth * dpr)); canvas.height = Math.max(2, Math.round(canvas.clientHeight * dpr))
    gl.viewport(0, 0, canvas.width, canvas.height)
  }
  size()
  new ResizeObserver(() => { size(); draw(last) }).observe(canvas)

  // sweep drifts on its own and follows the pointer while it is over the footer
  let sweep = 0.5, target = null, last = 0, visible = false, raf = 0
  footer.addEventListener("pointermove", (e) => { const r = footer.getBoundingClientRect(); target = clamp((e.clientX - r.left) / r.width, 0.06, 0.94) })
  footer.addEventListener("pointerleave", () => { target = null })
  function draw(ms) {
    last = ms
    const t = ms / 1000
    const goal = target != null ? target : 0.5 + 0.38 * Math.sin(t * 0.22)
    sweep = reduce ? 0.5 : sweep + (goal - sweep) * 0.06
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(U.u_res, canvas.width, canvas.height); gl.uniform1f(U.u_time, reduce ? 3 : t); gl.uniform1f(U.u_sweep, sweep)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  const frame = (ms) => { raf = 0; if (!visible) return; draw(ms); if (!reduce) raf = requestAnimationFrame(frame) }
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting
    if (visible) { canvas.parentElement.classList.add("ready"); if (!raf) raf = requestAnimationFrame(frame) }
  }).observe(footer)
})()
