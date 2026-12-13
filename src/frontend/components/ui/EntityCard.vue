<template>
  <div
    class="entity-card"
    :class="{ round, still: !animate }"
    :style="{ '--i': Math.min(index, 12) }"
    @click="emit('open')"
  >
    <div class="entity-art">
      <slot name="art">
        <Cover :src="cover" alt="" :radius="round ? 'full' : 'md'" :thumb-width="256" />
      </slot>
      <button
        v-if="playable"
        class="entity-play"
        type="button"
        :aria-label="`${playLabel} ${title}`.trim()"
        @click.stop="emit('play')"
      >
        <Play :size="20" fill="currentColor" />
      </button>
    </div>
    <button class="entity-open" type="button">
      <span class="entity-title">{{ title }}</span>
    </button>
    <div v-if="subtitle" class="entity-subtitle">{{ subtitle }}</div>
    <div v-if="tag" class="entity-tag">{{ tag }}</div>
  </div>
</template>

<script setup>
import { Play } from "@lucide/vue"
import Cover from "./Cover.vue"

defineProps({
  cover: { type: String, default: "" },
  title: { type: String, required: true },
  subtitle: { type: String, default: "" },
  // Format / fidelity line, e.g. "FLAC · 24-bit / 96 kHz".
  tag: { type: String, default: "" },
  // Verb for the play button's accessible name ("Play"); the title is appended.
  playLabel: { type: String, default: "" },
  round: { type: Boolean, default: false },
  playable: { type: Boolean, default: true },
  // false skips the entrance animation (e.g. when returning to a page).
  animate: { type: Boolean, default: true },
  index: { type: Number, default: 0 },
})
const emit = defineEmits(["open", "play"])
</script>

<style scoped>
.entity-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  border: 1px solid transparent;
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

.entity-card.still {
  animation: none;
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

.entity-card:has(.entity-open:focus-visible) {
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

.entity-play:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

/* The title is the card's one keyboard stop for "open"; the card itself handles mouse clicks. */
.entity-open {
  display: block;
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  outline: none;
}

.entity-title {
  display: block;
  font-weight: 600;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.entity-subtitle,
.entity-tag {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.entity-tag {
  font-family: var(--font-mono);
  letter-spacing: 0.02em;
}
</style>
