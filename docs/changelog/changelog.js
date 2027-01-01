// Mobile nav toggle and a release rail that follows the reader. Everything else on the page is static HTML.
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

const railLinks = new Map([...document.querySelectorAll("[data-rail]")].map((a) => [a.dataset.rail, a]))
const articles = [...document.querySelectorAll(".rel")]
if (railLinks.size && "IntersectionObserver" in window) {
  const rail = document.querySelector(".cl-rail")
  let current = null
  const setCurrent = (id) => {
    if (id === current) return
    current = id
    railLinks.forEach((a, key) => {
      const on = key === id
      a.classList.toggle("is-on", on)
      if (on) a.setAttribute("aria-current", "true")
      else a.removeAttribute("aria-current")
    })
    const a = railLinks.get(id)
    // keep the active release's series open so the highlight is never hidden
    const group = a && a.closest("details")
    if (group) group.open = true
    if (a && rail && rail.scrollHeight > rail.clientHeight) {
      const r = a.getBoundingClientRect()
      const box = rail.getBoundingClientRect()
      if (r.top < box.top + 8 || r.bottom > box.bottom - 8) a.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" })
    }
  }
  // the release whose top edge most recently crossed the upper third of the viewport
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) setCurrent(e.target.id)
    },
    { rootMargin: "-20% 0px -70% 0px" },
  )
  articles.forEach((a) => io.observe(a))
  setCurrent(articles[0].id)
}

// the copyright line follows the calendar
document.querySelectorAll("[data-year]").forEach((el) => (el.textContent = String(new Date().getFullYear())))
