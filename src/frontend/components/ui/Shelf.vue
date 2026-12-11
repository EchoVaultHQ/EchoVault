<template>
  <section class="shelf">
    <header class="shelf-header">
      <h2>{{ title }}</h2>
      <button v-if="actionLabel" class="shelf-action" type="button" @click="emit('action')">
        {{ actionLabel }}
      </button>
    </header>
    <div class="shelf-row">
      <slot />
    </div>
  </section>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  actionLabel: { type: String, default: "" },
})
const emit = defineEmits(["action"])
</script>

<style scoped>
.shelf {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shelf-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 var(--space-3);
}

.shelf-header h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.75rem;
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.shelf-action {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out);
}

.shelf-action:hover {
  color: var(--text-primary);
}

.shelf-row {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(168px, 190px);
  gap: var(--space-1);
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
  padding-bottom: var(--space-1);
}

.shelf-row::-webkit-scrollbar {
  display: none;
}

.shelf-row > :deep(*) {
  scroll-snap-align: start;
}
</style>
