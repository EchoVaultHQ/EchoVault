// One fixed WebGL background for the whole page, using the app's own shader
// variants (aurora / clouds / rings, see src/frontend/utils/shaders.js). A
// single context, rendered at low resolution and scaled up, so it stays soft
// and cheap. Scroll position drifts the field and cross-fades the variants as
// you move down the page.
;(function () {
  const canvas = document.getElementById("bg-gl")
  if (!canvas) return
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" })
  if (!gl) {
    canvas.remove()
    return
  }

  const VERT = "attribute vec2 a_pos; void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }"
  const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_color;
uniform float u_intensity;
uniform float u_mode;   // 0 aurora, 1 clouds, 2 rings (cross-faded)
uniform float u_scroll; // page scroll in screens

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.02 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}

float aurora(vec2 uv, float asp){
  float t = u_time * 0.04;
  float x = uv.x * asp;
  float sway = fbm(vec2(x * 1.1, t)) - 0.5;
  float b1 = 1.0 - abs(uv.y - (0.62 + sway * 0.5)) * 2.6;
  float b2 = 1.0 - abs(uv.y - (0.40 + (fbm(vec2(x * 0.9 + 7.0, t * 1.3)) - 0.5) * 0.5)) * 3.4;
  float a = smoothstep(0.0, 1.0, b1) * 0.9 + smoothstep(0.0, 1.0, b2) * 0.6;
  return a * (0.55 + 0.45 * fbm(vec2(x * 2.0, uv.y * 2.0 - t * 2.0)));
}
float clouds(vec2 uv, float asp){
  vec2 p = vec2(uv.x * asp, uv.y) * 1.7;
  float t = u_time * 0.05;
  vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
  float f = fbm(p + 2.0 * q + t * 0.5);
  return smoothstep(0.28, 0.9, f) * (0.55 + 0.7 * f);
}
float rings(vec2 uv, float asp){
  vec2 c = vec2(0.5 + 0.08 * sin(u_time * 0.07), 0.55 + 0.06 * cos(u_time * 0.05));
  vec2 p = (uv - c) * vec2(asp, 1.0);
  float d = length(p) + fbm(p * 3.0 + u_time * 0.04) * 0.12;
  float ring = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(d * 13.0 - u_time * 0.35));
  return (ring * 0.85 + 0.12) * exp(-d * 1.5);
}

void main(){
  vec2 uv = gl_FragCoord.xy / u_res;
  float asp = u_res.x / u_res.y;
  uv.y += u_scroll * 0.06; // parallax drift
  float m = clamp(u_mode, 0.0, 2.0);
  float wa = 1.0 - smoothstep(0.0, 1.0, m);
  float wr = smoothstep(1.0, 2.0, m);
  float wc = 1.0 - wa - wr;
  float a = 0.0;
  if (wa > 0.001) a += aurora(uv, asp) * wa;
  if (wc > 0.001) a += clouds(uv, asp) * wc;
  if (wr > 0.001) a += rings(uv, asp) * wr;
  a = clamp(a * u_intensity, 0.0, 1.0);
  float d = (hash(gl_FragCoord.xy + mod(u_time, 64.0)) - 0.5) / 255.0;
  gl_FragColor = vec4(u_color * (0.7 + 0.5 * a) * a + d * a, a);
}`

  function compile(type, src) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    return s
  }
  const U = {}
  // (re)builds the program and buffers; also used after the browser restores a lost context
  function setup() {
    const prog = gl.createProgram()
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG))
    gl.bindAttribLocation(prog, 0, "a_pos")
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    ;["u_res", "u_time", "u_color", "u_intensity", "u_mode", "u_scroll"].forEach((n) => (U[n] = gl.getUniformLocation(prog, n)))
    gl.clearColor(0, 0, 0, 0)
    return true
  }
  if (!setup()) {
    canvas.remove()
    return
  }

  const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
  const paused = (() => { try { return localStorage.getItem("ev-motion") === "off" } catch { return false } })()
  const reduce = { get matches() { return mq.matches || paused } }
  const SCALE = 0.3
  let color = [0.9, 0.9, 0.9]
  let intensity = 0.3
  const state = { mode: 0, scroll: 0 }
  let running = false

  function readTheme() {
    const cs = getComputedStyle(document.documentElement)
    const c = (cs.getPropertyValue("--accent").trim() || "#ededed").replace("#", "")
    const h = c.length === 3 ? c.split("").map((x) => x + x).join("") : c
    color = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    // light themes need a softer wash, dark themes a touch more
    intensity = document.documentElement.dataset.theme === "paper" ? 0.14 : 0.36
  }

  function resize() {
    const w = Math.max(64, Math.round(innerWidth * SCALE))
    const h = Math.max(64, Math.round(innerHeight * SCALE))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
  }

  function draw(t) {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(U.u_res, canvas.width, canvas.height)
    gl.uniform1f(U.u_time, t)
    gl.uniform3f(U.u_color, color[0], color[1], color[2])
    gl.uniform1f(U.u_intensity, intensity)
    gl.uniform1f(U.u_mode, state.mode)
    gl.uniform1f(U.u_scroll, state.scroll)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  // a soft background does not need 60 fps; 30 halves the GPU work
  let last = 0
  function frame(now) {
    if (!running) return
    if (now - last >= 33) {
      last = now
      draw(now / 1000)
    }
    requestAnimationFrame(frame)
  }
  function start() {
    if (running || reduce.matches) return
    running = true
    requestAnimationFrame(frame)
  }
  function stop() {
    running = false
  }

  // page.js drives these
  window.__bg = {
    set(mode, scrollScreens) {
      state.mode = mode
      state.scroll = scrollScreens
      if (reduce.matches) draw(12)
    },
    refresh() {
      readTheme()
      if (reduce.matches) draw(12)
    },
  }

  readTheme()
  resize()
  draw(12)
  canvas.classList.add("ready")
  addEventListener("resize", () => {
    resize()
    if (reduce.matches) draw(12)
  })
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()))
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault()
    stop()
    canvas.classList.remove("ready")
  })
  canvas.addEventListener("webglcontextrestored", () => {
    if (!setup()) return
    draw(12)
    canvas.classList.add("ready")
    start()
  })
  start()
})()
