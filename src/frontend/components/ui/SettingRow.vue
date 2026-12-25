<template>
  <!-- a drill row is one big button; any other row is a label beside its control -->
  <component :is="drill ? 'button' : 'div'" :type="drill ? 'button' : undefined" class="setting-row" :class="{ drill }">
    <span class="row-main">
      <span class="row-text">
        <span :id="titleId || undefined" class="row-title">{{ title }}</span>
        <span v-if="hint" class="row-hint">{{ hint }}</span>
      </span>
      <span v-if="drill || $slots.default" class="row-control">
        <slot />
        <ChevronRight v-if="drill" :size="16" class="chevron" aria-hidden="true" />
      </span>
    </span>
    <slot name="below" />
  </component>
</template>

<script setup>
import { ChevronRight } from "@lucide/vue"

defineProps({
  title: { type: String, required: true },
  hint: { type: String, default: "" },
  titleId: { type: String, default: "" },
  drill: { type: Boolean, default: false },
})
</script>

<style scoped>
.setting-row {
  position: relative;
  display: block;
  width: 100%;
  padding: var(--space-3) 0;
  scroll-margin-top: 6rem;
}

.setting-row:first-child {
  padding-top: 0;
}

.setting-row:last-child {
  padding-bottom: 0;
}

.drill {
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.drill:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: var(--radius-sm);
}

.drill:hover .chevron {
  color: var(--text-primary);
}

.row-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  min-height: 32px;
}

.row-text {
  display: flex;
  flex: 1 1 12rem;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.row-title {
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}

.row-hint {
  font-size: var(--font-size-xs);
  line-height: 1.5;
  color: var(--text-secondary);
}

.row-control {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  margin-left: auto;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.chevron {
  flex: none;
  color: var(--text-tertiary);
}

.setting-row.flash::after {
  content: "";
  position: absolute;
  inset: 0 calc(-1 * var(--space-3));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  pointer-events: none;
  animation: row-flash 1.2s var(--ease-out) forwards;
}

@keyframes row-flash {
  from { opacity: 1; }
  to { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .setting-row.flash::after { animation-duration: 0.01ms; }
}
:root[data-motion="reduced"] .setting-row.flash::after { animation-duration: 0.01ms; }
</style>
