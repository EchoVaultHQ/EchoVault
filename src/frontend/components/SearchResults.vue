<template>
  <div class="search-results">
    <template v-if="!query">
      <div class="prompt-state">
        <span class="prompt-icon"><Search :size="22" /></span>
        <p>{{ t('search.startTyping') }}</p>
      </div>
    </template>

    <template v-else>
      <header class="results-hero">
        <p class="results-kicker label-mono">
          {{ t('search.resultsFor') }}
          <span class="sep">/</span>
          <span class="count">{{ totalCount }}</span>
        </p>
        <h2 class="results-heading">“{{ query }}”</h2>
      </header>

      <div v-if="!hasResults && !pending" class="no-results">
        <span class="prompt-icon"><SearchX :size="22" /></span>
        <p>{{ t('search.noResults') }}</p>
      </div>

      <template v-else>
        <section v-if="tracks.length || showAppleSongs || showYouTube" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.songs') }}</h3>
            <router-link v-if="tracks.length" to="/songs" class="see-all-link">
              {{ t('search.seeAllSongs') }}
            </router-link>
          </div>
          <template v-if="tracks.length">
            <h4 v-if="connected || showYouTube" class="source-label">{{ t('search.inLibrary') }}</h4>
            <TrackList
              :tracks="tracks"
              :currentTrack="player.currentTrack"
              :formatDuration="formatTime"
              @select="playCurrentTrack"
            />
          </template>
          <template v-if="showAppleSongs">
            <h4 class="source-label">{{ t('search.appleMusic') }}</h4>
            <AppleSkeletons v-if="appleLoading" kind="tracks" :count="5" />
            <div v-else-if="appleFailed" class="apple-failed" role="alert">
              <span>{{ t('search.appleFailed') }}</span>
              <BaseButton size="sm" variant="ghost" @click="retryApple">{{ t('apple.retry') }}</BaseButton>
            </div>
            <template v-else>
              <AppleTrackList :tracks="appleSongs" @play="playApple" @open-card="openApple" />
              <BaseButton
                v-if="!showAll && apple.songs.length > APPLE_PREVIEW"
                class="show-all"
                size="sm"
                variant="ghost"
                @click="showAll = true"
              >
                {{ t('search.showAll') }}
              </BaseButton>
            </template>
          </template>
          <template v-if="showYouTube">
            <h4 class="source-label">{{ t('search.youtube') }}</h4>
            <p v-if="youtubeLoading" class="stream-note" role="status">{{ t('youtube.loading') }}</p>
            <div v-else-if="youtubeFailed" class="apple-failed" role="alert">
              <span>{{ t(`youtube.error.${youtubeFailed}`) }}</span>
              <BaseButton size="sm" variant="ghost" @click="retryYouTube">{{ t('apple.retry') }}</BaseButton>
            </div>
            <template v-else>
              <YouTubeTrackList :tracks="youtubeShown" @play="playYouTube" />
              <BaseButton
                v-if="!showAllYouTube && youtubeSongs.length > APPLE_PREVIEW"
                class="show-all"
                size="sm"
                variant="ghost"
                @click="showAllYouTube = true"
              >
                {{ t('search.showAll') }}
              </BaseButton>
            </template>
            <Shelf v-for="shelf in youtubeShelves" :key="shelf.title" :title="shelf.title">
              <EntityCard
                v-for="(item, i) in shelf.items"
                :key="item.id"
                :index="i"
                :title="item.title"
                :subtitle="item.subtitle"
                :cover="item.cover || ''"
                :round="item.kind === 'artist'"
                :playable="false"
                @open="openYouTube(item)"
              />
            </Shelf>
          </template>
        </section>

        <section v-if="artists.length || apple.artists.length" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.artists') }}</h3>
            <router-link v-if="artists.length" to="/artists" class="see-all-link">
              {{ t('search.seeAllArtists') }}
            </router-link>
          </div>
          <template v-if="artists.length">
            <h4 v-if="connected" class="source-label">{{ t('search.inLibrary') }}</h4>
            <div class="artists-grid">
              <EntityCard
                v-for="(artist, i) in artists"
                :key="artist.id"
                :cover="artist.coverDataUrl"
                :title="artist.name"
                :round="true"
                :playable="false"
                :index="i"
                @contextmenu="openMenu($event, () => artistSongs(artist))"
                @open="openArtist(artist.id)"
              />
            </div>
          </template>
          <template v-if="apple.artists.length">
            <h4 class="source-label">{{ t('search.appleMusic') }}</h4>
            <div class="artists-grid">
              <EntityCard
                v-for="(artist, i) in apple.artists"
                :key="artist.id"
                :cover="appleCover(artist)"
                :title="artist.name"
                :round="true"
                :playable="false"
                :index="i"
                @open="openApple(artist)"
              />
            </div>
          </template>
        </section>

        <section v-if="localAlbums.length || apple.albums.length" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.albums') }}</h3>
          </div>
          <template v-if="localAlbums.length">
            <h4 v-if="connected" class="source-label">{{ t('search.inLibrary') }}</h4>
            <div class="playlists-grid">
              <EntityCard
                v-for="(song, i) in localAlbums"
                :key="albumKey(song)"
                :cover="song.coverDataUrl"
                :title="song.album"
                :subtitle="showArtists(song.artist)"
                :playable="false"
                :index="i"
                @contextmenu="openMenu($event, () => albumSongs(song))"
                @open="openAlbum(song)"
              />
            </div>
          </template>
          <h4 v-if="apple.albums.length" class="source-label">{{ t('search.appleMusic') }}</h4>
          <div v-if="apple.albums.length" class="playlists-grid">
            <EntityCard
              v-for="(album, i) in apple.albums"
              :key="album.id"
              :cover="appleCover(album)"
              :title="album.name"
              :subtitle="album.subtitle"
              :index="i"
              @open="openApple(album)"
              @play="playCard(album)"
            />
          </div>
        </section>

        <section v-if="playlists.length || apple.playlists.length" class="results-section">
          <div class="section-header">
            <h3>{{ t('search.playlists') }}</h3>
          </div>
          <template v-if="playlists.length">
            <h4 v-if="connected" class="source-label">{{ t('search.inLibrary') }}</h4>
            <div class="playlists-grid">
              <EntityCard
                v-for="(playlist, i) in playlists"
                :key="playlist.id"
                :cover="playlist.coverDataUrl || playlist.coverUrl"
                :title="playlist.name"
                :subtitle="t('artists.tracks', playlist.track_count || 0)"
                :playable="false"
                :index="i"
                @contextmenu="openMenu($event, () => playlistSongs(playlist))"
                @open="openPlaylist(playlist)"
              />
            </div>
          </template>
          <template v-if="apple.playlists.length">
            <h4 class="source-label">{{ t('search.appleMusic') }}</h4>
            <div class="playlists-grid">
              <EntityCard
                v-for="(playlist, i) in apple.playlists"
                :key="playlist.id"
                :cover="appleCover(playlist)"
                :title="playlist.name"
                :subtitle="playlist.subtitle"
                :index="i"
                @open="openApple(playlist)"
                @play="playCard(playlist)"
              />
            </div>
          </template>
        </section>
      </template>
    </template>
  </div>
