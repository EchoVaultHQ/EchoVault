<template>
  <div class="home-page">
    <PageHeader class="home-header" :title="greeting" :meta="statsLine" />

    <div v-if="!loaded" class="home-loading" aria-busy="true">
      <Skeleton height="56px" radius="var(--radius-lg)" />
      <Skeleton height="152px" radius="var(--radius-xl)" />
      <div class="skeleton-row">
        <Skeleton v-for="n in 6" :key="n" height="190px" radius="var(--radius-lg)" />
      </div>
    </div>

    <template v-else>
      <div v-if="loadFailed" class="load-error" role="alert">
        <span>{{ t("home.loadError") }}</span>
        <BaseButton size="sm" @click="load">{{ t("home.retry") }}</BaseButton>
      </div>

      <EmptyState
        v-if="folders.length === 0"
        :title="t('library.emptyTitle')"
        :description="t('library.emptyText')"
      >
        <template #icon><Music :size="40" /></template>
        <template #actions>
          <BaseButton variant="primary" @click="router.push('/media')">
            {{ t("home.import.addFolder") }}
          </BaseButton>
        </template>
      </EmptyState>

      <template v-else>
        <dl v-if="facts" class="facts" :aria-label="t('home.facts.label')">
          <div class="fact">
            <dt>{{ t("home.facts.lossless") }}</dt>
            <dd class="fact-value">{{ facts.losslessPct }}%</dd>
            <dd class="fact-sub">
              {{ t("home.facts.losslessOf", { count: facts.lossless, total: facts.known }) }}
            </dd>
          </div>
          <div class="fact">
            <dt>{{ t("home.facts.listening") }}</dt>
            <dd class="fact-value">{{ t("home.facts.hours", { n: facts.hours }) }}</dd>
          </div>
          <div class="fact">
            <dt>{{ t("home.facts.size") }}</dt>
            <dd class="fact-value">{{ t("home.facts.gb", { n: facts.gb }) }}</dd>
          </div>
          <router-link v-if="facts.enhanceable > 0" to="/enhance" class="fact fact-link">
            <dt>{{ t("home.facts.enhanceable") }}</dt>
            <dd class="fact-value">{{ facts.enhanceable }}</dd>
            <dd class="fact-sub">{{ t("home.facts.enhanceableHint") }}</dd>
          </router-link>
        </dl>

        <section v-if="featured" class="featured">
          <Cover
            class="featured-cover"
            :src="featured.track.coverDataUrl || ''"
            alt=""
            :size="136"
            radius="lg"
            :thumb-width="384"
          />
          <div class="featured-info">
            <h2 class="featured-title t-display-lg">{{ featured.track.title }}</h2>
            <p class="featured-artist">{{ showArtists(featured.track.artist) || t("labels.unknownArtist") }}</p>
            <div class="featured-actions">
              <button class="featured-play" type="button" @click="onFeaturedClick">
                <Pause v-if="featuredIsPlaying" :size="18" fill="currentColor" />
                <Play v-else :size="18" fill="currentColor" />
                <span>{{ featuredIsPlaying ? t("home.pause") : t("playlist.play") }}</span>
              </button>
              <FormatBadge :track="featured.track" />
              <span class="featured-source">{{ featuredLabel }}</span>
            </div>
          </div>
        </section>

        <div class="home-body">
          <MixShelf />
          <Shelf
            v-for="s in displayShelves"
            :key="s.id"
            :data-shelf="s.id"
            :title="s.title"
            :action-label="t('home.seeAll')"
            :play-label="t('playlist.play')"
            :prev-label="t('home.scrollLeft')"
            :next-label="t('home.scrollRight')"
            @action="router.push('/songs')"
            @play="playFromShelf(s.shelf, s.shelf.tracks[0])"
          >
            <EntityCard
              v-for="(track, i) in s.tracks"
              :key="track.id"
              :cover="track.coverDataUrl"
              :title="track.title"
              :subtitle="showArtists(track.artist) || t('labels.unknownArtist')"
              :tag="formatTag(track)"
              :play-label="t('playlist.play')"
              :animate="animate"
              :index="i"
              @contextmenu="openMenu($event, () => [track], { track })"
              @open="playFromShelf(s.shelf, track)"
              @play="playFromShelf(s.shelf, track)"
            />
          </Shelf>

          <Shelf
            data-shelf="playlists"
            :title="t('home.yourPlaylists')"
            :action-label="t('home.seeAll')"
            :prev-label="t('home.scrollLeft')"
            :next-label="t('home.scrollRight')"
            @action="router.push('/playlists')"
          >
            <EntityCard
              :title="t('liked.title')"
              :subtitle="likedCount === null ? t('home.autoPlaylist') : t('tracks.count', likedCount)"
              :playable="false"
              :animate="animate"
              @contextmenu="openMenu($event, () => songs(window.api.getLikedTracks()))"
              @open="router.push('/playlists/liked')"
            >
              <template #art>
                <span class="liked-art"><Heart :size="40" fill="currentColor" /></span>
              </template>
            </EntityCard>
            <EntityCard
              v-for="(playlist, i) in quickPlaylists"
              :key="playlist.id"
              :cover="playlist.coverUrl"
              :title="playlist.name"
              :subtitle="t('tracks.count', playlist.track_count || 0)"
              :playable="false"
              :animate="animate"
              :index="i + 1"
              @contextmenu="openMenu($event, () => songs(window.api.getPlaylistTracks(playlist.id)))"
              @open="router.push(`/playlists/${playlist.id}`)"
            />
          </Shelf>
        </div>
      </template>
    </template>
  </div>
