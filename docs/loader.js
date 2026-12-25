// The wait for the live demo: the recordings' "sound" drifts in from every side, turns like a record
// with a level meter for a rim, then flies into place as the app's home screen and hands over to the
// real one. Returns ready(), to be called once the demo has painted.
function demoLoader(host, shot) {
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
  const rgb = (r, g, b) => (255 << 24) | (b << 16) | (g << 8) | r
  // Apple Music, YouTube Music, Jellyfin, Navidrome, and your own files
  const sources = [rgb(250, 60, 80), rgb(255, 40, 40), rgb(170, 92, 195), rgb(40, 140, 255), rgb(237, 237, 237)]

  const STEP = Math.max(4, Math.round(Math.sqrt((W * H) / 36000)))
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.3
  const dots = []
  for (let y = 0; y < H; y += STEP)
    for (let x = 0; x < W; x += STEP) {
      const s = Math.floor(Math.random() * sources.length)
      const from = (s / sources.length) * Math.PI * 2 + (Math.random() - 0.5) * 0.7
      const far = Math.max(W, H) * (0.6 + Math.random() * 0.5)
      const rim = Math.random() < 0.3
      dots.push({
        tx: x, ty: y, target: 0, tint: sources[s], rim,
        sx: cx + Math.cos(from) * far, sy: cy + Math.sin(from) * far,
        a: Math.random() * Math.PI * 2,
        r: rim ? 1.06 : 0.22 + 0.74 * Math.sqrt(Math.random()), // the disc, or its meter rim
        lift: Math.random(), delay: Math.random(),
      })
    }

  // colour each dot from the screenshot it will become (same-origin, so the canvas stays readable)
  const image = new Image()
  image.src = shot
  let painted = false
  image.decode().then(() => {
    shotLayer.width = W
    shotLayer.height = H
    const o = shotLayer.getContext("2d", { willReadFrequently: true })
    const k = Math.max(W / image.width, H / image.height) // object-fit: cover, pinned to the top
    o.drawImage(image, (W - image.width * k) / 2, 0, image.width * k, image.height * k)
    const px = new Uint32Array(o.getImageData(0, 0, W, H).data.buffer)
    const half = STEP >> 1 // the colour from the middle of the square it will cover
    for (const d of dots) d.target = px[Math.min(d.ty + half, H - 1) * W + Math.min(d.tx + half, W - 1)]
    painted = true
  }).catch(() => {}) // no screenshot: the record just fades out

  const ease = (t) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 4)
  // both ends and the middle of each channel, with no allocation per dot
  const mix = (a, b, t) => {
    const k = (t * 256) | 0, j = 256 - k
    const rb = (((a & 0xff00ff) * j + (b & 0xff00ff) * k) >>> 8) & 0xff00ff
    const g = (((a & 0x00ff00) * j + (b & 0x00ff00) * k) >>> 8) & 0x00ff00
    return 0xff000000 | rb | g
  }
  const glide = (t) => {
    const c = Math.min(Math.max(t, 0), 1)
    return c * c * c * (c * (c * 6 - 15) + 10) // smootherstep: no jerk leaving, no long crawl arriving
  }
  const shotLayer = document.createElement("canvas")

  let start = 0, landing = 0, raf = 0, wantsLanding = false
  const draw = (now) => {
    start ||= now
    const t = (now - start) / 1000
    if (wantsLanding && !landing && t > 2.2 && painted) landing = now
    const l = landing ? (now - landing) / 1000 : 0
    buf.fill(rgb(0, 0, 0))
    for (const d of dots) {
      const arrive = ease((t - d.delay * 0.7) / 1.3)
      const spin = d.a + t * (d.rim ? 0.25 : 1.25 - d.r * 0.7) // inner grooves turn faster
      let radius = d.r
      if (d.rim) {
        // the rim moves like a level meter: 48 bars around the record
        const bar = Math.floor(((d.a / (Math.PI * 2)) * 48) % 48)
        const level = Math.abs(Math.sin(bar * 1.7 + t * 3.1) * Math.sin(bar * 0.53 - t * 2.3))
        radius += d.lift * level * 0.55
      }
      let x = d.sx + (cx + Math.cos(spin) * radius * R - d.sx) * arrive
      let y = d.sy + (cy + Math.sin(spin) * radius * R - d.sy) * arrive
      let color = d.tint
      let size = 2
      if (landing) {
        // left to right, like a scan
        const p = glide((l - (d.tx / W) * 0.4 - d.delay * 0.15) / 1.05)
        x += (d.tx - x) * p
        y += (d.ty - y) * p - Math.sin(p * Math.PI) * d.lift * 60
        color = mix(d.tint, d.target, p)
        size = 2 + Math.round((STEP - 2) * p * p) // grows as it lands, no pop
      }
      const ix = x | 0, iy = y | 0
      if (ix < 0 || iy < 0 || ix >= W || iy >= H) continue
      const w = Math.min(size, W - ix), h = Math.min(size, H - iy)
      for (let row = 0; row < h; row++) buf.fill(color, (iy + row) * W + ix, (iy + row) * W + ix + w)
    }
    ctx.putImageData(frame, 0, 0)
    // the sharp picture develops over the dots, so the live app has nothing to jump from
    const sharp = glide((l - 1.05) / 0.7)
    if (sharp) {
      ctx.globalAlpha = sharp
      ctx.drawImage(shotLayer, 0, 0)
      ctx.globalAlpha = 1
    }
    if (landing) box.classList.add("is-landing")
    if (l > 1.8 && !done) finish()
    if (!done) raf = requestAnimationFrame(draw)
  }

  // only spend frames while the window is on screen
  const seen = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(raf)
    if (done) return seen.disconnect()
    if (entry.isIntersecting) raf = requestAnimationFrame(draw)
    else if (wantsLanding) finish()
  })
  seen.observe(box)

  return () => {
    clearTimeout(giveUp)
    wantsLanding = true
    // the screenshot itself must not hold the demo back
    setTimeout(() => done || landing || finish(), 4000)
  }
}
