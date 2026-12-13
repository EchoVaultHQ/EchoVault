<template>
  <button
    class="toggle-switch"
    :class="{ active: modelValue }"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel || undefined"
    :aria-labelledby="labelledby || undefined"
    :disabled="disabled"
    @click="$emit('update:modelValue', !modelValue)"
  >
    <span class="toggle-knob"></span>
  </button>
</template>

<script setup>
defineProps({
  modelValue: { type: Boolean, required: true },
  disabled: { type: Boolean, default: false },
  ariaLabel: { type: String, default: "" },
  labelledby: { type: String, default: "" },
})
defineEmits(["update:modelValue"])
</script>

<style scoped>
.toggle-switch {
  width: 52px;
  height: 28px;
  border-radius: var(--radius-full);
  border: none;
  background: var(--surface-3);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  cursor: pointer;
  position: relative;
  padding: 3px;
  transition: background var(--dur-base) var(--ease-out);
  flex-shrink: 0;
}

.toggle-switch.active {
  background: var(--accent);
}

.toggle-switch:disabled {
  opacity: 0.5;
  cursor: default;
}

.toggle-knob {
  display: block;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--text-primary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
  transition: transform var(--dur-base) var(--ease-spring);
}

.toggle-switch.active .toggle-knob {
  transform: translateX(24px);
  background: var(--accent-contrast);
}

.toggle-switch:active:not(:disabled) .toggle-knob {
  transform: scaleX(1.2);
}
.toggle-switch.active:active:not(:disabled) .toggle-knob {
  transform: translateX(22px) scaleX(1.2);
}
</style>
