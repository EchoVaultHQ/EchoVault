<template>
  <div class="source-view">
    <PageHeader :title="title" :meta="meta">
      <template v-if="id === 'local' || source?.capabilities.includes('sync')" #actions>
        <BaseButton v-if="id === 'local'" size="sm" @click="router.push('/media')">{{ t("nav.media") }}</BaseButton>
        <BaseButton v-else size="sm" :loading="source.status === 'syncing'" @click="sources.sync(Number(source.id))">{{ t("sources.syncNow") }}</BaseButton>
      </template>
    </PageHeader>

    <Tabs v-model="tab" :items="tabs" variant="underline" class="source-sections" />

    <p v-if="loaded && !tracks.length" class="empty">{{ t("sources.empty") }}</p>

    <TrackList
      v-else-if="tab === 'songs'"
      selectable
      v-model:selected="selectedIds"
      :tracks="tracks"
      :currentTrack="player.currentTrack"
      :formatDuration="formatTime"
      show-format
      @select="play"
    />

    <ul v-else class="grid">
      <li v-for="(card, i) in cards" :key="card.key">
        <EntityCard
          :cover="card.cover"
          :title="card.title"
          :subtitle="card.subtitle"
          :round="tab === 'artists'"
          :playable="false"
          :index="i"
          @contextmenu="openMenu($event, () => songsOf(card))"
          @open="router.push(card.to)"
        />
      </li>
    </ul>
    <SelectionBar v-if="tab === 'songs'" :tracks="selectedTracks" @clear="selectedIds = []" />
  </div>
</template>

<script setup>
import { showArtists } from "../utils/artistLinks.js"
import SelectionBar from "./SelectionBar.vue"
import { useSelection } from "../utils/useSelection.js"
import { useCollectionMenu } from "../utils/collectionMenu.js"
import { albumKey, albumOrder, albumRoute } from "../utils/album.js"
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { useSourcesStore } from "../store/sources.js"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import TrackList from "./TrackList.vue"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import EntityCard from "./ui/EntityCard.vue"
import Tabs from "./ui/Tabs.vue"

const openMenu = useCollectionMenu()

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const sources = useSourcesStore()
const player = usePlayerStore()

const id = computed(() => String(route.params.id || ""))
const source = computed(() => sources.sources.find((s) => s.id === id.value))
const title = computed(() => source.value?.name || t("sources.local"))

const tracks = ref([])
const loaded = ref(false)
const tab = ref("songs")
const tabs = computed(() => ["songs", "albums", "artists"].map((key) => ({ id: key, label: t(`sources.${key}`) })))

const STATUS_KEYS = { offline: "sources.offline", "signed-out": "sources.signedOut", syncing: "sources.syncing" }
const meta = computed(() =>
  [STATUS_KEYS[source.value?.status] && t(STATUS_KEYS[source.value.status]), t("sources.count", { count: tracks.value.length })]
    .filter(Boolean)
    .join(" · "),
)

function group(keyOf, cardOf) {
  const seen = new Map()
  for (const track of tracks.value) {
    const key = keyOf(track)
    if (key && !seen.has(key)) seen.set(key, { key, cover: track.coverUrl || "", ...cardOf(track) })
  }
  return [...seen.values()].sort((a, b) => a.title.localeCompare(b.title))
}
const cards = computed(() =>
  tab.value === "albums"
    ? group((x) => x.album && albumKey(x), (x) => ({ title: x.album, subtitle: showArtists(x.album_artist || x.artist), to: albumRoute(x) }))
    : group((x) => x.artist_id, (x) => ({ title: x.artist?.split(";")[0].trim() || "", subtitle: "", to: `/artists/${x.artist_id}` })),
)

const { selectedIds, selected: selectedTracks } = useSelection(tracks)

const songsOf = (card) =>
  tab.value === "albums"
    ? tracks.value.filter((x) => x.album && albumKey(x) === card.key).sort(albumOrder)
    : tracks.value.filter((x) => x.artist_id === card.key)

// A slow answer for the source you left must not replace the one you are on.
let requestId = 0
async function refresh() {
  const mine = ++requestId
  try {
    const rows = (await window.api.getSourceTracks(id.value)) || []
    if (mine !== requestId) return
    tracks.value = rows.map(attachCoverUrl)
  } catch (err) {
    window.api.warn?.(`source view :: load failed: ${err?.message || err}`)
  }
  loaded.value = true
}

function play(track) {
  player.clearQueue()
  player.queue = tracks.value.map((x) => ({ ...x }))
  player.queueSource = `source-${id.value}`
  const index = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (index < 0) return player.setTrack(track)
  player.currentIndex = index
  player.setTrack(player.queue[index], false)
}

let stop = null
onMounted(() => {
  sources.load()
  refresh()
  stop = window.api.onLibraryChanged?.(refresh)
})
onBeforeUnmount(() => stop?.())
watch(id, () => {
  tracks.value = []
  loaded.value = false
  refresh()
})
watch(
  () => player.likedUpdated,
  () => {
    const row = tracks.value.find((x) => x.id === player.currentTrack?.id)
    if (row) row.isLiked = player.currentTrack.isLiked
  },
)
</script>

<style scoped>
.source-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.source-sections {
  align-self: flex-start;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
  gap: var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}

.empty {
  color: var(--text-secondary);
}
</style>
