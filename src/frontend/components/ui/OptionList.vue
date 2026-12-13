<template>
  <div class="option-list" role="radiogroup" :aria-label="ariaLabel" @keydown="onKey">
    <button
      v-for="(opt, i) in options"
      :key="opt.value"
      ref="els"
      type="button"
      class="option-row"
      :class="{ selected: opt.value === modelValue, unavailable: opt.unavailable }"
      role="radio"
      :aria-checked="opt.value === modelValue ? 'true' : 'false'"
      :tabindex="tabbable === i ? 0 : -1"
      :disabled="disabled || opt.disabled"
      @click="$emit('update:modelValue', opt.value)"
    >
      <span class="option-text">
        <span class="option-label">
          {{ opt.label }}
          <span v-if="opt.badge" class="option-badge">{{ opt.badge }}</span>
        </span>
        <span v-if="opt.hint" class="option-hint">{{ opt.hint }}</span>
      </span>
      <Check v-if="opt.value === modelValue" :size="18" aria-hidden="true" />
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
})
const emit = defineEmits(["update:modelValue"])

const els = ref([])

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
</style>
