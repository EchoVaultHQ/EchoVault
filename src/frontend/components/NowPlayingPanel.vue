<template>
  <div class="now-playing">
    <ShaderBackground variant="clouds" :intensity="0.26" />
    <Cover
      class="np-cover"
      :src="player.currentTrack?.coverDataUrl || ''"
      :alt="player.currentTrack?.title || ''"
      radius="lg"
      shared-name="now-playing-cover"
    />
    <div class="np-meta">
      <h2 class="np-title t-display-lg">
        {{ player.currentTrack?.title || t("labels.noTrackSelected") }}
      </h2>
      <p class="np-artist">{{ player.currentTrack?.artist || t("labels.unknownArtist") }}</p>
      <div class="np-badges">
        <FormatBadge :track="player.currentTrack" />
        <SignalChip />
      </div>
    </div>

    <section class="up-next">
      <h3 class="t-caption up-next-title">{{ t("panel.upNext") }}</h3>
      <p v-if="!upNext.length" class="empty-hint">{{ t("panel.nothingNext") }}</p>
      <button
        v-for="(track, i) in upNext"
        :key="`${i}-${track.id ?? track.file_path}`"
        class="up-next-row"
        @click="playSongFromQueue(track)"
      >
        <Cover :src="track.coverDataUrl || ''" :size="40" radius="sm" :thumb-width="96" />
        <span class="row-text">
          <span class="row-title">{{ track.title }}</span>
          <span class="row-artist">{{ track.artist }}</span>
        </span>
      </button>
    </section>
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { usePlayerStore } from "../store/player.js"
import { useQueueManagement } from "../utils/playerUtils.js"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import SignalChip from "./ui/SignalChip.vue"

const { t } = useI18n()
const player = usePlayerStore()
const { playSongFromQueue } = useQueueManagement(player)

const upNext = computed(() => {
  const start = (player.currentIndex ?? -1) + 1
  return (player.queue ?? []).slice(start, start + 3)
})
</script>

<style scoped>
.now-playing {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-4);
  overflow-y: auto;
  height: 100%;
}

.np-cover {
  width: 100%;
  box-shadow: var(--elev-3);
}

.np-meta {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.np-title {
  margin: 0;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.np-artist {
  margin: 0;
  color: var(--text-secondary);
}

.np-badges {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-1);
}

.up-next {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.up-next-title {
  margin: 0;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.up-next-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2);
  border-radius: var(--radius-md);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out);
}

.up-next-row:hover {
  background: var(--accent-soft);
}

.row-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.row-title,
.row-artist {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-title {
  font-weight: 500;
}

.row-artist {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.empty-hint {
  margin: 0;
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
}
</style>
