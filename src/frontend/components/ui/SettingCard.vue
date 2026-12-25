<template>
  <div class="setting-card">
    <div class="setting-label">
      <h3>{{ title }}</h3>
      <span v-if="readout" class="setting-readout">{{ readout }}</span>
    </div>
    <div class="setting-body">
      <div v-if="description || $slots.actions" class="setting-intro">
        <p v-if="description">{{ description }}</p>
        <div v-if="$slots.actions" class="setting-actions"><slot name="actions" /></div>
      </div>
      <slot />
    </div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" },
  readout: { type: String, default: "" },
})
</script>

<style scoped>
/* One group of a settings page: no surface, just its name beside its body and a
   hairline against the group above. */
.setting-card {
  position: relative;
  display: grid;
  grid-template-columns: 11rem minmax(0, 1fr);
  gap: var(--space-2) var(--space-5);
  padding: var(--space-5) 0;
  scroll-margin-top: 6rem; /* clear the floating header */
}

.setting-card + .setting-card {
  border-top: 1px solid var(--border-subtle);
}

.setting-card:focus {
  outline: none;
}

/* lights the group a search result opened, reaching a little past the column */
.setting-card.flash::after {
  content: "";
  position: absolute;
  inset: var(--space-1) calc(-1 * var(--space-3));
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  pointer-events: none;
  animation: card-flash 1.2s var(--ease-out) forwards;
}

@keyframes card-flash {
  from { opacity: 1; }
  to { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .setting-card.flash::after { animation-duration: 0.01ms; }
}
:root[data-motion="reduced"] .setting-card.flash::after { animation-duration: 0.01ms; }

.setting-label {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.setting-label h3 {
  margin: 0;
  font-size: var(--font-size-sm);
  font-weight: 600;
  line-height: 1.5;
  color: var(--text-primary);
}

.setting-readout {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
}

.setting-body {
  min-width: 0;
}

.setting-intro {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}

.setting-intro:not(:last-child) {
  margin-bottom: var(--space-3);
}

.setting-intro p {
  margin: 0;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}

.setting-actions {
  flex: none;
  margin-left: auto;
}

@container (max-width: 640px) {
  .setting-card {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
