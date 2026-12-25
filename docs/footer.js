// Footer finale: "EchoVault" drawn as level-meter bars. A playhead raises them as the footer scrolls in,
// the pointer pushes them, and a click sends a ping that repeats, fading, like an echo.
;(() => {
  const stage = document.querySelector(".wave-stage")
  if (!stage) return
  const canvas = stage.querySelector("canvas")
  const ctx = canvas.getContext("2d")
  const still = matchMedia("(prefers-reduced-motion: reduce)")
  const ECHOES = [1, 0.55, 0.3, 0.16] // strength of each repeat
  let W = 0, H = 0, floor = 0, pitch = 0
  let cols = [] // one per bar column: { x, segs: [[top, bottom]], s, v }
  let pings = [], pointer = null, start = 0, last = 0, raf = 0, visible = false, nextPing = 0, color = {}

  const readColors = () => {
    const css = getComputedStyle(document.documentElement)
    for (const k of ["text-primary", "accent", "meter-low", "meter-mid", "meter-peak"])
      color[k] = css.getPropertyValue("--" + k).trim()
  }

  // Render the word off screen, then keep the vertical runs of ink in each column
  const build = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    W = canvas.clientWidth
    H = canvas.clientHeight
    if (!W || !H) return
    canvas.width = W * dpr
    canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const off = document.createElement("canvas")
    off.width = W
    off.height = H
    const o = off.getContext("2d", { willReadFrequently: true })
    const font = (px) => `700 ${px}px Geist, system-ui, sans-serif`
    o.font = font(100)
    const size = Math.min((100 * W * 0.94) / o.measureText("EchoVault").width, H * 0.95)
    o.font = font(size)
    o.textAlign = "center"
    floor = Math.round(H * 0.76)
    o.fillText("EchoVault", W / 2, floor)
    const ink = o.getImageData(0, 0, W, H).data
    pitch = Math.max(3, Math.round(W / 190))
    cols = []
    for (let x = pitch >> 1; x < W; x += pitch) {
      const segs = []
      let from = -1
      for (let y = 0; y <= floor + 4; y++) {
        const on = ink[(y * W + x) * 4 + 3] > 120
        if (on && from < 0) from = y
        if (!on && from >= 0) { segs.push([from, y]); from = -1 }
      }
      cols.push({ x, segs, s: still.matches ? 1 : 0, v: 0 })
    }
  }

  const ping = (x, now, gain = 1) =>
    ECHOES.forEach((a, i) => pings.push({ x, t: now + i * 260, a: a * gain }))

  const draw = (now) => {
    const dt = Math.min((now - last) / 1000, 0.033)
    last = now
    const t = (now - start) / 1000
    const head = (t / 1.5) * W // the playhead crosses in 1.5s
    ctx.clearRect(0, 0, W, H)
    pings = pings.filter((p) => now - p.t < 2600)
    if (!still.matches && !pointer && now > nextPing) {
      if (nextPing) ping(Math.random() * W, now, 0.6)
      nextPing = now + 4200
    }
    const bar = Math.max(2, pitch * 0.62)

    for (const c of cols) {
      let energy = 0, lift = 0
      if (!still.matches) {
        // spring toward full height once the playhead has passed
        const target = head >= c.x ? 1 : 0
        c.v += (170 * (target - c.s) - 13 * c.v) * dt
        c.s += c.v * dt
        for (const p of pings) {
          const age = (now - p.t) / 1000
          if (age < 0) continue
          const d = (Math.abs(c.x - p.x) - age * W * 0.55) / (pitch * 5)
          energy += Math.exp(-d * d) * p.a * Math.max(0, 1 - age / 2.6)
        }
        if (pointer) {
          const d = (c.x - pointer) / (pitch * 9)
          energy += Math.exp(-d * d) * (0.75 + 0.25 * Math.sin(t * 14 + c.x * 0.21))
        }
        lift = Math.sin(t * 2.1 + c.x * 0.018) * Math.sin(t * 1.3 - c.x * 0.007) * 0.035
        energy = Math.min(energy, 1.3)
      }
      const stretch = Math.max(0, c.s) * (1 + lift + energy * 0.22)
      const hot = energy > 0.75 ? "meter-peak" : energy > 0.42 ? "meter-mid" : "meter-low"
      const nearHead = !still.matches && head < W + 80 && Math.abs(c.x - head) < pitch * 4

      // the floor line: silence before the playhead arrives
      ctx.globalAlpha = 0.28 + Math.min(energy, 0.7)
      ctx.fillStyle = energy > 0.12 ? color[hot] : color.accent
      ctx.fillRect(c.x - bar / 2, floor + 3 - energy * 3, bar, 2 + energy * 3)

      for (const [top, bottom] of c.segs) {
        const y = floor - (floor - top) * stretch
        const h = Math.max(0, (bottom - top) * stretch)
        if (h < 0.5) continue
        const paint = (alpha, fill) => {
          ctx.globalAlpha = alpha
          ctx.fillStyle = fill
          ctx.beginPath()
          ctx.roundRect(c.x - bar / 2, y, bar, h, bar / 2)
          ctx.fill()
          // reflection
          ctx.globalAlpha = alpha * 0.16
          ctx.fillRect(c.x - bar / 2, floor + 8 + (floor - y - h) * 0.45, bar, h * 0.45)
        }
        paint(0.92, color["text-primary"])
        if (energy > 0.12) paint(Math.min(1, energy), color[hot])
        if (nearHead) paint(1 - Math.abs(c.x - head) / (pitch * 4), color["meter-low"])
      }
    }
    ctx.globalAlpha = 1
    if (visible && !still.matches) raf = requestAnimationFrame(draw)
  }

  const play = () => {
    cancelAnimationFrame(raf)
    last = performance.now()
    raf = requestAnimationFrame(draw)
  }
  const restart = () => {
    build()
    readColors()
    pings = []
    nextPing = 0
    start = performance.now()
    play()
  }

  stage.addEventListener("pointermove", (e) => (pointer = e.clientX - canvas.getBoundingClientRect().left))
  stage.addEventListener("pointerleave", () => (pointer = null))
  stage.addEventListener("pointercancel", () => (pointer = null))
  stage.addEventListener("pointerdown", (e) => ping(e.clientX - canvas.getBoundingClientRect().left, performance.now(), 1.2))

  // the intro replays each time the footer comes back; nothing runs while it is off screen
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !visible && entry.intersectionRatio >= 0.3) {
      visible = true
      restart()
    } else if (!entry.isIntersecting) {
      visible = false
      cancelAnimationFrame(raf)
    }
  }, { threshold: [0, 0.3] }).observe(stage)

  const redraw = () => {
    if (!visible) return
    readColors()
    play()
  }
  new MutationObserver(redraw).observe(document.documentElement, { attributeFilter: ["data-theme"] })
  still.addEventListener("change", restart)
  let width = innerWidth
  addEventListener("resize", () => {
    if (innerWidth === width || !visible) return
    width = innerWidth
    build()
    cols.forEach((c) => (c.s = 1))
    play()
  })
  document.fonts.load("700 100px Geist").then(redraw, () => {})
})()
