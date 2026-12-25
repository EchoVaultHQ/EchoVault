// The wait for the live demo: dots drift in from every side, form the EchoVault mark (two rings) in the
// theme's colours, then burst outward to uncover the live app. It never imitates the app: that reflows
// with window size and time of day. Returns ready(), to be called once the demo has painted.
function demoLoader(host) {
  const box = document.createElement("div")
  box.className = "h-loader"
  box.setAttribute("role", "status")
  box.innerHTML = '<canvas aria-hidden="true"></canvas><p>Starting the live app</p>'
  host.append(box)

  let done = false
  const finish = () => {
    done = true
    box.classList.add("is-gone")
    setTimeout(() => box.remove(), 700)
  }
  // a demo that never reports in must not hide behind the animation
  const giveUp = setTimeout(finish, 15000)
  const still = () => () => { clearTimeout(giveUp); finish() }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return still()

  const canvas = box.querySelector("canvas")
  const ctx = canvas.getContext("2d")
  if (!ctx) return still()
  // ponytail: one canvas pixel per CSS pixel; a sharper canvas quadruples the work for dots that are moving anyway
  const W = (canvas.width = host.clientWidth)
  const H = (canvas.height = host.clientHeight)
  const frame = ctx.createImageData(W, H)
  const buf = new Uint32Array(frame.data.buffer)

  // background, outer ring and the dimmer inner ring, re-read if the theme is switched while waiting
  let theme, back, inks
  const paint = () => {
    const css = getComputedStyle(document.documentElement)
    const hex = (name) => parseInt(css.getPropertyValue(name).trim().slice(1), 16)
    const bg = hex("--surface-0"), ink = hex("--accent")
    const pack = (t) => {
      const c = (s) => Math.round(((bg >> s) & 255) * (1 - t) + ((ink >> s) & 255) * t)
      return (255 << 24) | (c(0) << 16) | (c(8) << 8) | c(16)
    }
    back = pack(0)
    inks = [pack(1), pack(0.65)]
  }

  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.3
  // the app icon's proportions, as fractions of the outer radius: [radius, stroke]
  const rings = [[1, 0.11], [0.57, 0.16]]
  const dots = []
  const total = 14000
  const outerShare = (rings[0][0] * rings[0][1]) / (rings[0][0] * rings[0][1] + rings[1][0] * rings[1][1])
  for (let i = 0; i < total; i++) {
    const ring = i < total * outerShare ? 0 : 1
    const [radius, stroke] = rings[ring]
    const from = Math.random() * Math.PI * 2
    const far = Math.max(W, H) * (0.6 + Math.random() * 0.5)
    dots.push({
      ring,
      sx: cx + Math.cos(from) * far, sy: cy + Math.sin(from) * far,
      a: Math.random() * Math.PI * 2,
      r: radius + (Math.random() - 0.5) * stroke,
      lift: Math.random(), delay: Math.random(),
    })
  }

  const ease = (t) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 4)

  let start = 0, landing = 0, raf = 0, wantsLanding = false
  const draw = (now) => {
    start ||= now
    const t = (now - start) / 1000
    if (wantsLanding && !landing && t > 2.2) landing = now
    const l = landing ? (now - landing) / 1000 : 0
    if (theme !== document.documentElement.dataset.theme) {
      theme = document.documentElement.dataset.theme
      paint()
    }
    buf.fill(back)
    // an echo travels from the inner ring to the outer one
    const pulse = [1 + 0.035 * Math.sin(t * 3.2 - 1.4), 1 + 0.035 * Math.sin(t * 3.2)]
    for (const d of dots) {
      const arrive = ease((t - d.delay * 0.7) / 1.3)
      const spin = d.a + t * (d.ring ? -0.5 : 0.3) // the rings counter-turn
      let radius = d.r * pulse[d.ring]
      if (landing) radius *= 1 + 5 * Math.pow(Math.min(l / 0.9, 1), 2) * (0.5 + d.lift) // the burst
      const ix = (d.sx + (cx + Math.cos(spin) * radius * R - d.sx) * arrive) | 0
      const iy = (d.sy + (cy + Math.sin(spin) * radius * R - d.sy) * arrive) | 0
      if (ix < 0 || iy < 0 || ix >= W - 1 || iy >= H - 1) continue
      const at = iy * W + ix, color = inks[d.ring]
      buf[at] = buf[at + 1] = buf[at + W] = buf[at + W + 1] = color
    }
    ctx.putImageData(frame, 0, 0)
    if (landing) box.classList.add("is-landing")
    if (l > 0.25 && !done) finish()
    if (box.isConnected) raf = requestAnimationFrame(draw)
  }

  // only spend frames while the window is on screen
  const seen = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(raf)
    if (!box.isConnected) return seen.disconnect()
    if (entry.isIntersecting) raf = requestAnimationFrame(draw)
    else if (wantsLanding) finish()
  })
  seen.observe(box)

  return () => {
    clearTimeout(giveUp)
    wantsLanding = true
  }
}
