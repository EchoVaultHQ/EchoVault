<template>
  <div class="library-page">
    <PageHeader :title="t('nav.library')" :meta="meta">
      <template #actions>
        <Select
          v-model="albumSort"
          pill
          :options="sortOptions"
          :aria-label="t('library.sort.label')"
        />
      </template>
    </PageHeader>

    <p class="sr-only" role="status" aria-live="polite">
      {{ loaded && !loadError ? t("library.albumCount", albums.length) : "" }}
    </p>

    <EmptyState v-if="loadError" :title="t('library.loadFailed')">
      <template #actions>
        <BaseButton variant="primary" @click="reload">{{ t("library.retry") }}</BaseButton>
      </template>
    </EmptyState>

    <EmptyState
      v-else-if="loaded && totalTracks === 0"
      :title="t('library.emptyTitle')"
      :description="t('library.emptyText')"
    >
      <template #actions>
        <BaseButton variant="primary" @click="router.push('/media')">
          {{ t("library.addFolderCta") }}
        </BaseButton>
      </template>
    </EmptyState>

    <div v-else-if="!loaded" class="albums-grid" aria-busy="true">
      <div v-for="n in 12" :key="n" class="album-placeholder" aria-hidden="true">
        <Skeleton height="auto" radius="var(--radius-md)" class="placeholder-art" />
        <Skeleton width="70%" height="14px" />
        <Skeleton width="45%" height="12px" />
      </div>
    </div>

    <div v-else class="albums-grid">
      <EntityCard
        v-for="(album, i) in sortedAlbums"
        :key="album.key"
        :cover="album.cover"
        :title="album.name"
        :subtitle="album.artist"
        :tag="album.format"
        :play-label="t('playlist.play')"
        :index="i"
        @contextmenu="openMenu($event, () => album.tracks)"
        @open="openAlbum(album)"
        @play="playAlbum(album)"
      />
    </div>
  </div>
</template>

<script setup>
import { useCollectionMenu } from "../utils/collectionMenu.js"
import { albumKey, albumOrder, albumOwner, albumRoute } from "../utils/album.js"
import { ref, computed, watch, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { describeFormat } from "../utils/audioFormat.js"
import BaseButton from "./ui/BaseButton.vue"
import EmptyState from "./ui/EmptyState.vue"
import EntityCard from "./ui/EntityCard.vue"
import PageHeader from "./ui/PageHeader.vue"
import Select from "./ui/Select.vue"
import Skeleton from "./ui/Skeleton.vue"

const openMenu = useCollectionMenu()

const { t } = useI18n()
const router = useRouter()
const player = usePlayerStore()

const SORT_KEYS = ["recent", "az", "artist"]
const SORT_STORE_KEY = "libraryAlbumSort"

const allTracks = ref([])
const loaded = ref(false)
const loadError = ref(false)

const savedSort = typeof localStorage !== "undefined" ? localStorage.getItem(SORT_STORE_KEY) : null
const albumSort = ref(SORT_KEYS.includes(savedSort) ? savedSort : "recent")
watch(albumSort, (k) => {
  try {
    localStorage.setItem(SORT_STORE_KEY, k)
  } catch {
    // storage unavailable: the choice just doesn't persist
  }
})

const sortOptions = computed(() =>
  SORT_KEYS.map((k) => ({ value: k, label: t(`library.sort.${k}`) }))
)

const totalTracks = computed(() => allTracks.value.length)

// One-line fidelity summary for an album: the codec when uniform ("FLAC"),
// with bit depth / sample rate when the track carries them; otherwise "Mixed formats".
function albumFormat(tracks) {
  const infos = tracks.map(describeFormat).filter((i) => i.tier !== "unknown")
  if (!infos.length) return ""
  const codecs = new Set(infos.map((i) => i.codec))
  if (codecs.size > 1) return t("library.mixedFormats")
  const first = infos[0]
  const detail = infos.every((i) => i.detail === first.detail) && /bit/.test(first.detail) ? first.detail : ""
  return detail ? `${first.codec} · ${detail}` : first.codec
}

// --- Albums grid derived client-side (no getAlbums API) ---
const albums = computed(() => {
  const byName = new Map()
  for (const track of allTracks.value) {
    if (!track.album) continue
    const key = albumKey(track)
    let entry = byName.get(key)
    if (!entry) {
      entry = {
        key,
        name: track.album,
        artist: track.artist || t("labels.unknownArtist"),
        cover: track.coverDataUrl,
        tracks: [],
        latestId: track.id,
      }
      byName.set(key, entry)
    }
    entry.tracks.push(track)
    if (!entry.cover && track.coverDataUrl) entry.cover = track.coverDataUrl
    if (track.id > entry.latestId) entry.latestId = track.id
  }
  return Array.from(byName.values(), (a) => ({ ...a, tracks: a.tracks.sort(albumOrder), format: albumFormat(a.tracks) }))
})

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

const sortedAlbums = computed(() => {
  const list = [...albums.value]
  if (albumSort.value === "az") {
    list.sort((a, b) => collator.compare(a.name, b.name))
  } else if (albumSort.value === "artist") {
    list.sort((a, b) => collator.compare(a.artist, b.artist))
  } else {
    list.sort((a, b) => b.latestId - a.latestId)
  }
  return list
})

const meta = computed(() => {
  if (!loaded.value || loadError.value || !albums.value.length) return ""
  return [
    t("library.albumCount", albums.value.length),
    t("library.trackCount", totalTracks.value),
  ].join(" · ")
})

async function loadTracks() {
  try {
    const tracks = (await window.api.getTracks()) || []
    allTracks.value = tracks.map(attachCoverUrl)
    loadError.value = false
  } catch (err) {
    window.api.error?.(`library :: load failed | ${err?.message || err}`)
    loadError.value = true
  } finally {
    loaded.value = true
  }
}

function reload() {
  loaded.value = false
  loadError.value = false
  loadTracks()
}

function openAlbum(album) {
  router.push(albumRoute(album.tracks[0]))
}

// Hover-play: queue the whole album and start from its first track.
function playAlbum(album) {
  if (!album.tracks.length) return
  player.clearQueue()
  player.queue = album.tracks.map((x) => ({ ...x }))
  player.queueSource = `library-album-${album.name}-${albumOwner(album.tracks[0])}`
  player.currentIndex = 0
  player.setTrack(player.queue[0], false)
}

onMounted(loadTracks)
</script>

<style scoped>
.library-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 100%;
}

.albums-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-1);
  margin: 0 calc(var(--space-3) * -1);
}

.album-placeholder {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
}

.placeholder-art {
  aspect-ratio: 1;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
</style>