</template>

<script>
// Module scope: survives remounts, so entrance motion plays on the first visit only.
let introPlayed = false
</script>

<script setup>
import { showArtists } from "../utils/artistLinks.js"
import { useCollectionMenu } from "../utils/collectionMenu.js"
import { albumKey } from "../utils/album.js"
import { ref, computed, onMounted } from "vue"
import { Play, Pause, Music, Heart } from "@lucide/vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { useProfileStore } from "../store/profile.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { describeFormat } from "../utils/audioFormat.js"
import PageHeader from "./ui/PageHeader.vue"
import Shelf from "./ui/Shelf.vue"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import EntityCard from "./ui/EntityCard.vue"
import EmptyState from "./ui/EmptyState.vue"
import BaseButton from "./ui/BaseButton.vue"
import Skeleton from "./ui/Skeleton.vue"
import MixShelf from "./MixShelf.vue"

const openMenu = useCollectionMenu()

const { t } = useI18n()
const router = useRouter()
const player = usePlayerStore()
const playlistsStore = usePlaylistsStore()
const profile = useProfileStore()
const { playlists } = storeToRefs(playlistsStore)

const animate = !introPlayed

const greeting = computed(() => {
  const hour = new Date().getHours()
  const key =
    hour >= 5 && hour < 12
      ? "morning"
      : hour >= 12 && hour < 17
        ? "afternoon"
        : "evening"
  const base = t(`home.greeting.${key}`)
  return profile.username ? `${base}, ${profile.username}` : base
})

const loaded = ref(false)
const loadFailed = ref(false)
const folders = ref([])
const allTracks = ref([])
const artistCount = ref(0)
const likedCount = ref(null)
const jumpBackIn = ref([])
const recentlyAdded = ref([])
const mostPlayed = ref([])

const albumCount = computed(() => new Set(allTracks.value.filter((x) => x.album).map(albumKey)).size)

const statsLine = computed(() =>
  allTracks.value.length
    ? t("home.stats", {
        tracks: allTracks.value.length.toLocaleString(),
        artists: artistCount.value.toLocaleString(),
        albums: albumCount.value.toLocaleString(),
      })
    : ""
)

// What the audiophile cares about: how much of the library is lossless, how big it is,
// and how many lossy files the enhancer could still upgrade.
const facts = computed(() => {
  const tracks = allTracks.value
  if (!tracks.length) return null
  let known = 0
  let lossless = 0
  let enhanceable = 0
  let seconds = 0
  let bytes = 0
  for (const track of tracks) {
    const tier = describeFormat(track).tier
    if (tier !== "unknown") known++
    if (tier === "lossless" || tier === "hires") lossless++
    if (tier === "lossy" && !track.isEnhanced) enhanceable++
    seconds += track.duration || 0
    bytes += track.file_size || 0
  }
  return {
    known,
    lossless,
    losslessPct: known ? Math.round((lossless / known) * 100) : 0,
    enhanceable,
    hours: +(seconds / 3600).toFixed(1),
    gb: +(bytes / 1e9).toFixed(1),
  }
})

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

// Shelves as rendered: the banner's track is not repeated as card 1 of its own shelf.
// `shelf` keeps the full list so playback still queues every track.
const displayShelves = computed(() =>
  trackShelves.value
    .map((shelf) => ({
      id: shelf.id,
      title: shelf.title,
      shelf,
      tracks: shelf === featured.value?.shelf ? shelf.tracks.slice(1) : shelf.tracks,
    }))
    .filter((s) => s.tracks.length)
)

