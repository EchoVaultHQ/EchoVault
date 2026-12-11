lucide.createIcons()

// Mobile nav toggle
const navToggle = document.querySelector(".nav-toggle")
const navLinks = document.querySelector(".nav-links")

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("open")
    navToggle.setAttribute("aria-expanded", String(isOpen))
  })

  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      navLinks.classList.remove("open")
      navToggle.setAttribute("aria-expanded", "false")
    })
  })
}

// Copy CLI install command
document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const text = btn.dataset.copy
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const textarea = document.createElement("textarea")
      textarea.value = text
      textarea.style.position = "fixed"
      textarea.style.opacity = "0"
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand("copy")
      document.body.removeChild(textarea)
    }

    btn.classList.add("copied")
    const originalLabel = btn.getAttribute("aria-label")
    btn.setAttribute("aria-label", "Copied!")
    setTimeout(() => {
      btn.classList.remove("copied")
      btn.setAttribute("aria-label", originalLabel)
    }, 1500)
  })
})

// Screenshot Lightbox
const lightbox = document.getElementById("lightbox")
const lightboxImg = document.getElementById("lightbox-img")
const closeBtn = document.querySelector(".lightbox-close")

document.querySelectorAll(".row-shot img").forEach((img) => {
  img.addEventListener("click", () => {
    lightboxImg.src = img.src
    lightbox.classList.remove("hidden")
  })
})

// Close on X click
closeBtn.addEventListener("click", () => {
  lightbox.classList.add("hidden")
})

// Close on outside click
lightbox.addEventListener("click", (e) => {
  if (e.target === lightbox) {
    lightbox.classList.add("hidden")
  }
})

// Close on ESC key
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    lightbox.classList.add("hidden")
  }
})

// ---- Hero spectrogram background ----
;(function () {
  const canvas = document.getElementById("spectrum")
  const toggle = document.getElementById("motion-toggle")
  if (!canvas) return
  const ctx = canvas.getContext("2d")
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
  const CELL = 7
  let w = 0, h = 0, cols = 0, rows = 0, raf = 0, t = 0
  let paused = reduce.matches
  let visible = true

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = canvas.clientWidth
    h = canvas.clientHeight
    canvas.width = w * dpr
    canvas.height = h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    cols = Math.ceil(w / CELL)
    rows = Math.ceil(h / CELL)
    draw()
  }

  // Smooth pseudo-noise from layered sines, cheap and deterministic
  function energy(x, y, time) {
    const fy = y / rows // 0 top (high freq) -> 1 bottom (low freq)
    const beat = 0.55 + 0.45 * Math.sin(x * 0.045 - time * 1.4)
    const band = Math.sin(x * 0.11 + y * 0.35 - time * 0.9) * Math.sin(x * 0.021 + y * 0.12 + time * 0.4)
    const body = Math.pow(Math.max(0, 1 - Math.abs(fy - 0.38) * 2.1), 1.6)
    return Math.max(0, (0.5 + 0.5 * band) * beat * body)
  }

  function draw() {
    ctx.clearRect(0, 0, w, h)
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < rows; y++) {
        const e = energy(x, y, t)
        if (e < 0.08) continue
        const hue = 190 + e * 30 // cyan to indigo
        ctx.fillStyle = "hsla(" + hue + ",85%," + (38 + e * 30) + "%," + Math.min(0.4, e * 0.45) + ")"
        const s = CELL - 2
        ctx.fillRect(x * CELL, y * CELL, s, s)
      }
    }
  }

  function loop() {
    if (!paused && visible) {
      t += 0.012
      draw()
    }
    raf = requestAnimationFrame(loop)
  }

  function setPaused(p) {
    paused = p
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(p))
      toggle.innerHTML =
        '<i data-lucide="' + (p ? "play" : "pause") + '"></i><span>' + (p ? "Play animation" : "Pause animation") + "</span>"
      lucide.createIcons()
    }
  }

  if (toggle) toggle.addEventListener("click", () => setPaused(!paused))
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((e) => { visible = e[0].isIntersecting }).observe(canvas)
  }
  window.addEventListener("resize", resize)
  resize()
  setPaused(paused)
  loop()
})()

