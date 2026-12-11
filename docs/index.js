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

document.querySelectorAll(".screenshot-gallery img").forEach((img) => {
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

// Scroll-reveal for feature/screenshot cards
const revealEls = document.querySelectorAll(".reveal")

if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible")
          observer.unobserve(entry.target)
        }
      })
    },
    { threshold: 0.15 },
  )

  revealEls.forEach((el) => revealObserver.observe(el))
} else {
  revealEls.forEach((el) => el.classList.add("is-visible"))
}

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
