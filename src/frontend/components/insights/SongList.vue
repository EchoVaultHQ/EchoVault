<template>
  <!-- the songs behind a genre, album or country: nothing plays until asked -->
  <section ref="root" tabindex="-1" class="song-list" :aria-label="title" @keydown.esc="emit('close')">
    <button v-if="backLabel" type="button" class="back" @click="emit('close')">
      <ChevronLeft :size="14" aria-hidden="true" /> {{ backLabel }}
    </button>
    <div class="head">
      <Cover v-if="cover" :src="coverSrc(cover)" :size="56" :thumb-width="112" />
      <PageHeader :title="title" :meta="meta">
      <template #actions>
        <button type="button" class="play-all" :disabled="!list.length" @click="playFrom(0)">
          <Play :size="14" aria-hidden="true" /> {{ t("insights.playAll") }}
        </button>
        <button type="button" class="shuffle" :disabled="!list.length" @click="shuffle">
          <Shuffle :size="14" aria-hidden="true" /> {{ t("playlist.shuffle") }}
        </button>
      </template>
      </PageHeader>
    </div>
    <TrackList
      :tracks="list"
      :current-track="player.currentTrack"
      :format-duration="formatTime"
      @select="select"
    />
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import { ChevronLeft, Play, Shuffle } from "@lucide/vue"
import Cover from "../ui/Cover.vue"
import PageHeader from "../ui/PageHeader.vue"
import TrackList from "../TrackList.vue"
import { usePlayerStore } from "../../store/player.js"
import { coverSrc } from "../../utils/sourcePath.js"
import { formatTime } from "../../utils/playerUtils.js"
import { playOrder, playable } from "./library.js"

const props = defineProps({
  title: { type: String, required: true },
  tracks: { type: Array, default: () => [] },
  source: { type: String, required: true }, // marks the queue as coming from here
  subtitle: { type: String, default: "" },
  cover: { type: String, default: null },
  backLabel: { type: String, default: "" },
})
const emit = defineEmits(["close"])

const { t } = useI18n()
const player = usePlayerStore()
const root = ref(null)

// saved covers are file paths (local, Apple) or web addresses (YouTube)
const list = computed(() =>
  playable(playOrder(props.tracks))
)

async function playFrom(index) {
  player.clearQueue()
  player.queueSource = props.source
  await player.playQueue(list.value, index)
}
const meta = computed(() => [props.subtitle, t("insights.trackCount", list.value.length)].filter(Boolean).join(" · "))
function shuffle() {
  if (!player.shuffleEnabled) player.toggleShuffle()
  playFrom(Math.floor(Math.random() * list.value.length))
}
const select = (track) => playFrom(list.value.findIndex((s) => s.file_path === track.file_path))

onMounted(() => root.value?.focus({ preventScroll: true }))
</script>

<style scoped>
.song-list {
  position: absolute;
  inset: 0;
  z-index: 5;
  overflow: auto;
  padding: 20px 24px;
  background: var(--surface-1);
}
.play-all {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--surface-3);
  border-radius: 999px;
  padding: 6px 14px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.play-all {
  border-color: transparent;
  background: var(--accent);
  color: var(--accent-contrast);
  font-weight: 600;
}
.song-list:focus {
  outline: none;
}
button:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.back {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  margin-bottom: var(--space-2);
  padding: var(--space-1) var(--space-2) var(--space-1) 0;
  border: 0;
  background: none;
  color: var(--text-secondary);
  font: inherit;
  cursor: pointer;
}
.back:hover {
  color: var(--text-primary);
}
.head {
  position: sticky;
  top: -20px; /* flush with the scroller's edge, over its padding */
  z-index: 5;
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding-block: var(--space-2);
  background: var(--content-bg);
}
.head > :last-child {
  flex: 1;
  min-width: 0;
}
.back:focus-visible,
.shuffle:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.shuffle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--surface-3);
  border-radius: var(--radius-full);
  background: none;
  color: var(--text-primary);
  font: inherit;
  cursor: pointer;
}
/* one sticky bar here: the title and its actions, not the column names too */
.song-list :deep(.track-table th) {
  position: static;
}
</style>
