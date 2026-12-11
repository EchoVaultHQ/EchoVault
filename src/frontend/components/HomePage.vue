<template>
  <div class="home-page">
    <header class="home-header">
      <h1 class="greeting-text">{{ greeting }}</h1>
      <p v-if="stats.totalTracks > 0" class="library-stats">
        {{ stats.totalTracks }} {{ t("labels.tracks") }} · {{ stats.totalArtists }}
        {{ t("nav.artists") }} · {{ stats.totalAlbums }} {{ t("library.albums") }}
      </p>
    </header>

    <section v-if="folders.length === 0" class="empty-state">
      <i class="fas fa-music empty-icon"></i>
      <h2>Your library is empty</h2>
      <p>Import a folder to start building your music collection.</p>
    </section>

    <div v-else class="home-body">
      <Shelf v-for="s in trackShelves" :key="s.id" :data-shelf="s.id" :title="s.title">
        <EntityCard
          v-for="(track, i) in s.tracks"
          :key="track.id"
          :cover="track.coverDataUrl"
          :title="track.title"
          :subtitle="track.artist || t('labels.unknownArtist')"
          :index="i"
          @open="playFromShelf(s, track)"
          @play="playFromShelf(s, track)"
        />
      </Shelf>

      <Shelf data-shelf="playlists" :title="t('home.yourPlaylists')">
        <EntityCard
          :title="t('liked.title')"
          :subtitle="t('home.autoPlaylist')"
          :playable="false"
          @open="router.push('/playlists/liked')"
        />
        <EntityCard
          v-for="(playlist, i) in quickPlaylists"
          :key="playlist.id"
          :cover="playlist.coverUrl"
          :title="playlist.name"
          :subtitle="`${playlist.track_count || 0} ${t('labels.tracks')}`"
          :playable="false"
          :index="i + 1"
          @open="router.push(`/playlists/${playlist.id}`)"
        />
      </Shelf>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { useProfileStore } from "../store/profile.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"

const { t } = useI18n()
const router = useRouter()
const player = usePlayerStore()
const playlistsStore = usePlaylistsStore()
const profile = useProfileStore()
const { playlists } = storeToRefs(playlistsStore)

const greeting = computed(() => {
  const hour = new Date().getHours()
  const key =
    hour >= 5 && hour < 12
      ? "morning"
      : hour >= 12 && hour < 17
        ? "afternoon"
        : hour >= 17 && hour < 21
          ? "evening"
          : "night"
  const base = t(`home.greeting.${key}`)
  return profile.username ? `${base}, ${profile.username}` : base
})

const folders = ref([])
const stats = ref({ totalTracks: 0, totalArtists: 0, totalAlbums: 0 })
const jumpBackIn = ref([])
const recentlyAdded = ref([])
const mostPlayed = ref([])

const quickPlaylists = computed(() => playlists.value.slice(0, 12))

// Shelves with nothing in them are dropped so no orphan headings appear.
const trackShelves = computed(() =>
  [
    { id: "jump-back-in", title: t("home.jumpBackIn"), tracks: jumpBackIn.value },
    { id: "recently-added", title: t("home.recentlyAdded"), tracks: recentlyAdded.value },
    { id: "most-played", title: t("home.mostPlayed"), tracks: mostPlayed.value },
  ].filter((s) => s.tracks.length)
)

async function safeList(fn, limit = 12) {
  try {
    const rows = await fn()
    return (rows || []).slice(0, limit).map(attachCoverUrl)
  } catch {
    return []
  }
}

async function loadStats() {
  const tracks = (await window.api.getTracks()) || []
  stats.value.totalTracks = tracks.length
  stats.value.totalAlbums = new Set(tracks.map((x) => x.album).filter(Boolean)).size
  stats.value.totalArtists = ((await window.api.getArtists()) || []).length
}

// Playing from a shelf queues that shelf, once; later clicks just move within it.
function playFromShelf(s, track) {
  const source = `home-${s.id}`
  if (player.queueSource !== source) {
    player.clearQueue()
    player.queue = s.tracks.map((x) => ({ ...x }))
    player.queueSource = source
  }
  const index = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

onMounted(async () => {
  folders.value = (await window.api.getFolders()) || []
  const [a, b, c] = await Promise.all([
    safeList(() => window.api.getRecentlyPlayed()),
    safeList(() => window.api.getRecentTracks()),
    safeList(() => window.api.getTopPlayedTracks()),
    loadStats(),
    playlistsStore.loadPlaylists(),
  ])
  jumpBackIn.value = a
  recentlyAdded.value = b
  mostPlayed.value = c
})
</script>

<style scoped>
.home-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  min-height: 100%;
}

.home-header {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-4) var(--space-3) 0;
}

.greeting-text {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.5rem, 4vw, 3.5rem);
  letter-spacing: -0.02em;
  line-height: 1.05;
  color: var(--text-primary);
}

.library-stats {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-tertiary);
}

.home-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-6);
  text-align: center;
  color: var(--text-secondary);
}

.empty-icon {
  font-size: 2.5rem;
  color: var(--text-tertiary);
}

.empty-state h2 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 2rem;
  color: var(--text-primary);
}
</style>
