<template>
  <ul class="yt-list">
    <li v-for="(track, i) in tracks" :key="`${track.video_id}-${i}`">
      <button
        type="button"
        class="yt-row"
        :class="{ playing: player.currentTrack?.file_path === track.file_path }"
        :aria-current="player.currentTrack?.file_path === track.file_path ? 'true' : undefined"
        @click="emit('play', i)"
      >
        <Cover :src="track.cover || ''" alt="" :size="44" radius="sm" />
        <span class="yt-meta">
          <span class="yt-title">{{ track.title }}</span>
          <span class="yt-artist">{{ track.artist }}</span>
        </span>
        <span class="yt-album">{{ track.album }}</span>
        <span class="yt-time">{{ track.duration ? formatTime(track.duration) : "" }}</span>
      </button>
    </li>
  </ul>
</template>

<script setup>
import Cover from "./ui/Cover.vue"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"

defineProps({ tracks: { type: Array, required: true } })
const emit = defineEmits(["play"])
const player = usePlayerStore()
</script>

<style scoped>
.yt-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.yt-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 2fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  color: var(--text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.yt-row:hover {
  background: color-mix(in srgb, var(--text-primary) 8%, transparent);
}

.yt-row.playing .yt-title {
  color: var(--accent);
}

.yt-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.yt-title,
.yt-artist,
.yt-album {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.yt-artist,
.yt-album,
.yt-time {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}
</style>