// ---- Highlight the visitor's OS in the install section ----
;(function () {
  const ua = navigator.userAgent
  const os = /Windows/i.test(ua) ? "windows" : /Mac/i.test(ua) ? "mac" : /Linux|X11/i.test(ua) ? "linux" : null
  if (!os) return
  const link = document.querySelector('[data-os="' + os + '"]')
  if (link) link.classList.add("is-detected")
  const names = { windows: "Windows", mac: "macOS", linux: "Linux" }
  const cta = document.querySelector("[data-os-cta]")
  if (cta) cta.textContent = "Download for " + names[os]
})()

// ---- Scroll-scrubbed story ----
;(function () {
  const runway = document.querySelector("[data-story-runway]")
  if (!runway || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  runway.classList.add("is-live")
  const title = runway.querySelector("[data-story-title]")
  const beats = [...runway.querySelectorAll("[data-beat]")]
  const objs = [...runway.querySelectorAll("[data-story-object]")].map((el) => ({
    el, x: +el.dataset.x, y: +el.dataset.y, s: +el.dataset.s, e: +el.dataset.e,
  }))
  const mark = runway.querySelector("[data-story-closing]")
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
  const ease = (t) => 1 - Math.pow(1 - t, 3)
  // Window [a,b] with soft fade in over `fi` and out over `fo`
  const pulse = (p, a, b, fi, fo) => clamp((p - a) / fi) * clamp((b - p) / fo)
  let ticking = false

  function update() {
    ticking = false
    const rect = runway.getBoundingClientRect()
    const span = runway.offsetHeight - window.innerHeight
    const p = clamp(-rect.top / span)
    runway.style.setProperty("--p", p.toFixed(3))

    // Title: blurs in, then lifts away before the closing mark
    const tIn = clamp(p / 0.06)
    const tOut = clamp((p - 0.84) / 0.08)
    title.style.opacity = (tIn * (1 - tOut)).toFixed(3)
    title.style.filter = "blur(" + ((1 - tIn) * 12 + tOut * 10).toFixed(1) + "px)"
    title.style.transform = "translateY(" + ((1 - tIn) * 14 - tOut * 24).toFixed(1) + "px)"

    // Beats: three equal slots between 6% and 84%
    const start = 0.06, end = 0.84, slot = (end - start) / beats.length
    beats.forEach((b, i) => {
      const a = start + i * slot
      const v = pulse(p, a, a + slot, 0.04, 0.04)
      b.style.opacity = v.toFixed(3)
      b.style.filter = "blur(" + ((1 - v) * 8).toFixed(1) + "px)"
      b.style.transform = "translateY(" + ((1 - v) * 12).toFixed(1) + "px)"
    })

    // Screens fly toward the viewer
    objs.forEach((o) => {
      const q = clamp((p - o.s) / (o.e - o.s))
      const scale = 0.08 + Math.pow(q, 2.1) * 1.55
      const op = clamp(q / 0.15) * clamp((1 - q) / 0.3) * 0.62
      const spread = 0.35 + ease(q) * 1.15
      o.el.style.opacity = op.toFixed(3)
      o.el.style.transform =
        "translate(" + (o.x * spread).toFixed(2) + "vw," + (o.y * spread).toFixed(2) + "svh) scale(" + scale.toFixed(3) + ")"
    })

    // Closing mark
    const m = clamp((p - 0.9) / 0.08)
    mark.style.opacity = m.toFixed(3)
    mark.style.transform = "translate(-50%, -50%) scale(" + (0.85 + m * 0.15).toFixed(3) + ")"
  }

  function onScroll() {
    if (!ticking) {
      ticking = true
      requestAnimationFrame(update)
    }
  }
  window.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("resize", onScroll)
  update()
})()
