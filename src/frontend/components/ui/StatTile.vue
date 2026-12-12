<template>
  <div class="stat-tile" :style="{ '--i': index, '--chip': tone }">
    <span class="icon-chip"><component :is="icon" :size="18" /></span>
    <div class="stat-value">{{ shown.toLocaleString() }}</div>
    <div class="stat-label">{{ label }}</div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from "vue"

const props = defineProps({
  icon: { type: [Object, Function], required: true },
  value: { type: Number, default: 0 },
  label: { type: String, required: true },
  tone: { type: String, default: "var(--accent)" },
  index: { type: Number, default: 0 },
})

// Count up to the value (ease-out). Skipped when motion is reduced.
const shown = ref(0)
let raf = 0
function run(to) {
  cancelAnimationFrame(raf)
  const reduced =
    document.documentElement.dataset.motion === "reduced" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  if (reduced || to < 2) {
    shown.value = to
    return
  }
  const from = shown.value
  const start = performance.now()
  const dur = 900
  const tick = () => {
    const p = Math.min(1, Math.max(0, (performance.now() - start) / dur))
    shown.value = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 4)))
    if (p < 1) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}
watch(() => props.value, run, { immediate: true })
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<style scoped>
.stat-tile {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  transition: transform var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 60ms + 120ms);
}

.stat-tile:hover {
  transform: translateY(-3px);
  box-shadow: var(--shadow-float);
}

.icon-chip {
  margin-bottom: var(--space-3);
  transition: transform var(--dur-base) var(--ease-spring);
}

.stat-tile:hover .icon-chip {
  transform: scale(1.12) rotate(-6deg);
}

.stat-value {
  font-family: var(--font-mono);
  font-weight: 600;
  font-size: var(--font-size-2xl);
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}

.stat-label {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}
</style>
