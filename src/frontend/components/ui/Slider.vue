<template>
  <div
    ref="root"
    class="slider"
    :class="[`thumb-${showThumb}`, { dragging, disabled }]"
    role="slider"
    :tabindex="disabled ? -1 : 0"
    :aria-label="ariaLabel"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(value * 100)"
    :aria-disabled="disabled ? 'true' : undefined"
    :style="{ '--p': value }"
    @pointerdown="onDown"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
    @pointerleave="onLeave"
    @keydown="onKey"
  >
    <div class="slider-track">
      <div class="slider-fill"></div>
    </div>
    <div class="slider-thumb"></div>
  </div>
</template>

<script setup>
import { computed, ref } from "vue"

const props = defineProps({
  modelValue: { type: Number, default: 0 },
  disabled: { type: Boolean, default: false },
  ariaLabel: { type: String, default: "" },
  step: { type: Number, default: 0.05 },
  showThumb: { type: String, default: "hover" }, // hover | always
})
const emit = defineEmits(["update:modelValue", "change", "hover"])

const root = ref(null)
const dragging = ref(false)
let lastValue = 0

const clamp = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)
const value = computed(() => clamp(props.modelValue))

function fractionAt(clientX) {
  const rect = root.value.getBoundingClientRect()
  return rect.width > 0 ? clamp((clientX - rect.left) / rect.width) : 0
}

function onDown(e) {
  if (props.disabled) return
  dragging.value = true
  root.value.setPointerCapture?.(e.pointerId)
  lastValue = fractionAt(e.clientX)
  emit("update:modelValue", lastValue)
}

function onMove(e) {
  if (props.disabled) return
  const f = fractionAt(e.clientX)
  emit("hover", f)
  if (dragging.value) {
    lastValue = f
    emit("update:modelValue", f)
  }
}

function onUp(e) {
  if (!dragging.value) return
  dragging.value = false
  root.value.releasePointerCapture?.(e.pointerId)
  emit("change", lastValue)
}

function onLeave() {
  if (!dragging.value) emit("hover", null)
}

function onKey(e) {
  if (props.disabled) return
  let next = null
  if (e.key === "ArrowRight" || e.key === "ArrowUp") next = value.value + props.step
  else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = value.value - props.step
  else if (e.key === "Home") next = 0
  else if (e.key === "End") next = 1
  if (next === null) return
  e.preventDefault()
  next = clamp(next)
  emit("update:modelValue", next)
  emit("change", next)
}
</script>

<style scoped>
.slider {
  position: relative;
  width: 100%;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
  container-type: inline-size;
}

.slider.disabled {
  opacity: 0.45;
  cursor: default;
}

.slider-track {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--border-strong);
  overflow: hidden;
  transition: height var(--dur-fast) var(--ease-out);
}

.slider:hover .slider-track,
.slider.dragging .slider-track {
  height: 6px;
}

.slider-fill {
  position: absolute;
  inset: 0;
  background: var(--accent);
  transform-origin: left center;
  transform: scaleX(var(--p));
  will-change: transform;
}

.slider-thumb {
  position: absolute;
  left: 0;
  top: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: 50%;
  background: var(--text-primary);
  box-shadow: var(--shadow-sm);
  transform: translateX(calc(var(--p) * 100cqw)) scale(0);
  transition: transform var(--dur-fast) var(--ease-spring);
}

.thumb-always .slider-thumb,
.slider:hover .slider-thumb,
.slider.dragging .slider-thumb {
  transform: translateX(calc(var(--p) * 100cqw)) scale(1);
}
</style>
