<template>
  <div class="apple-page">
    <PageHeader :title="t('apple.title')" :meta="metaLine" />

    <EmptyState
      v-if="!appleStore.signedIn"
      :title="t('apple.notConnectedTitle')"
      :description="t('apple.notConnectedDescription')"
    >
      <BaseButton variant="primary" @click="goToSettings">
        {{ t("apple.openSettings") }}
      </BaseButton>
    </EmptyState>

    <!-- Detail View (Album / Playlist / Artist) -->
    <template v-else-if="detail">
      <div class="detail-header">
        <BaseButton size="sm" variant="ghost" @click="detail = null">
          ← {{ t("apple.back") }}
        </BaseButton>
      </div>
      <div class="detail-hero">
        <img
          v-if="detail.cover"
          :src="coverSrc(detail.cover, 256)"
          class="detail-cover"
          alt=""
        />
        <div class="detail-info">
          <span class="detail-kind">{{ detail.typeLabel }}</span>
          <h2 class="detail-title">{{ detail.name }}</h2>
          <p v-if="detail.subtitle" class="muted">{{ detail.subtitle }}</p>
          <BaseButton
            v-if="detailTracks.length"
            variant="primary"
            @click="playCollection(detailTracks, 0)"
          >
            {{ t("apple.playAll") }}
          </BaseButton>
        </div>
      </div>

      <p v-if="detailLoading" class="muted">{{ t("apple.loading") }}</p>
      <div v-else-if="detailTracks.length" class="song-list">
        <button
          v-for="(song, idx) in detailTracks"
          :key="song.apple_id || idx"
          type="button"
          class="song-row"
          @click="playCollection(detailTracks, idx)"
        >
          <span class="song-index">{{ idx + 1 }}</span>
          <img
            v-if="song.cover"
            :src="coverSrc(song.cover, 64)"
            class="song-thumb"
            alt=""
          />
          <div class="song-meta">
            <span class="song-title">{{ song.title }}</span>
            <span class="song-sub">{{ song.artist }}</span>
          </div>
          <span v-if="song.audioTraits?.includes('hi-res-lossless')" class="badge">Hi-Res</span>
          <span v-else-if="song.audioTraits?.includes('lossless')" class="badge">Lossless</span>
        </button>
      </div>

      <div v-if="detail.albums?.length" class="section-block">
        <h3>{{ t("apple.albums") }}</h3>
        <div class="card-grid">
          <EntityCard
            v-for="alb in detail.albums"
            :key="alb.id"
            :title="alb.name"
            :subtitle="alb.subtitle"
            :cover="alb.cover ? coverSrc(alb.cover) : ''"
            @open="openCard(alb)"
            @play="playCard(alb)"
          />
        </div>
      </div>
    </template>

    <template v-else>
      <nav class="tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          class="tab-btn"
          :class="{ active: activeTab === tab.id }"
          role="tab"
          :aria-selected="activeTab === tab.id ? 'true' : 'false'"
          @click="selectTab(tab.id)"
        >
          {{ t(tab.labelKey) }}
        </button>
      </nav>

      <div v-if="activeTab === 'search'" class="search-bar">
        <input
          v-model="query"
          type="search"
          class="search-input"
          :placeholder="t('apple.searchPlaceholder')"
          @keyup.enter="doSearch"
        />
        <BaseButton variant="primary" @click="doSearch">{{ t("apple.searchButton") }}</BaseButton>
      </div>

      <div v-if="activeTab === 'library'" class="subtabs" role="tablist">
        <button
          v-for="sec in librarySections"
          :key="sec.id"
          class="subtab-btn"
          :class="{ active: librarySection === sec.id }"
          role="tab"
          :aria-selected="librarySection === sec.id ? 'true' : 'false'"
          @click="selectLibrarySection(sec.id)"
        >
          {{ t(sec.labelKey) }}
        </button>
      </div>

      <p v-if="appleStore.error || localError" class="error-text" role="alert">
        {{ localError || appleStore.error }}
      </p>
      <p v-if="appleStore.loading || detailLoading" class="muted">{{ t("apple.loading") }}</p>

      <!-- Home -->
      <div v-else-if="activeTab === 'home'" class="shelves">
        <Shelf v-for="shelf in appleStore.homeShelves" :key="shelf.id" :title="shelf.title">
          <EntityCard
            v-for="item in shelf.items"
            :key="item.id"
            :title="item.name"
            :subtitle="item.subtitle"
            :cover="item.cover ? coverSrc(item.cover) : ''"
            @open="openCard(item)"
            @play="playCard(item)"
          />
        </Shelf>
      </div>

      <!-- Search -->
      <div v-else-if="activeTab === 'search'" class="results">
        <div v-if="appleStore.searchResults.songs.length" class="song-list">
          <h3>{{ t("apple.songs") }}</h3>
          <button
            v-for="(song, idx) in appleStore.searchResults.songs"
            :key="song.apple_id"
            type="button"
            class="song-row"
            @click="playCollection(appleStore.searchResults.songs, idx)"
          >
            <img v-if="song.cover" :src="coverSrc(song.cover, 64)" class="song-thumb" alt="" />
            <div class="song-meta">
              <span class="song-title">{{ song.title }}</span>
              <span class="song-sub">{{ song.artist }} · {{ song.album }}</span>
            </div>
            <span v-if="song.audioTraits?.includes('hi-res-lossless')" class="badge">Hi-Res</span>
            <span v-else-if="song.audioTraits?.includes('lossless')" class="badge">Lossless</span>
          </button>
        </div>

        <div v-if="appleStore.searchResults.albums.length" class="section-block">
          <h3>{{ t("apple.albums") }}</h3>
          <div class="card-grid">
            <EntityCard
              v-for="alb in appleStore.searchResults.albums"
              :key="alb.id"
              :title="alb.name"
              :subtitle="alb.subtitle"
              :cover="alb.cover ? coverSrc(alb.cover) : ''"
              @open="openCard(alb)"
              @play="playCard(alb)"
            />
          </div>
        </div>

        <div v-if="appleStore.searchResults.playlists.length" class="section-block">
          <h3>{{ t("apple.playlists") }}</h3>
          <div class="card-grid">
            <EntityCard
              v-for="pl in appleStore.searchResults.playlists"
              :key="pl.id"
              :title="pl.name"
              :subtitle="pl.subtitle"
              :cover="pl.cover ? coverSrc(pl.cover) : ''"
              @open="openCard(pl)"
              @play="playCard(pl)"
            />
          </div>
        </div>

        <div v-if="appleStore.searchResults.artists.length" class="section-block">
          <h3>{{ t("apple.artists") }}</h3>
          <div class="card-grid">
            <EntityCard
              v-for="ar in appleStore.searchResults.artists"
              :key="ar.id"
              :title="ar.name"
              :subtitle="ar.subtitle"
              :cover="ar.cover ? coverSrc(ar.cover) : ''"
              :round="true"
              :playable="false"
              @open="openCard(ar)"
            />
          </div>
        </div>
      </div>

      <!-- Library -->
      <div v-else-if="activeTab === 'library'">
        <div v-if="librarySection === 'songs'" class="song-list">
          <button
            v-for="(item, idx) in appleStore.libraryItems"
            :key="item.apple_id || item.id"
            type="button"
            class="song-row"
            @click="playCollection(appleStore.libraryItems, idx)"
          >
            <img v-if="item.cover" :src="coverSrc(item.cover, 64)" class="song-thumb" alt="" />
            <div class="song-meta">
              <span class="song-title">{{ item.title || item.name }}</span>
              <span class="song-sub">{{ item.artist || item.subtitle }}</span>
            </div>
            <span v-if="item.audioTraits?.includes('hi-res-lossless')" class="badge">Hi-Res</span>
            <span v-else-if="item.audioTraits?.includes('lossless')" class="badge">Lossless</span>
          </button>
        </div>
        <div v-else class="card-grid">
          <EntityCard
            v-for="item in appleStore.libraryItems"
            :key="item.id"
            :title="item.name"
            :subtitle="item.subtitle"
            :cover="item.cover ? coverSrc(item.cover) : ''"
            :round="librarySection === 'artists'"
            :playable="librarySection !== 'artists'"
            @open="openCard(item)"
            @play="playCard(item)"
          />
        </div>
      </div>

      <!-- Radio -->
      <div v-else-if="activeTab === 'radio'" class="card-grid">
        <EntityCard
          v-for="station in appleStore.radioStations"
          :key="station.id"
          :title="station.name"
          :subtitle="station.subtitle"
          :cover="station.cover ? coverSrc(station.cover) : ''"
          :playable="false"
        />
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue"
import { useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { useAppleStore } from "../store/apple.js"
import { usePlayerStore } from "../store/player.js"
import PageHeader from "./ui/PageHeader.vue"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"
import EmptyState from "./ui/EmptyState.vue"
import BaseButton from "./ui/BaseButton.vue"

const { t } = useI18n()
const router = useRouter()
const appleStore = useAppleStore()
const playerStore = usePlayerStore()

const activeTab = ref("home")
const librarySection = ref("songs")
const query = ref("")
const detail = ref(null)
const detailLoading = ref(false)
const localError = ref(null)

const tabs = [
  { id: "home", labelKey: "apple.tabs.home" },
  { id: "search", labelKey: "apple.tabs.search" },
  { id: "library", labelKey: "apple.tabs.library" },
  { id: "radio", labelKey: "apple.tabs.radio" },
]

const librarySections = [
  { id: "songs", labelKey: "apple.songs" },
  { id: "playlists", labelKey: "apple.playlists" },
  { id: "albums", labelKey: "apple.albums" },
  { id: "artists", labelKey: "apple.artists" },
]

const detailTracks = computed(() => detail.value?.tracks || detail.value?.topSongs || [])

const metaLine = computed(() => {
  if (!appleStore.signedIn) return "apple music / disconnected"
  const sf = (appleStore.storefront || "us").toLowerCase()
  return `apple music / ${sf} / ${appleStore.quality}`
})

function coverSrc(filePath, width = null) {
  if (!filePath) return ""
  const base = `echovault://${filePath}`
  return width ? `${base}?w=${width}` : base
}

onMounted(async () => {
  await appleStore.fetchStatus()
  if (appleStore.signedIn) {
    appleStore.loadHome()
  }
})

function selectTab(id) {
  detail.value = null
  localError.value = null
  activeTab.value = id
  if (id === "home" && !appleStore.homeShelves.length) appleStore.loadHome()
  if (id === "library") appleStore.loadLibrary(librarySection.value)
  if (id === "radio" && !appleStore.radioStations.length) appleStore.loadRadio()
}

function selectLibrarySection(sec) {
  librarySection.value = sec
  localError.value = null
  appleStore.loadLibrary(sec)
}

function doSearch() {
  localError.value = null
  if (query.value.trim()) appleStore.runSearch(query.value.trim())
}

function playCollection(tracks, startIndex = 0) {
  if (!tracks?.length) return
  playerStore.playQueue(tracks, startIndex)
}

async function fetchCardDetail(item) {
  const type = String(item?.type || "")
  const id = String(item?.id || "")
  if (!id || !window.api?.apple) return null
  if (type.includes("album") || id.startsWith("l.")) {
    const data = await window.api.apple.getAlbum(id)
    return { ...data, typeLabel: t("apple.albums") }
  }
  if (type.includes("playlist") || id.startsWith("p.")) {
    const data = await window.api.apple.getPlaylist(id)
    return { ...data, typeLabel: t("apple.playlists") }
  }
  if (type.includes("artist") || id.startsWith("r.")) {
    const data = await window.api.apple.getArtist(id)
    return { ...data, typeLabel: t("apple.artists") }
  }
  return null
}

async function openCard(item) {
  localError.value = null
  detailLoading.value = true
  try {
    const loaded = await fetchCardDetail(item)
    if (loaded) detail.value = loaded
  } catch (err) {
    localError.value = err.message || "Could not load item"
    window.api.warn?.(`apple :: openCard failed: ${err.message}`)
  } finally {
    detailLoading.value = false
  }
}

async function playCard(item) {
  localError.value = null
  try {
    const loaded = await fetchCardDetail(item)
    const tracks = loaded?.tracks || loaded?.topSongs || []
    if (tracks.length) {
      playerStore.playQueue(tracks, 0)
    } else {
      localError.value = "No playable tracks found"
    }
  } catch (err) {
    localError.value = err.message || "Could not play item"
    window.api.warn?.(`apple :: playCard failed: ${err.message}`)
  }
}

function goToSettings() {
  router.push({ path: "/settings", query: { tab: "connectors" } })
}
</script>

<style scoped>
.apple-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.tabs,
.subtabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.tab-btn,
.subtab-btn {
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-full);
  background: var(--surface-2);
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.subtab-btn {
  padding: var(--space-1) var(--space-3);
  font-size: var(--font-size-xs);
}

.tab-btn.active,
.subtab-btn.active {
  background: var(--accent);
  color: var(--accent-contrast);
}

.search-bar {
  display: flex;
  gap: var(--space-2);
  max-width: 520px;
}

.search-input {
  flex: 1;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  color: var(--text-primary);
}

.shelves,
.results,
.section-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.detail-header {
  display: flex;
  align-items: center;
}

.detail-hero {
  display: flex;
  gap: var(--space-5);
  align-items: flex-end;
  flex-wrap: wrap;
}

.detail-cover {
  width: 180px;
  height: 180px;
  border-radius: var(--radius-lg);
  object-fit: cover;
  box-shadow: var(--shadow-float);
}

.detail-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.detail-kind {
  font-family: var(--font-mono);
  font-size: 11px;
  text-transform: uppercase;
  color: var(--text-tertiary);
}

.detail-title {
  margin: 0;
  font-size: var(--font-size-2xl, 28px);
}

.song-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.song-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.song-row:hover {
  background: var(--surface-2);
}

.song-index {
  width: 24px;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}

.song-thumb {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-sm);
  object-fit: cover;
}

.song-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.song-title {
  font-size: var(--font-size-sm);
  font-weight: 500;
}

.song-sub {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.badge {
  font-family: var(--font-mono);
  font-size: 11px;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  color: var(--text-secondary);
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: var(--space-4);
}

.muted {
  color: var(--text-secondary);
}

.error-text {
  color: var(--danger);
}
</style>
