<template>
  <button
    class="icon-button"
    :class="{ active }"
    :aria-label="label"
    :title="label"
    :aria-pressed="active ? 'true' : undefined"
    @click="$emit('click', $event)"
  >
    <slot />
  </button>
</template>

<script setup>
defineProps({
  label: { type: String, required: true },
  active: { type: Boolean, default: false },
})
defineEmits(["click"])
</script>

<style scoped>
.icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px;
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-spring),
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.icon-button:hover:not(:disabled) {
  color: var(--text-primary);
  background: var(--accent-soft);
}

.icon-button:active:not(:disabled) {
  transform: scale(0.92);
}

.icon-button.active {
  color: var(--accent);
}

.icon-button:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
