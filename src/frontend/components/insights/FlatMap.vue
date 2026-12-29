<template>
  <canvas
    ref="canvas"
    class="flat-map"
    :class="{ dragging, clickable: hovered && counts[hovered] }"
    aria-hidden="true"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="drag = null"
    @pointerleave="setHover(null)"
    @wheel.prevent="onWheel"
  />
</template>

<script setup>
// Shapes: Natural Earth (public domain) via world-atlas, in its own projection.
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import map from "../../assets/worldMap.json"
import { colorReader, fitCanvas, mixed, strength, watchTheme } from "./canvas.js"

const props = defineProps({
  counts: { type: Object, default: () => ({}) }, // country code -> tracks
  playing: { type: String, default: null },
})
const emit = defineEmits(["select", "hover"])

// zoom, relative to the whole world fitting the card
const MIN_ZOOM = 1
const MAX_ZOOM = 8
const START_ZOOM = 1.15
const ZOOM_STEP = 1.5

const canvas = ref(null)
const hovered = ref(null)
const dragging = ref(false)
let drag = null
let ctx = null
let shapes = []
let landShape = null
let size = { width: 0, height: 0, dpr: 1 }
let zoom = START_ZOOM
let center = { x: map.width / 2, y: map.height / 2 }
let read = null
let stopTheme = null
let resizeObserver = null

const scale = () => Math.min(size.width / map.width, size.height / map.height) * zoom
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

function draw() {
  if (!ctx) return
  const k = scale()
  const values = Object.values(props.counts)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const empty = read("color-mix(in srgb, var(--text-primary) 14%, var(--surface-1))")
  const edge = read("var(--surface-1)")
  const accent = read("var(--accent)")
  const bright = read("var(--text-primary)")

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.value.width, canvas.value.height)
  ctx.restore()
  ctx.save()
  ctx.translate(size.width / 2 - center.x * k, size.height / 2 - center.y * k)
  ctx.scale(k, k)
  ctx.lineJoin = "round"
  ctx.fillStyle = empty
  ctx.fill(landShape)

  for (const { code, path } of shapes) {
    const count = props.counts[code]
    ctx.fillStyle =
      code === props.playing ? bright : count ? read(mixed(strength(count, min, max))) : empty
    ctx.fill(path)
    ctx.strokeStyle = code === hovered.value ? accent : edge
    ctx.lineWidth = (code === hovered.value ? 1.5 : 0.6) / k
    ctx.stroke(path)
  }
  // small countries are easy to miss: ring the one now playing
  const at = map.countries.find((c) => c.code === props.playing)?.at
  if (at) {
    ctx.strokeStyle = bright
    ctx.lineWidth = 2 / k
    for (const radius of [7, 13]) {
      ctx.globalAlpha = radius === 7 ? 1 : 0.4
      ctx.beginPath()
      ctx.arc(at[0], at[1], radius / k, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  }
  ctx.restore()
}

function countryAt(event) {
  const rect = canvas.value.getBoundingClientRect()
  const k = scale()
  const x = center.x + (event.clientX - rect.left - size.width / 2) / k
  const y = center.y + (event.clientY - rect.top - size.height / 2) / k
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const hit = shapes.find((s) => ctx.isPointInPath(s.path, x, y))
  ctx.restore()
  return hit?.code ?? null
}

function setHover(code, event) {
  if (code !== hovered.value) {
    hovered.value = code
    draw()
  }
  emit("hover", code ? { code, x: event.clientX, y: event.clientY } : null)
}

// keeps (px, py), measured from the middle of the canvas, over the same spot
function zoomBy(factor, px = 0, py = 0) {
  const before = scale()
  zoom = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM)
  const after = scale()
  moveTo(center.x + px / before - px / after, center.y + py / before - py / after)
}

function moveTo(x, y) {
  center = { x: clamp(x, 0, map.width), y: clamp(y, 0, map.height) }
  draw()
}

function onWheel(event) {
  if (!ctx) return
  const rect = canvas.value.getBoundingClientRect()
  zoomBy(
    Math.exp(-event.deltaY * 0.0015),
    event.clientX - rect.left - rect.width / 2,
    event.clientY - rect.top - rect.height / 2
  )
}

function onDown(event) {
  drag = { x: event.clientX, y: event.clientY, center, moved: false }
  canvas.value.setPointerCapture?.(event.pointerId)
}

function onMove(event) {
  if (!ctx) return
  if (!drag) return setHover(countryAt(event), event)
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 5) return
  drag.moved = dragging.value = true
  setHover(null)
  moveTo(drag.center.x - dx / scale(), drag.center.y - dy / scale())
}

function onUp(event) {
  const clicked = drag && !drag.moved
  drag = null
  dragging.value = false
  const code = clicked && countryAt(event)
  if (code) emit("select", code)
}

watch(() => [props.counts, props.playing], draw)

defineExpose({ zoomIn: () => zoomBy(ZOOM_STEP), zoomOut: () => zoomBy(1 / ZOOM_STEP) })

onMounted(() => {
  ctx = canvas.value.getContext?.("2d")
  if (!ctx || typeof Path2D === "undefined") return
  shapes = map.countries.map((c) => ({ code: c.code, path: new Path2D(c.d) }))
  landShape = new Path2D(map.land)
  read = colorReader(canvas.value)
  const resize = () => {
    size = fitCanvas(canvas.value, ctx)
    draw()
  }
  resize()
  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas.value)
  stopTheme = watchTheme(draw)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  stopTheme?.()
})
</script>

<style scoped>
.flat-map {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}
.flat-map.clickable {
  cursor: pointer;
}
.flat-map.dragging {
  cursor: grabbing;
}
</style>
