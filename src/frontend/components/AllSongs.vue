<template>
  <div class="songs-page">
    <PageHeader :title="t('tracks.all')" :meta="metaLine">
    </PageHeader>

    <div v-if="searchActive && loaded && !loadFailed && tracks.length" class="search-status" role="status">
      <span>{{ t("songs.resultsFor", { count: tracks.length, query: searchQuery }) }}</span>
      <BaseButton size="sm" variant="ghost" @click="search.setQuery('')">{{ t("songs.clearSearch") }}</BaseButton>
    </div>

    <div v-if="!loaded" class="songs-loading" aria-busy="true">
      <Skeleton v-for="n in 10" :key="n" height="52px" radius="var(--radius-md)" />
    </div>

    <template v-else>
      <div v-if="loadFailed" class="load-error" role="alert">
        <span>{{ t("songs.loadError") }}</span>
        <BaseButton size="sm" @click="refresh">{{ t("home.retry") }}</BaseButton>
      </div>

      <EmptyState
        v-else-if="!tracks.length && searchActive"
        :title="t('search.noResults')"
        :description="t('songs.noMatches', { query: searchQuery })"
      >
        <template #icon><SearchX :size="40" /></template>
        <template #actions>
          <BaseButton @click="search.setQuery('')">{{ t("songs.clearSearch") }}</BaseButton>
        </template>
      </EmptyState>

      <EmptyState
        v-else-if="!tracks.length"
        :title="t('library.emptyTitle')"
        :description="t('library.emptyText')"
      >
        <template #icon><Music :size="40" /></template>
        <template #actions>
          <BaseButton variant="primary" @click="router.push('/media')">{{ t("home.import.addFolder") }}</BaseButton>
        </template>
      </EmptyState>

      <TrackList
        v-else
        v-model:selected="selectedIds"
        sortable
        selectable
        show-format
        :tracks="sortedTracks"
        :sort-field="sortField"
        :sort-direction="sortDirection"
        :currentTrack="player.currentTrack"
        :formatDuration="formatTime"
        @sort="toggleSort"
        @select="playCurrentTrack"
      />
    </template>

    <SelectionBar :tracks="selectedTracks" @clear="selectedIds = []" />
  </div>
</template>

<script setup>
import SelectionBar from "./SelectionBar.vue"
import { useSelection } from "../utils/useSelection.js"
import { ref, computed, onMounted, watch } from "vue"
import { useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { Music, SearchX } from "@lucide/vue"
import PageHeader from "./ui/PageHeader.vue"
import EmptyState from "./ui/EmptyState.vue"
import BaseButton from "./ui/BaseButton.vue"
import Skeleton from "./ui/Skeleton.vue"
import TrackList from "./TrackList.vue"
import { useSearchStore } from "../store/search.js"
import { usePlayerStore } from "../store/player.js"
import { useEnhanceStore } from "../store/enhance.js"
import { useTrackSort } from "../utils/useTrackSort.js"
import { formatTime } from "../utils/playerUtils.js"
import { attachCoverUrl } from "../utils/trackFormat.js"

const { t } = useI18n()
const router = useRouter()
const search = useSearchStore()
const player = usePlayerStore()
const enhance = useEnhanceStore()

const tracks = ref([])
const loaded = ref(false)
const loadFailed = ref(false)

const { sortField, sortDirection, sortedTracks, toggleSort } = useTrackSort(tracks, "echovault-sort-all-songs")
const { selectedIds, selected: selectedTracks } = useSelection(sortedTracks)

const searchQuery = computed(() => search.query.trim())
const searchActive = computed(() => searchQuery.value.length > 0)

const metaLine = computed(() => {
  if (!tracks.value.length) return ""
  const minutes = Math.round(tracks.value.reduce((sum, x) => sum + (x.duration || 0), 0) / 60)
  const hours = Math.floor(minutes / 60)
  const duration =
    hours > 0
      ? t("songs.totalDuration", { hours: hours.toLocaleString(), minutes: minutes % 60 })
      : t("songs.totalMinutes", { minutes })
  return `${t("tracks.count", tracks.value.length)} · ${duration}`
})

/* === Loading: one guarded path, so a stale response can never overwrite a newer one === */

let requestId = 0

async function refresh() {
  const mine = ++requestId
  loadFailed.value = false
  try {
    const query = search.query.trim()
    const rows = query ? await window.api.searchTracks(query) : await window.api.getTracks()
    if (mine !== requestId) return
    tracks.value = (rows || []).map(attachCoverUrl)
    primePlayer()
  } catch {
    if (mine !== requestId) return
    loadFailed.value = true
  }
  loaded.value = true
}

// First visit with nothing loaded in the player: cue up the first song in the order shown.
function primePlayer() {
  if (Object.keys(player.currentTrack ?? {}).length !== 0) return
  const first = sortedTracks.value[0]
  if (!first) return
  player.clearQueue()
  player.queue = sortedTracks.value.map((x) => ({ ...x }))
  player.currentIndex = 0
  player.currentTrack = { ...first }
  player.queueSource = "all"
}

onMounted(refresh)
watch(() => search.query, refresh)
// Reload the list when an enhancement finishes so the new FLAC appears.
watch(() => enhance.completedCount, refresh)

// Patch the liked flag in place so the row's liked icon updates immediately.
watch(
  () => player.likedUpdated,
  () => {
    const current = player.currentTrack
    if (!current?.id) return
    const row = tracks.value.find((x) => x.id === current.id)
    if (row) row.isLiked = current.isLiked
  }
)

/* === Playback queue follows what is on screen === */

watch(sortedTracks, (list) => {
  if (player.queueSource !== "all" || player.shuffleEnabled) return
  const current = player.currentTrack?.file_path
  const at = current ? list.findIndex((x) => x.file_path === current) : -1
  // while searching, a result list that no longer holds the playing song leaves its queue alone
  if (at === -1 && searchActive.value) return
  player.queue = list.map((x) => ({ ...x }))
  player.currentIndex = at === -1 ? 0 : at
})

function playCurrentTrack(track) {
  const inQueue = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (player.queueSource !== "all" || inQueue === -1) {
    player.clearQueue()
    player.queue = sortedTracks.value.map((x) => ({ ...x }))
    player.queueSource = "all"
  }

  const index = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}
</script>

<style scoped>
.songs-page {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  color: var(--text-primary);
}

/* the title block hugs the table instead of leaving a tall empty band above it */
.songs-page :deep(.page-header) {
  padding-bottom: var(--space-1);
}

.search-status,
.load-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-lg);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.load-error {
  border: 1px solid var(--border-strong);
  background: var(--surface-1);
}

.songs-loading {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

</style>
