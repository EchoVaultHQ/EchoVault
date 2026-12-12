<template>
  <div class="search-results">
    <template v-if="!query">
      <div class="prompt-state">
        <span class="prompt-icon"><Search :size="22" /></span>
        <p>{{ t('search.startTyping') }}</p>
      </div>
    </template>

    <template v-else>
      <header class="results-hero glow-hero has-shader">
        <ShaderBackground variant="clouds" :intensity="0.28" />
        <p class="results-kicker label-mono">
          {{ t('search.resultsFor') }}
          <span class="sep">/</span>
          <span class="count">{{ totalCount }}</span>
        </p>
        <h2 class="results-heading">“{{ query }}”</h2>
      </header>

      <div v-if="!hasResults" class="no-results">
        <span class="prompt-icon"><SearchX :size="22" /></span>
        <p>{{ t('search.noResults') }}</p>
      </div>

      <template v-else>
        <section v-if="tracks.length" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.songs') }}</h3>
            <router-link to="/songs" class="see-all-link">
              {{ t('search.seeAllSongs') }}
            </router-link>
          </div>
          <TrackList
            :tracks="tracks"
            :currentTrack="player.currentTrack"
            :formatDuration="formatDurationVerbose"
            @select="playCurrentTrack"
          />
        </section>

        <section v-if="artists.length" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.artists') }}</h3>
            <router-link to="/artists" class="see-all-link">
              {{ t('search.seeAllArtists') }}
            </router-link>
          </div>
          <div class="artists-grid">
            <EntityCard
              v-for="(artist, i) in artists"
              :key="artist.id"
              :cover="artist.coverDataUrl"
              :title="artist.name"
              :round="true"
              :playable="false"
              :index="i"
              @open="openArtist(artist.id)"
            />
          </div>
        </section>

        <section v-if="playlists.length" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.playlists') }}</h3>
          </div>
          <div class="playlists-grid">
            <EntityCard
              v-for="(playlist, i) in playlists"
              :key="playlist.id"
              :cover="playlist.coverDataUrl || playlist.coverUrl"
              :title="playlist.name"
              :subtitle="`${playlist.track_count || 0} ${t('playlist.tracks')}`"
              :playable="false"
              :index="i"
              @open="openPlaylist(playlist)"
            />
          </div>
        </section>
      </template>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { useSearchStore } from "../store/search.js"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl, formatDurationVerbose } from "../utils/trackFormat.js"
import TrackList from "./TrackList.vue"
import EntityCard from "./ui/EntityCard.vue"
import ShaderBackground from "./ui/ShaderBackground.vue"
import { Search, SearchX } from "@lucide/vue"

const { t } = useI18n()
const router = useRouter()
const search = useSearchStore()
const player = usePlayerStore()

const query = computed(() => search.query)
const tracks = ref([])
const artists = ref([])
const playlists = ref([])

const totalCount = computed(() => tracks.value.length + artists.value.length + playlists.value.length)
const hasResults = computed(
  () => tracks.value.length || artists.value.length || playlists.value.length
)

async function runSearch(q) {
  const trimmed = (q || "").trim()
  if (!trimmed) {
    tracks.value = []
    artists.value = []
    playlists.value = []
    return
  }

  const result = await window.api.searchAll(trimmed)
  tracks.value = (result?.tracks || []).map(attachCoverUrl)
  artists.value = (result?.artists || []).map(attachCoverUrl)
  playlists.value = (result?.playlists || []).map(attachCoverUrl)
}

watch(() => search.query, runSearch, { immediate: true })

function playCurrentTrack(track) {
  if (player.queueSource !== "search") {
    player.clearQueue()
    player.queue = tracks.value.map((t) => ({ ...t }))
    player.queueSource = "search"
  }

  const index = player.queue.findIndex((t) => t.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

function openArtist(artistId) {
  router.push(`/artists/${artistId}`)
}

function openPlaylist(playlist) {
  router.push(`/playlists/${playlist.id}`)
}
</script>

<style scoped>
.search-results {
  min-height: 100%;
}

/* Empty / no-result states */
.prompt-state,
.no-results {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-8);
  text-align: center;
  color: var(--text-secondary);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.prompt-state p,
.no-results p {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.5rem;
  letter-spacing: -0.01em;
  color: var(--text-secondary);
}

.prompt-icon {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: var(--radius-xl);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  color: var(--text-secondary);
}

/* Header: glow hero that bleeds to the card edge */
.results-hero {
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) var(--space-5);
  padding: var(--space-6) var(--space-5) var(--space-4);
}

.results-kicker {
  margin: 0 0 var(--space-2);
  text-transform: lowercase;
}

.results-heading {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.25rem, 3.6vw, 3.25rem);
  line-height: 1.05;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  overflow-wrap: anywhere;
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

/* Sections: mono label + fading hairline, like the Home shelves */
.results-section {
  margin-bottom: var(--space-6);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.results-section:nth-of-type(2) {
  animation-delay: 70ms;
}

.results-section:nth-of-type(3) {
  animation-delay: 140ms;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.section-header h3 {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex: 1;
  min-width: 0;
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: lowercase;
  color: var(--text-secondary);
}

.section-header h3::after {
  content: "";
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, var(--border-strong), transparent);
}

.see-all-link {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  text-decoration: none;
  transition: color var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.see-all-link:hover {
  color: var(--text-primary);
}

.artists-grid,
.playlists-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: var(--space-1);
  margin: 0 calc(var(--space-3) * -1);
}
</style>
