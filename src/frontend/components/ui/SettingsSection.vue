<template>
  <section class="settings-section" :aria-labelledby="headingId">
    <header class="section-head">
      <h2 :id="headingId" ref="headingEl" class="section-title" tabindex="-1">{{ title }}</h2>
      <p v-if="description" class="section-description">{{ description }}</p>
      <div v-if="$slots.actions" class="section-actions"><slot name="actions" /></div>
    </header>
    <slot />
  </section>
</template>

<script setup>
import { ref, useId } from "vue"

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" },
})

const headingId = `settings-heading-${useId()}`
const headingEl = ref(null)
defineExpose({ focus: () => headingEl.value?.focus() })
</script>

<style scoped>
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-1) var(--space-4);
  margin-bottom: var(--space-3);
}

.section-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2rem, 3.4vw, 2.75rem);
  line-height: 1.15;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.section-title:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: var(--radius-sm);
}

.section-description {
  flex-basis: 100%;
  order: 1;
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.section-actions {
  margin-left: auto;
}
</style>
