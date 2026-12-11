<template>
  <div class="empty-state">
    <div v-if="$slots.icon" class="icon"><slot name="icon" /></div>
    <h3 class="title t-display-lg">{{ title }}</h3>
    <p v-if="description" class="description">{{ description }}</p>
    <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" },
})
</script>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: var(--space-3);
  padding: var(--space-8) var(--space-5);
  color: var(--text-secondary);
}

.icon { color: var(--text-tertiary); }
.title { margin: 0; color: var(--text-primary); }
.description { margin: 0; max-width: 42ch; font-size: var(--font-size-sm); }
.actions { margin-top: var(--space-2); display: flex; gap: var(--space-3); }
</style>
