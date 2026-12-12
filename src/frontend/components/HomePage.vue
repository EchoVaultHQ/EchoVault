<template>
  <div class="home-page">
    <header class="home-header glow-hero has-shader" :style="featuredStyle">
      <ShaderBackground variant="clouds" :tint="tintRgb" :intensity="0.34" />
      <h1 class="greeting-text">{{ greeting }}</h1>
      <p v-if="stats.totalTracks > 0" class="library-stats">
        {{ stats.totalTracks }} {{ t("labels.tracks") }} · {{ stats.totalArtists }}
        {{ t("nav.artists") }} · {{ stats.totalAlbums }} {{ t("library.albums") }}
      </p>
    </header>

    <section v-if="stats.totalTracks > 0" class="stat-tiles" aria-label="Library stats">
      <StatTile
        v-for="(tile, i) in statTiles"
        :key="tile.key"
        :icon="tile.icon"
        :value="tile.value"
        :label="tile.label"
        :tone="tile.tone"
        :index="i"
      />
    </section>

    <section v-if="featured && folders.length" class="featured" :style="featuredStyle">
      <ShaderBackground variant="rings" :tint="tintRgb" :intensity="0.3" :fade="false" />
      <Cover
        class="featured-cover"
        :src="featured.track.coverDataUrl || ''"
        :alt="featured.track.title"
        :size="176"
        radius="lg"
        :thumb-width="384"
      />
      <div class="featured-info">
        <p class="featured-kicker">{{ featuredIsPlaying ? t("home.nowPlaying") : t("home.continue") }}</p>
        <h2 class="featured-title">{{ featured.track.title }}</h2>
        <p class="featured-artist">{{ featured.track.artist || t("labels.unknownArtist") }}</p>
        <div class="featured-actions">
          <button class="featured-play" type="button" @click="onFeaturedClick">
            <Pause v-if="featuredIsPlaying" :size="18" fill="currentColor" />
            <Play v-else :size="18" fill="currentColor" />
            <span>{{ featuredIsPlaying ? t("home.pause") : t("playlist.play") }}</span>
          </button>
          <FormatBadge :track="featured.track" />
        </div>
      </div>
    </section>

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
import ShaderBackground from "./ui/ShaderBackground.vue"
import { ref, computed, onMounted, watch } from "vue"
import { Play, Pause, Music, Users, Disc3, ListMusic } from "@lucide/vue"
import StatTile from "./ui/StatTile.vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { useProfileStore } from "../store/profile.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import Shelf from "./ui/Shelf.vue"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import { extractPalette } from "../utils/palette.js"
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

const statTiles = computed(() => [
  { key: "tracks", icon: Music, value: stats.value.totalTracks, label: t("labels.tracks"), tone: "#4f9cf5" },
  { key: "artists", icon: Users, value: stats.value.totalArtists, label: t("nav.artists"), tone: "#3fcf6e" },
  { key: "albums", icon: Disc3, value: stats.value.totalAlbums, label: t("library.albums"), tone: "#e5b84a" },
  { key: "playlists", icon: ListMusic, value: playlists.value.length, label: t("nav.filter.playlists"), tone: "#a78bfa" },
])

const quickPlaylists = computed(() => playlists.value.slice(0, 12))

// Shelves with nothing in them are dropped so no orphan headings appear.
const trackShelves = computed(() =>
  [
    { id: "jump-back-in", title: t("home.jumpBackIn"), tracks: jumpBackIn.value },
    { id: "recently-added", title: t("home.recentlyAdded"), tracks: recentlyAdded.value },
    { id: "most-played", title: t("home.mostPlayed"), tracks: mostPlayed.value },
  ].filter((s) => s.tracks.length)
)

// The banner features the first track of the first non-empty shelf.
const featured = computed(() => {
  const shelf = trackShelves.value[0]
  return shelf ? { shelf, track: shelf.tracks[0] } : null
})

// True while the banner's track is the one currently audible.
const featuredIsPlaying = computed(
  () =>
    !!featured.value &&
    player.isPlaying &&
    !!player.currentTrack?.file_path &&
    player.currentTrack.file_path === featured.value.track.file_path
)

// Banner button: pause/resume if its track is already loaded, otherwise start it.
function onFeaturedClick() {
  const f = featured.value
  if (!f) return
  if (player.currentTrack?.file_path === f.track.file_path) {
    player.togglePlay()
  } else {
    playFromShelf(f.shelf, f.track)
  }
}

const palette = ref(null)
let paletteToken = 0
watch(
  () => featured.value?.track?.cover,
  async (cover) => {
    const mine = ++paletteToken
    const p = cover ? await extractPalette(cover) : null
    if (mine === paletteToken) palette.value = p
  },
  { immediate: true }
)
const tintRgb = computed(() => {
  const c = palette.value?.vibrant
  return c ? `${c.r}, ${c.g}, ${c.b}` : ""
})
const featuredStyle = computed(() => {
  const c = palette.value?.vibrant
  return c ? { "--tint": `${c.r}, ${c.g}, ${c.b}` } : {}
})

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
  gap: var(--space-2);
  /* bleed the glow to the card edges, keep text aligned with the shelves */
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  padding: var(--space-8) calc(var(--space-5) + var(--space-3)) var(--space-5);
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
  align-self: flex-start;
  margin: 0;
  padding: 4px 12px;
  border-radius: var(--radius-full);
  background: var(--surface-1);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-secondary);
}

.stat-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--space-3);
  margin: 0 var(--space-3);
}

.featured {
  --tint: 120, 120, 120;
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-5);
  margin: 0 var(--space-3); /* line up with the greeting and shelf art */
  padding: var(--space-5);
  border-radius: var(--radius-xl);
  background:
    radial-gradient(120% 140% at 0% 0%, rgba(var(--tint), 0.32), transparent 60%),
    var(--surface-2);
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-float);
  isolation: isolate;
  overflow: hidden;
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.featured-cover {
  flex: none;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55);
}

.featured-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.featured-kicker {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.featured-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2rem, 3.4vw, 3.25rem);
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.featured-artist {
  margin: 0;
  font-size: 1.05rem;
  color: var(--text-secondary);
}

.featured-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.featured-play {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 44px;
  padding: 0 var(--space-4);
  border: none;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-contrast);
  font-weight: 700;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out);
}

.featured-play:hover {
  transform: scale(1.04);
}

.featured-play:active {
  transform: scale(0.97);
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
