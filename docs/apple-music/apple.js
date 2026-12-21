// Mobile nav, word-by-word headlines, reveal on scroll, and the hero window settling flat as the page moves.
// Everything else on the page is static HTML.
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
if (reduce) document.documentElement.classList.add("reduce")

const navToggle = document.querySelector(".nav-toggle")
const navLinks = document.querySelector(".nav-links")
if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const open = navLinks.classList.toggle("open")
    navToggle.setAttribute("aria-expanded", String(open))
  })
}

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

// The product window starts tipped back and a little small, and lies flat as the page scrolls past the hero.
const stage = document.querySelector("[data-hero-stage]")
const win = stage && stage.querySelector(".window")
if (win && !reduce) {
  let ticking = false
  const set = () => {
    ticking = false
    const t = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * 0.55)))
    const ease = 1 - Math.pow(1 - t, 3)
    win.style.setProperty("--hr", `${8 * (1 - ease)}deg`)
    win.style.setProperty("--hs", String(0.95 + 0.05 * ease))
    win.style.setProperty("--hy", `${20 * (1 - ease)}px`)
  }
  window.addEventListener("scroll", () => {
    if (!ticking) {
      ticking = true
      requestAnimationFrame(set)
    }
  }, { passive: true })
  set()
} else if (win) {
  win.style.transform = "none"
}
