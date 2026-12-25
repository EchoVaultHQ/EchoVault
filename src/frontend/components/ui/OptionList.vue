<template>
  <div class="option-list" :class="`is-${variant}`" :style="segStyle" role="radiogroup" :aria-label="ariaLabel" @keydown="onKey">
    <span v-if="variant === 'segmented'" class="seg-pill" aria-hidden="true"></span>
    <button
      v-for="(opt, i) in options"
      :key="opt.value"
      ref="els"
      type="button"
      class="option-row"
      :class="{ selected: opt.value === modelValue, unavailable: opt.unavailable, blocked: opt.disabled }"
      role="radio"
      :aria-checked="opt.value === modelValue ? 'true' : 'false'"
      :tabindex="tabbable === i ? 0 : -1"
      :disabled="disabled || opt.disabled"
      @click="$emit('update:modelValue', opt.value)"
    >
      <span v-if="variant === 'list'" class="option-dot" aria-hidden="true"></span>
      <span class="option-text">
        <span class="option-label">
          {{ opt.label }}
          <span v-if="opt.badge" class="option-badge">{{ opt.badge }}</span>
        </span>
        <span v-if="opt.hint && variant !== 'segmented'" class="option-hint">{{ opt.hint }}</span>
      </span>
      <Check v-if="opt.value === modelValue && variant === 'cards'" :size="18" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup>
import { computed, ref } from "vue"
import { Check } from "@lucide/vue"

const props = defineProps({
  modelValue: { type: [String, Number], default: "" },
  options: { type: Array, required: true }, // [{ value, label, hint?, badge?, disabled?, unavailable? }]
  ariaLabel: { type: String, required: true },
  disabled: { type: Boolean, default: false },
  // "cards" (default) | "list": one hairline-divided group | "segmented": equal-width choices
  variant: { type: String, default: "cards" },
})
const emit = defineEmits(["update:modelValue"])

const els = ref([])

// Sliding pill for the segmented variant: how many segments, which one is on.
const segStyle = computed(() => {
  const idx = props.options.findIndex((o) => o.value === props.modelValue)
  return { "--n": props.options.length, "--idx": Math.max(0, idx), "--pill": idx < 0 ? 0 : 1 }
})

// Roving tabindex: the checked row (or the first enabled one) is the single Tab stop.
const tabbable = computed(() => {
  const checked = props.options.findIndex((o) => o.value === props.modelValue && !o.disabled)
  if (checked >= 0) return checked
  return Math.max(0, props.options.findIndex((o) => !o.disabled))
})

function onKey(e) {
  const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End"]
  if (!keys.includes(e.key) || props.disabled) return
  const enabled = props.options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  if (!enabled.length) return
  const current = els.value.findIndex((el) => el === document.activeElement)
  const pos = Math.max(0, enabled.indexOf(current))
  let next = pos
  if (e.key === "Home") next = 0
  else if (e.key === "End") next = enabled.length - 1
  else if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (pos + 1) % enabled.length
  else next = (pos - 1 + enabled.length) % enabled.length
  e.preventDefault()
  const idx = enabled[next]
  els.value[idx]?.focus()
  emit("update:modelValue", props.options[idx].value)
}
</script>

<style scoped>
.option-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: none;
  border-radius: var(--radius-md);
  background: var(--surface-0);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.option-row:hover:not(:disabled) {
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-strong);
}

.option-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.option-row.selected {
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-1));
  box-shadow: inset 0 0 0 1px var(--accent);
}

.option-row:disabled {
  opacity: 0.6;
  cursor: progress;
}

/* this choice cannot be taken at all, as opposed to the list being busy */
.option-row.blocked:disabled {
  cursor: not-allowed;
}

.option-row.unavailable .option-label {
  color: var(--text-secondary);
}

.option-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.option-label {
  font-size: var(--font-size-base);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.option-hint {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.option-badge {
  margin-left: var(--space-2);
  padding: 1px var(--space-2);
  border-radius: var(--radius-full);
  border: 1px solid var(--border-strong);
  color: var(--text-secondary);
  font-size: var(--font-size-xs);
  font-weight: 500;
}

.option-row svg {
  flex: none;
  color: var(--accent);
}

/* list: one rounded group, rows divided by hairlines */
.is-list {
  gap: 0;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
  overflow: hidden;
}
.is-list .option-row {
  justify-content: flex-start;
  gap: var(--space-3);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  padding: var(--space-3) var(--space-4);
}
.is-list .option-row + .option-row {
  border-top: 1px solid var(--border-subtle);
}
.is-list .option-row.selected {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  box-shadow: none;
}
.is-list .option-row:hover:not(:disabled) {
  background: var(--surface-3);
  box-shadow: none;
}
.is-list .option-row:focus-visible {
  outline-offset: -2px;
}
.is-list .option-text {
  flex: 1;
}
.option-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1.5px var(--border-strong);
  transition: background var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.option-row.selected .option-dot {
  background: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 22%, transparent);
}
.is-list .option-badge {
  margin-left: auto;
  font-family: var(--font-mono);
  letter-spacing: 0.04em;
}
.is-list .option-label {
  display: flex;
  align-items: center;
  width: 100%;
  font-weight: 500;
}
.is-list .option-row.selected .option-label {
  font-weight: 600;
}

/* segmented: one track, the selected choice sits raised inside it */
.is-segmented {
  position: relative;
  flex-direction: row;
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}
.seg-pill {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc((100% - 6px - (var(--n) - 1) * 2px) / var(--n));
  border-radius: calc(var(--radius-md) - 3px);
  background: var(--surface-3);
  box-shadow: 0 0 0 1px var(--border-strong), 0 1px 2px rgba(0, 0, 0, 0.35);
  opacity: var(--pill, 1);
  transform: translateX(calc(var(--idx) * (100% + 2px)));
  transition: transform var(--dur-slow) var(--ease-spring), opacity var(--dur-fast) var(--ease-out);
  pointer-events: none;
}
.is-segmented .option-row {
  position: relative;
  z-index: 1;
  color: var(--text-secondary);
  transition: color var(--dur-base) var(--ease-out);
}
.is-segmented .option-row.selected {
  color: var(--text-primary);
}
@media (max-width: 560px) {
  .seg-pill { display: none; }
  .is-segmented .option-row.selected { background: var(--surface-3); box-shadow: 0 0 0 1px var(--border-strong); }
}
@media (prefers-reduced-motion: reduce) {
  .seg-pill { transition: none; }
}
:root[data-motion="reduced"] .seg-pill { transition: none; }
.is-segmented .option-row {
  flex: 1 1 0;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 0;
  align-items: center;
  text-align: center;
  padding: var(--space-3) var(--space-4);
  border-radius: calc(var(--radius-md) - 3px);
  background: transparent;
  box-shadow: none;
}
.is-segmented .option-row:hover:not(:disabled) {
  background: color-mix(in srgb, var(--surface-3) 55%, transparent);
  box-shadow: none;
}
.is-segmented .option-row.selected {
  background: transparent;
  box-shadow: none;
}
.is-segmented .option-row:focus-visible {
  outline-offset: 0;
}
@media (max-width: 560px) {
  .is-segmented {
    flex-direction: column;
  }
}
</style>