</template>

<script setup>
import { showArtists } from "../utils/artistLinks.js"
import { useCollectionMenu } from "../utils/collectionMenu.js"
import { fold } from "../../shared/textMatch.js"
import { albumKey, albumOrder, albumRoute } from "../utils/album.js"
import { ref, computed, nextTick, onActivated, watch } from "vue"
import { useI18n } from "vue-i18n"
import { onBeforeRouteLeave, useRouter } from "vue-router"
import { useSearchStore } from "../store/search.js"
import { useAppleStore } from "../store/apple.js"
import { useAppleSearch } from "../utils/useAppleSearch.js"
import { useYouTubeSearch } from "../utils/useYouTubeSearch.js"
import YouTubeTrackList from "./YouTubeTrackList.vue"
import Shelf from "./ui/Shelf.vue"
import { playAppleCard } from "../utils/applePlay.js"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { formatTime } from "../utils/playerUtils.js"
import TrackList from "./TrackList.vue"
import AppleTrackList from "./AppleTrackList.vue"
import AppleSkeletons from "./AppleSkeletons.vue"
import BaseButton from "./ui/BaseButton.vue"
import EntityCard from "./ui/EntityCard.vue"
import { Search, SearchX } from "@lucide/vue"

const openMenu = useCollectionMenu()

const { t } = useI18n()
const router = useRouter()
const search = useSearchStore()
const player = usePlayerStore()

const query = computed(() => search.query)
const tracks = ref([])
const artists = ref([])
const playlists = ref([])

const appleStore = useAppleStore()
const {
  connected,
  results: apple,
  loading: appleLoading,
  failed: appleFailed,
  retry: retryApple,
} = useAppleSearch(query)

const { songs: youtubeSongs, albums: youtubeAlbums, artists: youtubeArtists, loading: youtubeLoading, failed: youtubeFailed, retry: retryYouTube } = useYouTubeSearch(query)

const APPLE_PREVIEW = 5
// Albums are not part of the local search result; the matching songs carry them.
const localAlbums = computed(() => {
  const q = fold(query.value).trim()
  const byName = new Map()
  for (const song of tracks.value) {
    if (song.album && fold(song.album).includes(q) && !byName.has(albumKey(song))) byName.set(albumKey(song), song)
  }
  return [...byName.values()]
})

