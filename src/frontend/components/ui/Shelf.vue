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

.shelf-header {
  gap: var(--space-3);
}

.shelf-header h2 {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex: 1;
  min-width: 0;
  margin: 0;
  font-family: var(--font-mono);
  font-weight: 500;
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  text-transform: lowercase;
  color: var(--text-secondary);
}

/* "title ———" hairline that fades out, like the portfolio section labels */
.shelf-header h2::after {
  content: "";
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, var(--border-strong), transparent);
}

.shelf-action {
  border: none;
  background: none;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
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
