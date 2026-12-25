<template>
  <div class="youtube-view">
    <PageHeader :title="t('youtube.title')" />

    <input
      v-model="query"
      type="search"
      class="yt-search"
      :placeholder="t('youtube.search')"
      :aria-label="t('youtube.search')"
    />

    <p v-if="error" class="yt-note" role="alert">{{ t(`youtube.error.${error}`) }}</p>
    <p v-else-if="loading" class="yt-note" role="status">{{ t("youtube.searching") }}</p>
    <p v-else-if="searched && !tracks.length" class="yt-note">{{ t("youtube.empty") }}</p>
    <p v-else-if="!searched" class="yt-note">{{ t("youtube.hint") }}</p>

    <ul v-if="tracks.length && !error" class="yt-list">
      <li v-for="(track, i) in tracks" :key="`${track.video_id}-${i}`">
        <button
          type="button"
          class="yt-row"
          :class="{ playing: player.currentTrack?.file_path === track.file_path }"
          :aria-current="player.currentTrack?.file_path === track.file_path ? 'true' : undefined"
          @click="play(i)"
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
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import PageHeader from "./ui/PageHeader.vue"
import Cover from "./ui/Cover.vue"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"

const { t } = useI18n()
const player = usePlayerStore()

const query = ref("")
const tracks = ref([])
const loading = ref(false)
const searched = ref(false)
const error = ref("")
let timer = null
let latest = 0 // only the newest request may write

async function load(request) {
  const mine = ++latest
  loading.value = true
  error.value = ""
  const reply = await request().catch(() => ({ ok: false }))
  if (mine !== latest) return
  loading.value = false
  searched.value = true
  tracks.value = reply.ok ? reply.tracks : []
  error.value = reply.ok ? "" : reply.error === "unreachable" ? "unreachable" : "failed"
}

function clear() {
  latest++
  tracks.value = []
  loading.value = searched.value = false
  error.value = ""
}

watch(query, (value) => {
  clearTimeout(timer)
  const text = value.trim()
  if (!text) return clear()
  timer = setTimeout(() => load(() => window.api.youtube.search(text)), 300)
})
onBeforeUnmount(() => clearTimeout(timer))

// Plain copies: the queue is saved and sent across processes.
const play = (index) => player.playQueue(tracks.value.map((track) => ({ ...track })), index)
</script>

<style scoped>
.youtube-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.yt-search {
  max-width: 420px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid color-mix(in srgb, var(--text-tertiary) 40%, transparent);
  border-radius: var(--radius-md);
  background: var(--surface-1);
  color: var(--text-primary);
  font: inherit;
}

.yt-note {
  color: var(--text-secondary);
}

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
