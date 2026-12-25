<template>
  <button
    class="base-button"
    :class="[`variant-${variant}`, `size-${size}`, { loading }]"
    :disabled="disabled"
    :aria-busy="loading ? 'true' : undefined"
    @click="onClick"
  >
    <span v-if="loading" class="spinner" aria-hidden="true"></span>
    <slot />
  </button>
</template>

<script setup>
const props = defineProps({
  variant: { type: String, default: "secondary" }, // primary | secondary | ghost | danger
  size: { type: String, default: "md" }, // sm | md | lg
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(["click"])

function onClick(e) {
  if (props.disabled || props.loading) return
  emit("click", e)
}
</script>

<style scoped>
.base-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-full);
  font-family: var(--font-ui);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: transform var(--dur-fast) var(--ease-spring),
    background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.base-button:active:not(:disabled) {
  transform: scale(0.97);
}

.base-button:disabled,
.base-button.loading {
  opacity: 0.55;
  cursor: default;
}

.size-sm { height: var(--control-sm); padding: 0 var(--space-3); font-size: var(--font-size-xs); }
.size-md { height: var(--control-md); padding: 0 var(--space-4); font-size: var(--font-size-sm); }
.size-lg { height: var(--control-lg); padding: 0 var(--space-5); font-size: var(--font-size-base); }

.variant-primary {
  background: var(--accent);
  color: var(--accent-contrast);
  box-shadow: 0 1px 0 rgba(255, 255, 255, 0.2) inset;
}
.variant-primary:hover:not(:disabled) { background: var(--accent-hover); }

.variant-secondary {
  background: transparent;
  border-color: var(--border-strong);
  color: var(--text-primary);
}
.variant-secondary:hover:not(:disabled) { background: var(--surface-3); }

.variant-ghost {
  background: transparent;
  color: var(--text-secondary);
}
.variant-ghost:hover:not(:disabled) {
  background: var(--accent-soft);
  color: var(--text-primary);
}

.variant-danger {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  border-color: color-mix(in srgb, var(--danger) 45%, transparent);
  color: var(--danger);
}
.variant-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--danger) 26%, transparent);
}

.spinner {
  width: 1em;
  height: 1em;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: spin 700ms linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>
