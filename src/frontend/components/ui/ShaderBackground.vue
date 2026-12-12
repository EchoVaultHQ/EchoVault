<template>
  <canvas
    v-if="!unsupported"
    ref="canvas"
    class="shader-bg"
    :class="{ ready, fade }"
    :style="{ color: tint ? undefined : `var(${colorVar})` }"
    aria-hidden="true"
  ></canvas>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import { FRAGMENTS, VERTEX } from "../../utils/shaders.js"
import { kick, motionReduced, register } from "../../utils/shaderRunner.js"

const props = defineProps({
  variant: { type: String, default: "clouds" }, // clouds | rings | aurora
  // Optional fixed colour: "r, g, b" or any CSS colour. Default follows colorVar.
  tint: { type: String, default: "" },
  colorVar: { type: String, default: "--accent" },
  intensity: { type: Number, default: 0.5 },
  // Render resolution relative to CSS pixels. Low on purpose: soft, cheap.
  scale: { type: Number, default: 0.28 },
  fade: { type: Boolean, default: true }, // mask out toward the bottom edge
})

const canvas = ref(null)
const unsupported = ref(false)
const ready = ref(false)

let gl = null
let program = null
let loc = {}
let unregister = null
let io = null
let ro = null
let color = [0.8, 0.8, 0.8]
let lastColorRead = 0
const inst = { visible: false, draw: (t) => draw(t) }

function compile(type, src) {
  const sh = gl.createShader(type)
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh)
    return null
  }
  return sh
}

function init() {
  const el = canvas.value
  if (!el) return false
  gl = el.getContext?.("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" })
  if (!gl) return false
  const vs = compile(gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENTS[props.variant] || FRAGMENTS.clouds)
  if (!vs || !fs) return false
  program = gl.createProgram()
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false
  gl.useProgram(program)

  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const a = gl.getAttribLocation(program, "a_pos")
  gl.enableVertexAttribArray(a)
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)

  loc = {
    res: gl.getUniformLocation(program, "u_res"),
    time: gl.getUniformLocation(program, "u_time"),
    color: gl.getUniformLocation(program, "u_color"),
    intensity: gl.getUniformLocation(program, "u_intensity"),
  }
  gl.clearColor(0, 0, 0, 0)
  return true
}

function parseColor(str) {
  // rgb(r, g, b) | rgba(...) | color(srgb r g b) | "r, g, b"
  const nums = (str.match(/-?\d*\.?\d+/g) || []).map(Number)
  if (nums.length < 3) return null
  const srgb = /color\(\s*srgb/.test(str)
  const [r, g, b] = srgb ? nums.slice(0, 3) : nums.slice(0, 3).map((n) => n / 255)
  return [r, g, b]
}

function readColor() {
  const el = canvas.value
  if (!el) return
  const raw = props.tint || getComputedStyle(el).color
  const c = parseColor(raw)
  if (c) color = c
}

function resize() {
  const el = canvas.value
  if (!el) return
  const w = Math.max(48, Math.round(el.clientWidth * props.scale))
  const h = Math.max(48, Math.round(el.clientHeight * props.scale))
  if (el.width !== w || el.height !== h) {
    el.width = w
    el.height = h
  }
  if (gl) gl.viewport(0, 0, el.width, el.height)
}

function draw(t) {
  if (!gl || !program || gl.isContextLost()) return
  const now = performance.now()
  // follow theme / album colour changes without a MutationObserver
  if (!props.tint && now - lastColorRead > 400) {
    lastColorRead = now
    readColor()
  }
  const el = canvas.value
  gl.useProgram(program)
  gl.uniform2f(loc.res, el.width, el.height)
  gl.uniform1f(loc.time, t)
  gl.uniform3f(loc.color, color[0], color[1], color[2])
  gl.uniform1f(loc.intensity, props.intensity)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  if (!ready.value) ready.value = true
}

// Reduced motion: paint a single still frame instead of animating.
function stillFrame() {
  if (motionReduced()) draw(12)
}

onMounted(() => {
  if (!init()) {
    unsupported.value = true
    return
  }
  readColor()
  resize()
  stillFrame()
  unregister = register(inst)
  if (typeof IntersectionObserver !== "undefined") {
    io = new IntersectionObserver(([e]) => {
      inst.visible = e.isIntersecting
      if (inst.visible) {
        kick()
        stillFrame()
      }
    })
    io.observe(canvas.value)
  } else {
    inst.visible = true
    kick()
  }
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      resize()
      stillFrame()
    })
    ro.observe(canvas.value)
  }
  canvas.value.addEventListener("webglcontextlost", (e) => e.preventDefault())
})

watch(() => [props.tint, props.colorVar, props.intensity], () => {
  readColor()
  stillFrame()
})

onBeforeUnmount(() => {
  unregister?.()
  io?.disconnect()
  ro?.disconnect()
  gl?.getExtension?.("WEBGL_lose_context")?.loseContext()
})
</script>

<style scoped>
.shader-bg {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--dur-hero) var(--ease-out);
}

.shader-bg.ready {
  opacity: 1;
}

.shader-bg.fade {
  -webkit-mask-image: linear-gradient(to bottom, #000 35%, transparent 100%);
  mask-image: linear-gradient(to bottom, #000 35%, transparent 100%);
}
</style>
