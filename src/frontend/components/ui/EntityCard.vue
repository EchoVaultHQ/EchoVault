<template>
  <div
    class="entity-card"
    :class="{ round }"
    :style="{ '--i': Math.min(index, 12) }"
    role="button"
    tabindex="0"
    @click="emit('open')"
    @keydown.enter.prevent="emit('open')"
  >
    <div class="entity-art">
      <Cover :src="cover" :alt="title" :radius="round ? 'full' : 'md'" :thumb-width="256" />
      <button
        v-if="playable"
        class="entity-play"
        type="button"
        :aria-label="title"
        @click.stop="emit('play')"
      >
        <Play :size="20" fill="currentColor" />
      </button>
    </div>
    <div class="entity-title">{{ title }}</div>
    <div v-if="subtitle" class="entity-subtitle">{{ subtitle }}</div>
  </div>
</template>

<script setup>
import { Play } from "@lucide/vue"
import Cover from "./Cover.vue"

defineProps({
  cover: { type: String, default: "" },
  title: { type: String, required: true },
  subtitle: { type: String, default: "" },
  round: { type: Boolean, default: false },
  playable: { type: Boolean, default: true },
  index: { type: Number, default: 0 },
})
const emit = defineEmits(["open", "play"])
</script>

<style scoped>
.entity-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  cursor: pointer;
  min-width: 0;
  transition:
    background var(--dur-fast) var(--ease-out),
    transform var(--dur-base) var(--ease-out);
  /* backwards, not both: a held end-state would override the :active press scale */
  animation: rise-in var(--dur-base) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 30ms);
}

.entity-card {
  border: 1px solid transparent;
}

.entity-card:hover {
  background: var(--surface-2);
  border-color: var(--border-strong);
  transform: translateY(-3px);
  box-shadow: var(--shadow-float);
}

.entity-card:active {
  transform: translateY(0) scale(0.98);
}

.entity-card:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.entity-art {
  position: relative;
  aspect-ratio: 1;
  width: 100%;
  margin-bottom: var(--space-2);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06), 0 8px 24px rgba(0, 0, 0, 0.35);
  border-radius: var(--radius-md);
}

.round .entity-art {
  border-radius: 50%;
}

.entity-art :deep(.cover) {
  width: 100%;
  height: 100%;
}

.entity-play {
  position: absolute;
  right: var(--space-2);
  bottom: var(--space-2);
  width: 44px;
  height: 44px;
  border: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--accent);
  color: var(--accent-contrast);
  cursor: pointer;
  opacity: 0;
  transform: translateY(8px);
  transition:
    opacity var(--dur-base) var(--ease-out),
    transform var(--dur-base) var(--ease-spring, var(--ease-out));
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
}

.entity-card:hover .entity-play,
.entity-card:focus-within .entity-play {
  opacity: 1;
  transform: translateY(0);
}

.entity-play:hover {
  transform: scale(1.06);
}

.entity-title {
  font-weight: 600;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.entity-subtitle {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.02em;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
