<template>
  <div class="artists-page">
    <!-- Artist detail (driven by /artists/:id) -->
    <template v-if="artistId != null">
      <EmptyState v-if="loaded && !selectedArtist" :title="t('search.noResults')" />

      <template v-else-if="selectedArtist">
        <section class="artist-hero glow-hero has-shader">
          <ShaderBackground variant="rings" :intensity="0.3" />
          <button class="artist-back" type="button" :aria-label="t('common.back')" @click="router.push('/artists')">
            <ArrowLeft :size="18" />
          </button>
          <Cover
            class="artist-cover"
            :src="selectedArtist.coverDataUrl"
            :alt="selectedArtist.name"
            :size="180"
            radius="full"
            :thumb-width="384"
          />
          <div class="artist-info">
            <p class="artist-kicker">{{ t("nav.artists") }}</p>
            <h1 class="artist-name">{{ selectedArtist.name }}</h1>
            <p class="artist-meta">{{ artistTracks.length }} {{ t("labels.tracks") }}</p>
            <div class="artist-actions">
              <button class="artist-play" type="button" :disabled="!artistTracks.length" @click="playFromStart">
                <Play :size="18" fill="currentColor" />
                <span>{{ t("playlist.play") }}</span>
              </button>
              <button class="artist-shuffle" type="button" :disabled="!artistTracks.length" @click="shuffle">
                <Shuffle :size="18" />
                <span>{{ t("playlist.shuffle") }}</span>
              </button>
            </div>
          </div>
        </section>

        <TrackList
          :tracks="artistTracks"
          :currentTrack="player.currentTrack"
          :formatDuration="formatDuration"
          @select="playCurrentTrack"
        />
      </template>
    </template>

    <!-- Artist grid -->
    <template v-else>
      <div class="grid-hero glow-hero has-shader">
        <ShaderBackground variant="aurora" :intensity="0.28" />
        <PageHeader
          :title="t('nav.artists')"
          :meta="loaded ? `${filteredArtists.length} ${t('nav.artists').toLowerCase()}` : ''"
        />
      </div>
      <EmptyState v-if="loaded && !filteredArtists.length" :title="t('search.noResults')" />
      <div v-else class="artists-grid">
        <button
          v-for="(artist, i) in filteredArtists"
          :key="artist.id"
          type="button"
          class="artist-tile"
          :style="{ '--i': Math.min(i, 14) }"
          :aria-label="artist.name"
          @click="router.push(`/artists/${artist.id}`)"
        >
          <Cover
            class="tile-cover"
            :src="artist.coverDataUrl"
            :alt="artist.name"
            :size="240"
            radius="none"
            :thumb-width="384"
          />
          <span class="tile-scrim" aria-hidden="true"></span>
          <span class="tile-index" aria-hidden="true">{{ String(i + 1).padStart(2, "0") }}</span>
          <span class="tile-arrow" aria-hidden="true"><ArrowUpRight :size="16" /></span>
          <span class="tile-name">{{ artist.name }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { ref, computed, onMounted, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { ArrowLeft, ArrowUpRight, Play, Shuffle } from "@lucide/vue"
import { useSearchStore } from "../store/search.js"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import TrackList from "./TrackList.vue"
import Cover from "./ui/Cover.vue"
import EmptyState from "./ui/EmptyState.vue"
import PageHeader from "./ui/PageHeader.vue"

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const search = useSearchStore()
const player = usePlayerStore()

const artists = ref([])
const filteredArtists = ref([])
const artistTracks = ref([])
const loaded = ref(false)

const artistId = computed(() => route.params.id ?? null)
// Route params are strings; artist ids are numbers.
const selectedArtist = computed(
  () => artists.value.find((a) => String(a.id) === String(artistId.value)) || null
)

async function loadArtists() {
  artists.value = ((await window.api.getArtists()) || []).map(attachCoverUrl)
  filteredArtists.value = artists.value
  loaded.value = true
}

async function loadTracks() {
  const artist = selectedArtist.value
  if (!artist) {
    artistTracks.value = []
    return
  }
  const q = (search.query || "").trim()
  const rows = q
    ? await window.api.searchTracks({ query: q, artistId: artist.id })
    : await window.api.getTracksByArtist(artist.id)
  artistTracks.value = (rows || []).map(attachCoverUrl)
}

async function filterArtists() {
  const q = (search.query || "").trim()
  if (!q) {
    filteredArtists.value = artists.value
    return
  }
  filteredArtists.value = ((await window.api.searchArtists(q)) || []).map(attachCoverUrl)
}

watch([artistId, () => search.query, selectedArtist], () => {
  if (artistId.value != null) loadTracks()
  else filterArtists()
})

// Keep the liked icon in sync without refetching.
watch(
  () => player.likedUpdated,
  () => {
    const current = player.currentTrack
    if (!current?.id) return
    const row = artistTracks.value.find((x) => x.id === current.id)
    if (row) row.isLiked = current.isLiked
  }
)

onMounted(async () => {
  await loadArtists()
  if (artistId.value != null) await loadTracks()
  else await filterArtists()
})

function formatDuration(seconds) {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  const minLabel = mins === 1 ? "min" : "mins"
  const secLabel = secs === 1 ? "sec" : "secs"
  if (mins > 0 && secs > 0) return `${mins} ${minLabel} ${secs} ${secLabel}`
  if (mins > 0) return `${mins} ${minLabel}`
  return `${secs} ${secLabel}`
}

function playCurrentTrack(track) {
  if (player.queueSource !== "artist") {
    player.clearQueue()
    player.queue = artistTracks.value.map((x) => ({ ...x }))
    player.queueSource = "artist"
  }
  const index = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

function playFromStart() {
  if (artistTracks.value.length) playCurrentTrack(artistTracks.value[0])
}

function shuffle() {
  if (!artistTracks.value.length) return
  if (!player.shuffleEnabled) player.toggleShuffle()
  playCurrentTrack(artistTracks.value[Math.floor(Math.random() * artistTracks.value.length)])
}
</script>

<style scoped>
.artists-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 100%;
}

.grid-hero {
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  padding: var(--space-5) var(--space-5) var(--space-3);
}

/* Portrait tiles: artwork fills the tile, the name sits over a dark scrim */
.artists-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: var(--space-3);
}

.artist-tile {
  position: relative;
  display: block;
  aspect-ratio: 4 / 5;
  padding: 0;
  border: none;
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-raised);
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  isolation: isolate;
  transition: transform var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 35ms);
}

