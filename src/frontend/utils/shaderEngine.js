// A single shared WebGL context for every ShaderBackground in the app.
//
// Creating a context and compiling/linking GLSL is synchronous and, through
// ANGLE on Windows, can take tens to hundreds of ms. Doing that on every page
// mount stalled the main thread mid route-transition (Chromium then paints its
// checkerboard for a frame). So: one context for the whole session, programs
// compiled once and in the background (KHR_parallel_shader_compile when
// present), and each instance just receives a copy of the rendered frame on its
// own cheap 2D canvas. A program that isn't ready yet simply skips the frame.

import { FRAGMENTS, VARIANTS, VERTEX } from "./shaders.js"

let canvas = null
let gl = null
let ext = null
let buf = null
let programs = {} // variant -> { program, loc, ok:null|true|false }
let failed = false

function create() {
  if (failed) return null
  try {
    canvas = document.createElement("canvas")
    gl = canvas.getContext?.("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: "low-power",
    })
  } catch {
    gl = null
  }
  if (!gl) {
    failed = true
    canvas = null
    return null
  }
  ext = gl.getExtension("KHR_parallel_shader_compile")
  buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.clearColor(0, 0, 0, 0)
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault()
    gl = null
    programs = {}
  })
  canvas.addEventListener("webglcontextrestored", () => {
    canvas = null
    ext = null
    buf = null
    programs = {}
    create()
  })
  return gl
}

export function engineSupported() {
  return !!(gl || create())
}

function shader(type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  return s
}

// Starts compiling a variant without waiting for the result.
function start(variant) {
  if (programs[variant] || !(gl || create())) return programs[variant]
  const p = gl.createProgram()
  const vs = shader(gl.VERTEX_SHADER, VERTEX)
  const fs = shader(gl.FRAGMENT_SHADER, FRAGMENTS[variant] || FRAGMENTS.clouds)
  gl.attachShader(p, vs)
  gl.attachShader(p, fs)
  gl.bindAttribLocation(p, 0, "a_pos")
  gl.linkProgram(p)
  programs[variant] = { program: p, vs, fs, loc: null, ok: null }
  return programs[variant]
}

// null = still compiling, false = failed, otherwise the usable entry.
function poll(variant) {
  const entry = programs[variant] || start(variant)
  if (!entry) return false
  if (entry.ok === true) return entry
  if (entry.ok === false) return false
  if (ext && !gl.getProgramParameter(entry.program, ext.COMPLETION_STATUS_KHR)) return null
  if (!gl.getProgramParameter(entry.program, gl.LINK_STATUS)) {
    entry.ok = false
    return false
  }
  entry.loc = {
    res: gl.getUniformLocation(entry.program, "u_res"),
    time: gl.getUniformLocation(entry.program, "u_time"),
    color: gl.getUniformLocation(entry.program, "u_color"),
    intensity: gl.getUniformLocation(entry.program, "u_intensity"),
  }
  entry.ok = true
  return entry
}

// Kick off every variant in the background (call when the app is idle).
export function warmUp() {
  if (!(gl || create())) return
  for (const v of VARIANTS) start(v)
}

/**
 * Render one frame and copy it into `ctx2d` (the instance's own 2D context).
 * Returns true when a frame was drawn, false if the program isn't ready yet.
 */
export function renderTo(ctx2d, variant, w, h, time, color, intensity) {
  if (!(gl || create()) || gl.isContextLost()) return false
  const entry = poll(variant)
  if (!entry) return false
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  gl.viewport(0, 0, w, h)
  gl.useProgram(entry.program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.uniform2f(entry.loc.res, w, h)
  gl.uniform1f(entry.loc.time, time)
  gl.uniform3f(entry.loc.color, color[0], color[1], color[2])
  gl.uniform1f(entry.loc.intensity, intensity)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  // must happen in the same task as the draw (no preserveDrawingBuffer)
  ctx2d.clearRect(0, 0, w, h)
  ctx2d.drawImage(canvas, 0, 0)
  return true
}

// Test hook
export function _reset() {
  canvas = gl = ext = buf = null
  programs = {}
  failed = false
}
