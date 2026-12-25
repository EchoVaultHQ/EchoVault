<template>
  <header class="section-header">
    <h2 class="section-header-title" :class="titleClass">{{ title }}</h2>
    <div v-if="$slots.actions" class="section-header-actions"><slot name="actions" /></div>
  </header>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  titleClass: { type: String, default: "" },
})
</script>

<style scoped>
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: var(--control-sm);
}

.section-header-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-family: var(--font-ui);
  font-weight: 600;
  font-size: var(--font-size-lg);
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.section-header-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
