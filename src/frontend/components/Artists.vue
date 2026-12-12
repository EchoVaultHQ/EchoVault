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
      <PageHeader
        :title="t('nav.artists')"
        :meta="loaded ? `${filteredArtists.length} ${t('nav.artists').toLowerCase()}` : ''"
      />
      <EmptyState v-if="loaded && !filteredArtists.length" :title="t('search.noResults')" />
      <div v-else class="artists-grid">
        <EntityCard
          v-for="(artist, i) in filteredArtists"
          :key="artist.id"
          :cover="artist.coverDataUrl"
          :title="artist.name"
          :round="true"
          :playable="false"
          :index="i"
          @open="router.push(`/artists/${artist.id}`)"
        />
      </div>
    </template>
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { ref, computed, onMounted, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { ArrowLeft, Play, Shuffle } from "@lucide/vue"
import { useSearchStore } from "../store/search.js"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import TrackList from "./TrackList.vue"
import Cover from "./ui/Cover.vue"
import EntityCard from "./ui/EntityCard.vue"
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

.artists-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-1);
  margin: 0 calc(var(--space-3) * -1);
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
