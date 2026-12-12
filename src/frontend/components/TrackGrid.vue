<template>
  <div class="grid-view">
    <div
      v-for="track in tracks"
      :key="track.id"
      class="track-card"
      :class="{ playing: currentTrack?.file_path === track.file_path }"
    >
      <div class="card-cover">
        <img
          v-if="track.coverDataUrl"
          :src="track.coverDataUrl"
          :alt="track.title"
        />
        <img
          v-else
          src="../assets/images/default-cover.svg"
          :alt="track.title"
        />

        <div class="play-overlay">
          <button class="play-btn" @click.stop="emit('select', track)">
            <i class="fas fa-play"></i>
          </button>
        </div>
      </div>

      <div class="card-info">
        <div class="card-title">{{ track.title }}</div>
        <div class="card-artist">{{ track.artist }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  tracks: {
    type: Array,
    required: true,
  },
  currentTrack: {
    type: Object,
    default: null,
  },
})

const emit = defineEmits(["select"])
</script>

<style scoped>
.grid-view {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-1);
  margin: 0 calc(var(--space-3) * -1);
}

/* Matches ui/EntityCard: hairline lift card, circular play, mono artist */
.track-card {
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
    border-color var(--dur-fast) var(--ease-out),
    transform var(--dur-base) var(--ease-out),
    box-shadow var(--dur-base) var(--ease-out);
  animation: rise-in var(--dur-base) var(--ease-out) backwards;
}

.track-card:nth-child(2) { animation-delay: 30ms; }
.track-card:nth-child(3) { animation-delay: 60ms; }
.track-card:nth-child(4) { animation-delay: 90ms; }
.track-card:nth-child(5) { animation-delay: 120ms; }
.track-card:nth-child(6) { animation-delay: 150ms; }
.track-card:nth-child(n + 7) { animation-delay: 180ms; }

.track-card:hover {
  background: var(--surface-2);
  border-color: var(--border-strong);
  transform: translateY(-3px);
  box-shadow: var(--shadow-float);
}

.track-card:active {
  transform: translateY(0) scale(0.98);
}

.card-cover {
  position: relative;
  margin-bottom: var(--space-2);
  border-radius: var(--radius-md);
  overflow: hidden;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06), 0 8px 24px rgba(0, 0, 0, 0.35);
}

.card-cover img {
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  display: block;
  transition: transform var(--dur-slow) var(--ease-out);
}

.track-card:hover .card-cover img {
  transform: scale(1.05);
}

/* Play button sits bottom-right and springs in on hover */
.play-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  padding: var(--space-2);
  pointer-events: none;
}

.play-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--accent);
  border: none;
  color: var(--accent-contrast);
  cursor: pointer;
  display: grid;
  place-items: center;
  pointer-events: auto;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
  opacity: 0;
  transform: translateY(8px);
  transition:
    opacity var(--dur-base) var(--ease-out),
    transform var(--dur-base) var(--ease-spring);
}

.track-card:hover .play-btn,
.track-card:focus-within .play-btn {
  opacity: 1;
  transform: translateY(0);
}

.play-btn:hover {
  transform: scale(1.08);
}

.card-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.card-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-artist {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.02em;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.track-card.playing {
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-1));
  border-color: var(--accent);
  box-shadow: 0 8px 24px -14px var(--accent);
}
</style>
