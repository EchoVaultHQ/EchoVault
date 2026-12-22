<template>
  <section class="module card">
    <header class="m-head">
      <div class="m-titles">
        <h3>{{ title }}</h3>
        <p v-if="description">{{ description }}</p>
      </div>
      <div v-if="readout || $slots.actions" class="m-side">
        <span v-if="readout" class="m-readout">{{ readout }}</span>
        <slot name="actions" />
      </div>
    </header>
    <slot />
  </section>
</template>

<script setup>
// One instrument in the audio rack: serif-free title, a mono readout of its
// live state on the right, hairline-divided content below.
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" },
  readout: { type: String, default: "" },
})
</script>

<style scoped>
.module {
  position: relative;
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  scroll-margin-top: var(--space-4);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 60ms + 80ms);
}

.module:focus {
  outline: none;
}

.module.flash::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow: 0 0 0 2px var(--accent);
  pointer-events: none;
  animation: module-flash 1.2s var(--ease-out) forwards;
}

@keyframes module-flash {
  from { opacity: 1; }
  to { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .module, .module.flash::after { animation-duration: 0.01ms; animation-delay: 0s; }
}
:root[data-motion="reduced"] .module,
:root[data-motion="reduced"] .module.flash::after { animation-duration: 0.01ms; animation-delay: 0s; }

.m-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

.m-titles {
  min-width: 0;
}

.m-titles h3 {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.005em;
  color: var(--text-primary);
}

.m-titles p {
  margin: var(--space-1) 0 0;
  max-width: 56ch;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}

.m-side {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--space-4);
}

.m-readout {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
  white-space: nowrap;
}
</style>
