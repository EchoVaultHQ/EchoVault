<template>
  <span
    class="chip"
    :class="{ selected }"
    role="button"
    tabindex="0"
    :aria-pressed="selected ? 'true' : 'false'"
    @click="$emit('click', $event)"
    @keydown.enter.prevent="$emit('click', $event)"
    @keydown.space.prevent="$emit('click', $event)"
  >
    <slot />
    <button
      v-if="removable"
      class="chip-remove"
      type="button"
      :aria-label="removeLabel"
      @click.stop="$emit('remove')"
    >
      ×
    </button>
  </span>
</template>

<script setup>
defineProps({
  selected: { type: Boolean, default: false },
  removable: { type: Boolean, default: false },
  removeLabel: { type: String, default: "Remove" }, // callers pass an i18n string
})
defineEmits(["click", "remove"])
</script>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 6px 14px;
  border-radius: var(--radius-full);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  transition: background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.chip:hover {
  background: var(--surface-3);
  color: var(--text-primary);
}

.chip:active {
  transform: scale(0.96);
}

.chip.selected {
  background: var(--accent);
  border-color: transparent;
  color: var(--accent-contrast);
}

.chip-remove {
  cursor: pointer;
  line-height: 1;
  opacity: 0.7;
}

.chip-remove:hover {
  opacity: 1;
}
</style>
