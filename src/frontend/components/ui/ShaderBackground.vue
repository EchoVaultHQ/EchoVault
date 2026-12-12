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
import { engineSupported, renderTo, warmUp } from "../../utils/shaderEngine.js"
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

// Compile the shaders once, in the background, as soon as the browser is idle.
if (typeof window !== "undefined" && !window.__shaderWarm) {
  window.__shaderWarm = true
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200))
  idle(() => warmUp(), { timeout: 1500 })
}

let ctx = null
let unregister = null
let io = null
let ro = null
let stillTimer = 0
let color = [0.8, 0.8, 0.8]
let lastColorRead = 0
const inst = { visible: false, draw: (t) => draw(t) }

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
  const c = parseColor(props.tint || getComputedStyle(el).color)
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
}

function draw(t) {
  const el = canvas.value
  if (!ctx || !el) return false
  const now = performance.now()
  // follow theme / album colour changes without a MutationObserver
  if (!props.tint && now - lastColorRead > 400) {
    lastColorRead = now
    readColor()
  }
  const ok = renderTo(ctx, props.variant, el.width, el.height, t, color, props.intensity)
  if (ok && !ready.value) ready.value = true
  return ok
}

// Reduced motion: paint one still frame. The shader may still be compiling, so
// retry briefly instead of blocking on it.
function stillFrame(tries = 0) {
  clearTimeout(stillTimer)
  if (!motionReduced()) return
  if (!draw(12) && tries < 40) stillTimer = setTimeout(() => stillFrame(tries + 1), 100)
}

onMounted(() => {
  ctx = canvas.value?.getContext?.("2d") || null
  if (!ctx || !engineSupported()) {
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
})

watch(() => [props.tint, props.colorVar, props.intensity], () => {
  readColor()
  stillFrame()
})

onBeforeUnmount(() => {
  clearTimeout(stillTimer)
  unregister?.()
  io?.disconnect()
  ro?.disconnect()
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