const showAll = ref(false)
const showAllYouTube = ref(false)
watch(query, () => (showAll.value = showAllYouTube.value = false))
const youtubeShown = computed(() => (showAllYouTube.value ? youtubeSongs.value : youtubeSongs.value.slice(0, APPLE_PREVIEW)))
const youtubeShelves = computed(() =>
  [
    { title: t("youtube.albums"), items: youtubeAlbums.value },
    { title: t("youtube.artists"), items: youtubeArtists.value },
  ].filter((shelf) => shelf.items.length)
)
const openYouTube = (item) =>
  router.push({
    path: "/youtube",
    query: item.kind === "artist" ? { artist: item.id } : { list: item.id, kind: item.kind, title: item.title },
  })
const showYouTube = computed(() => youtubeLoading.value || Boolean(youtubeFailed.value) || youtubeSongs.value.length + youtubeShelves.value.length > 0)
const appleSongs = computed(() => (showAll.value ? apple.value.songs : apple.value.songs.slice(0, APPLE_PREVIEW)))
const showAppleSongs = computed(() => appleLoading.value || appleFailed.value || apple.value.songs.length > 0)

const localLoading = ref(false)
const pending = computed(() => localLoading.value || appleLoading.value || appleFailed.value || showYouTube.value)
const totalCount = computed(
  () =>
    tracks.value.length +
    artists.value.length +
    playlists.value.length +
    localAlbums.value.length +
    youtubeSongs.value.length +
    Object.values(apple.value).reduce((n, list) => n + (list?.length || 0), 0)
)
const hasResults = computed(() => totalCount.value > 0)

let seq = 0
async function runSearch(q) {
  const mine = ++seq
  const trimmed = (q || "").trim()
  if (!trimmed) {
    tracks.value = []
    artists.value = []
    playlists.value = []
    localLoading.value = false
    return
  }

  localLoading.value = true
  try {
    const result = await window.api.searchAll(trimmed)
    if (mine !== seq) return
    tracks.value = (result?.tracks || []).map(attachCoverUrl)
    artists.value = (result?.artists || []).map(attachCoverUrl)
    playlists.value = (result?.playlists || []).map(attachCoverUrl)
  } finally {
    if (mine === seq) localLoading.value = false
  }
}

watch(() => search.query, runSearch, { immediate: true })

function playCurrentTrack(track) {
  const copies = tracks.value.map((t) => ({ ...t }))
  const index = copies.findIndex((t) => t.file_path === track.file_path)
  if (index === -1) return player.setTrack(track)
  player.playQueue(copies, index)
  player.queueSource = "search"
}

// The full list, so an index from the 5-song preview still points at the same song.
function playApple(index) {
  player.playQueue(apple.value.songs, index)
  player.queueSource = "search"
}

// The full list, as above. Plain copies: the queue is saved and sent across processes.
function playYouTube(index) {
  player.playQueue(youtubeSongs.value.map((song) => ({ ...song })), index)
  player.queueSource = "search"
}

const appleCover = (item) => (item.cover ? `echovault://${item.cover}` : "")

function openApple(card) {
  appleStore.pendingCard = card
  router.push("/apple")
}

const covered = async (rows) => ((await rows) || []).map(attachCoverUrl)
const albumSongs = async (song) =>
  (await covered(window.api.getTracks())).filter((x) => x.album && albumKey(x) === albumKey(song)).sort(albumOrder)
const artistSongs = (artist) => covered(window.api.getTracksByArtist(artist.id))
const playlistSongs = (playlist) => covered(window.api.getPlaylistTracks(playlist.id))

function openAlbum(song) {
  router.push(albumRoute(song))
}

async function playCard(card) {
  try {
    if (await playAppleCard(card, player)) return
  } catch (err) {
    window.api?.warn?.(`search :: apple play failed: ${err?.message || err}`)
  }
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message: t("apple.errors.play"), type: "error" } }))
}

// The page is kept alive (see App.vue): coming back with the same query keeps
// "show all" and the scroll position.
const scroller = () => document.querySelector(".content-area")
let left = null

onBeforeRouteLeave(() => {
  left = { query: search.query, top: scroller()?.scrollTop || 0 }
})

onActivated(() => {
  if (!left) return
  const top = left.query === search.query ? left.top : 0
  runSearch(search.query) // likes and playlists may have changed meanwhile
  appleStore.fetchStatus().catch((err) => window.api?.warn?.(`search :: apple status failed: ${err?.message || err}`))
  nextTick(() => requestAnimationFrame(() => {
    const el = scroller()
    if (el) el.scrollTop = top
  }))
})

function openArtist(artistId) {
  router.push(`/artists/${artistId}`)
}

function openPlaylist(playlist) {
  router.push(`/playlists/${playlist.id}`)
}
</script>

<style scoped>
.search-results {
  display: flow-root; /* the empty state's top margin must not push the page into scrolling */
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

/* Header: bleeds to the card edge */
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

.source-label {
  margin: var(--space-3) 0 var(--space-2);
  font-size: var(--font-size-xs);
  font-weight: 600;
  color: var(--text-secondary);
}

.stream-note {
  color: var(--text-secondary);
}

.apple-failed {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  color: var(--text-secondary);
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