.artist-tile:hover {
  transform: translateY(-4px);
  box-shadow: var(--shadow-float);
}

.artist-tile:active {
  transform: translateY(0) scale(0.98);
}

.artist-tile:focus-visible {
  outline: 1px solid var(--text-secondary);
  outline-offset: 3px;
}

.tile-cover {
  position: absolute;
  inset: 0;
  z-index: -2;
  width: 100% !important;
  height: 100% !important;
  transition: transform var(--dur-slow) var(--ease-out);
}

.artist-tile:hover .tile-cover {
  transform: scale(1.06);
}

.tile-scrim {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.82) 0%, rgba(0, 0, 0, 0.25) 45%, transparent 70%);
}

.tile-index {
  position: absolute;
  top: var(--space-3);
  left: var(--space-3);
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: rgba(0, 0, 0, 0.45);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.8);
}

.tile-arrow {
  position: absolute;
  top: var(--space-3);
  right: var(--space-3);
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--text-primary);
  color: var(--surface-0);
  opacity: 0;
  transform: translate(-4px, 4px) scale(0.85);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-spring);
}

.artist-tile:hover .tile-arrow,
.artist-tile:focus-visible .tile-arrow {
  opacity: 1;
  transform: none;
}

.tile-name {
  position: absolute;
  left: var(--space-3);
  right: var(--space-3);
  bottom: var(--space-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-family: var(--font-display);
  font-size: 1.35rem;
  line-height: 1.1;
  letter-spacing: -0.01em;
  color: #fff;
  overflow-wrap: anywhere;
}

.artist-hero {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: var(--space-5);
  padding: calc(var(--space-8) + var(--space-4)) var(--space-5) var(--space-4);
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  background: linear-gradient(to bottom, var(--accent-soft), transparent);
  --tint: 190, 120, 70;
  animation: fade-in var(--dur-slow) var(--ease-out) both;
}

.artist-back {
  position: absolute;
  top: var(--space-3);
  left: var(--space-5);
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: none;
  border-radius: 50%;
  background: var(--surface-glass);
  box-shadow: var(--shadow-raised);
  color: var(--text-primary);
  cursor: pointer;
  transition: transform var(--dur-base) var(--ease-spring);
}

.artist-back:hover {
  transform: translateX(-3px);
}

.artist-cover {
  flex: none;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 20px 50px rgba(0, 0, 0, 0.5);
  animation: rise-in var(--dur-hero) var(--ease-out) backwards;
}

.artist-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.artist-kicker {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.artist-name {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.5rem, 5vw, 4.5rem);
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.artist-meta {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-tertiary);
}

.artist-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.artist-play,
.artist-shuffle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 44px;
  padding: 0 var(--space-4);
  border: none;
  border-radius: 999px;
  font-weight: 700;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out);
}

.artist-play {
  background: var(--accent);
  color: var(--accent-contrast);
}

.artist-shuffle {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
}

.artist-play:hover:not(:disabled),
.artist-shuffle:hover:not(:disabled) {
  transform: scale(1.04);
}

.artist-play:disabled,
.artist-shuffle:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
