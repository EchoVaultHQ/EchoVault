<template>
  <button type="button" class="back">
    <ChevronLeft :size="16" aria-hidden="true" />
    <slot />
  </button>
</template>

<script setup>
import { ChevronLeft } from "@lucide/vue"
</script>

<style scoped>
.back {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.back:hover {
  color: var(--text-primary);
}

.back:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