// Names where the banner's track came from; the label is only "continue" when it was played.
const featuredLabel = computed(() => {
  if (featuredIsPlaying.value) return t("home.nowPlaying")
  const id = featured.value?.shelf.id
  return id === "recently-added"
    ? t("home.recentlyAdded")
    : id === "most-played"
      ? t("home.mostPlayed")
      : t("home.continue")
})

// True while the banner's track is the one currently audible.
const featuredIsPlaying = computed(
  () =>
    !!featured.value &&
    player.isPlaying &&
    !!player.currentTrack?.file_path &&
    player.currentTrack.file_path === featured.value.track.file_path
)

function formatTag(track) {
  const info = describeFormat(track)
  if (info.tier === "unknown") return ""
  return info.detail ? `${info.codec} · ${info.detail}` : info.codec
}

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

let failures = 0

async function safeList(fn, limit = 12) {
  try {
    const rows = await fn()
    return (rows || []).slice(0, limit).map(attachCoverUrl)
  } catch {
    failures++
    return []
  }
}

async function safely(fn, fallback) {
  try {
    return (await fn()) ?? fallback
  } catch {
    failures++
    return fallback
  }
}

function toast(message, action) {
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type: "info", action } }))
}

// Playing from a shelf queues that shelf, once; later clicks just move within it.
const songs = async (rows) => ((await rows) || []).map(attachCoverUrl)

function playFromShelf(s, track) {
  const source = `home-${s.id}`
  if (player.queueSource !== source) {
    const prev = {
      queue: player.queue,
      source: player.queueSource,
      index: player.currentIndex,
      shuffleOrder: player.shuffleOrder,
      originalOrder: player.originalOrder,
      track: player.currentTrack,
    }
    player.clearQueue()
    player.queue = s.tracks.map((x) => ({ ...x }))
    player.queueSource = source
    if (prev.queue?.length) {
      toast(t("home.queueReplaced"), {
        label: t("home.undo"),
        handler: () => {
          player.queue = prev.queue
          player.queueSource = prev.source
          player.currentIndex = prev.index
          player.shuffleOrder = prev.shuffleOrder
          player.originalOrder = prev.originalOrder
          if (prev.track) player.setTrack(prev.track, false)
        },
      })
    }
  }
  const index = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

async function load() {
  failures = 0
  loadFailed.value = false
  const [f, tracks, artists, liked, a, b, c] = await Promise.all([
    safely(() => window.api.getFolders(), []),
    safely(() => window.api.getTracks(), []),
    safely(() => window.api.getArtists(), []),
    safely(() => window.api.getLikedTracks(), null),
    safeList(() => window.api.getRecentlyPlayed()),
    safeList(() => window.api.getRecentTracks()),
    safeList(() => window.api.getTopPlayedTracks()),
    safely(() => playlistsStore.loadPlaylists(), null),
  ])
  folders.value = f
  allTracks.value = tracks
  artistCount.value = artists.length
  likedCount.value = Array.isArray(liked) ? liked.length : null
  jumpBackIn.value = a
  recentlyAdded.value = b
  mostPlayed.value = c
  loadFailed.value = failures > 0
  loaded.value = true
}

onMounted(async () => {
  await load()
  introPlayed = true
})
</script>

<style scoped>
.home-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  min-height: 100%;
}

.home-header {
  padding-top: var(--space-3);
}

.home-loading {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.skeleton-row {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: var(--space-3);
}

.load-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

/* Library fidelity: hairline-divided facts, not cards. */
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3) 0;
  margin: 0;
}

.fact {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 0 var(--space-5);
  border-left: 1px solid var(--border-strong);
  color: inherit;
  text-decoration: none;
}

.fact:first-child {
  padding-left: 0;
  border-left: none;
}

.fact dt {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.fact dd {
  margin: 0;
}

.fact-value {
  font-family: var(--font-mono);
  font-size: var(--font-size-xl);
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}

.fact-sub {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.fact-link:hover .fact-sub {
  color: var(--text-primary);
}

.fact-link:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 4px;
  border-radius: var(--radius-sm);
}

.featured {
  display: flex;
  align-items: center;
  gap: var(--space-5);
  padding: var(--space-4);
  border-radius: var(--radius-xl);
  background: var(--surface-2);
  border: 1px solid var(--border-strong);
}

.featured-cover {
  flex: none;
  box-shadow: var(--shadow-float);
}

.featured-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.featured-title {
  margin: 0;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.featured-artist {
  margin: 0;
  font-size: var(--font-size-base);
  color: var(--text-secondary);
}

.featured-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.featured-source {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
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

.featured-play:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.home-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.liked-art {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: var(--radius-md);
  background: var(--surface-3);
  color: var(--text-primary);
}
</style>
