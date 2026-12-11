<template>
  <div class="library-page">
      <header class="library-header">
        <div class="header-title">
          <h1>{{ t("library.title") }}</h1>
          <span v-if="totalAlbums > 0" class="header-count">
            {{ totalAlbums }} {{ t("library.albums") }}
          </span>
        </div>

        <div class="pill-row">
          <button class="pill" @click="router.push('/songs')">
            {{ t("nav.allSongs") }} <span class="pill-count">{{ totalTracks }}</span>
          </button>
          <button class="pill" @click="router.push('/artists')">
            {{ t("nav.artists") }} <span class="pill-count">{{ totalArtists }}</span>
          </button>
          <button class="pill" @click="router.push('/playlists')">
            {{ t("nav.playlists") }} <span class="pill-count">{{ totalPlaylists }}</span>
          </button>
          <button class="pill" @click="router.push('/media')">
            {{ t("nav.media") }} <span class="pill-count">{{ totalFolders }}</span>
          </button>
        </div>
      </header>

      <section v-if="totalTracks === 0" class="empty-state">
        <i class="fas fa-music empty-icon"></i>
        <h2>{{ t("library.emptyTitle") }}</h2>
        <p>{{ t("library.emptyText") }}</p>
        <button class="accent-btn" @click="router.push('/media')">
          {{ t("library.addFolderCta") }}
        </button>
      </section>

      <div v-else class="library-body">
        <section class="albums-section">
          <div class="section-title">
            <h2>{{ t("library.albums") }}</h2>
            <div class="sort-toggle">
              <button
                :class="{ active: albumSort === 'recent' }"
                @click="albumSort = 'recent'"
              >
                {{ t("library.sortRecent") }}
              </button>
              <button
                :class="{ active: albumSort === 'az' }"
                @click="albumSort = 'az'"
              >
                {{ t("library.sortAZ") }}
              </button>
              <button
                :class="{ active: albumSort === 'artist' }"
                @click="albumSort = 'artist'"
              >
                {{ t("library.sortArtist") }}
              </button>
            </div>
          </div>

          <div class="albums-grid">
            <EntityCard
              v-for="(album, i) in sortedAlbums"
              :key="album.name"
              :cover="album.cover"
              :title="album.name"
              :subtitle="album.artist"
              :index="i"
              @open="openAlbum(album)"
              @play="playAlbum(album)"
            />
          </div>
        </section>

        <aside class="library-sidebar">
          <div class="sidebar-panel">
            <h3>{{ t("library.recentlyPlayed") }}</h3>
            <div
              v-for="track in recentlyPlayed"
              :key="track.id"
              class="sidebar-row"
              @click="playRecentlyPlayed(track)"
            >
              <img v-if="track.coverDataUrl" :src="track.coverDataUrl" class="sidebar-thumb" />
              <div v-else class="sidebar-thumb default-cover">
                <i class="fas fa-music"></i>
              </div>
              <div class="sidebar-row-info">
                <div class="sidebar-row-title">{{ track.title }}</div>
                <div class="sidebar-row-sub">
                  {{ track.artist || t("labels.unknownArtist") }}
                </div>
              </div>
              <div class="sidebar-row-time">{{ formatRelativeTime(track.last_played_at) }}</div>
            </div>
            <p v-if="!recentlyPlayed.length" class="empty-hint">
              {{ t("labels.noTrackSelected") }}
            </p>
          </div>

          <div class="sidebar-panel">
            <h3>{{ t("nav.playlists") }}</h3>
            <div
              v-for="playlist in playlists"
              :key="playlist.id"
              class="sidebar-row"
              @click="router.push(`/playlists/${playlist.id}`)"
            >
              <img v-if="playlist.coverUrl" :src="playlist.coverUrl" class="sidebar-thumb" />
              <div v-else class="sidebar-thumb default-cover">
                <i class="fas fa-music"></i>
              </div>
              <div class="sidebar-row-info">
                <div class="sidebar-row-title">{{ playlist.name }}</div>
                <div class="sidebar-row-sub">
                  {{ playlist.track_count }} {{ t("labels.tracks") }}
                </div>
              </div>
            </div>

            <button class="new-playlist-row" @click="showCreateDialog = true">
              <span class="new-playlist-icon"><i class="fa-solid fa-plus"></i></span>
              <span>{{ t("library.newPlaylist") }}</span>
            </button>
          </div>
        </aside>
      </div>

    <!-- Create Playlist Dialog -->
    <div v-if="showCreateDialog" class="dialog-overlay" @click.self="cancelCreate">
      <div class="dialog">
        <h2>{{ t("playlist.createNew") }}</h2>
        <input
          ref="nameInput"
          v-model="newPlaylistName"
          type="text"
          :placeholder="t('playlist.namePlaceholder')"
          @keyup.enter="createPlaylist"
          @keyup.esc="cancelCreate"
        />
        <div class="dialog-actions">
          <button class="btn-secondary" @click="cancelCreate">
            {{ t("common.cancel") }}
          </button>
          <button
            class="btn-primary"
            @click="createPlaylist"
            :disabled="!newPlaylistName.trim()"
          >
            {{ t("common.create") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch, nextTick } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import EntityCard from "./ui/EntityCard.vue"

const { t } = useI18n()
const router = useRouter()
const player = usePlayerStore()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)

const totalTracks = ref(0)
const totalArtists = ref(0)
const totalAlbums = ref(0)
const totalPlaylists = ref(0)
const totalFolders = ref(0)
const allTracks = ref([])
const recentlyPlayed = ref([])
const albumSort = ref("recent")
const showCreateDialog = ref(false)
const newPlaylistName = ref("")
const nameInput = ref(null)

async function loadCounts() {
  const [tracks, artists, plist, folders] = await Promise.all([
    window.api.getTracks(),
    window.api.getArtists(),
    window.api.getPlaylists(),
    window.api.getFolders(),
  ])

  allTracks.value = tracks.map(attachCoverUrl)
  totalTracks.value = tracks.length
  totalArtists.value = artists.length
  totalAlbums.value = new Set(tracks.map((t) => t.album).filter(Boolean)).size
  totalPlaylists.value = plist?.length || 0
  totalFolders.value = folders.length
}

async function loadRecentlyPlayed() {
  const tracks = await window.api.getRecentlyPlayed()
  recentlyPlayed.value = tracks.map(attachCoverUrl)
}

// --- Albums grid derived client-side (no getAlbums API) ---
const albums = computed(() => {
  const byName = new Map()
  for (const track of allTracks.value) {
    if (!track.album) continue
    if (!byName.has(track.album)) {
      byName.set(track.album, {
        name: track.album,
        artist: track.artist || t("labels.unknownArtist"),
        cover: track.coverDataUrl,
        tracks: [],
        latestId: track.id,
      })
    } else {
      const entry = byName.get(track.album)
      if (!entry.cover && track.coverDataUrl) entry.cover = track.coverDataUrl
      if (track.id > entry.latestId) entry.latestId = track.id
    }
  }
  return Array.from(byName.values())
})

const sortedAlbums = computed(() => {
  const list = [...albums.value]
  if (albumSort.value === "az") {
    list.sort((a, b) => a.name.localeCompare(b.name))
  } else if (albumSort.value === "artist") {
    list.sort((a, b) => a.artist.localeCompare(b.artist))
  } else {
    list.sort((a, b) => b.latestId - a.latestId)
  }
  return list
})

function formatRelativeTime(sqliteDatetime) {
  if (!sqliteDatetime) return ""
  const then = new Date(sqliteDatetime.replace(" ", "T") + "Z").getTime()
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000))
  if (diffSec < 60) return t("labels.justNow") || "just now"
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour}h ago`
  const diffDay = Math.floor(diffHour / 24)
  return `${diffDay}d ago`
}

function playRecentlyPlayed(track) {
  if (player.queueSource !== "library-recently-played") {
    player.clearQueue()
    player.queue = recentlyPlayed.value.map((t) => ({ ...t }))
    player.queueSource = "library-recently-played"
  }
  const index = player.queue.findIndex((t) => t.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

function openAlbum(album) {
  router.push(`/library/album/${encodeURIComponent(album.name)}`)
}

// Hover-play: queue the whole album and start from its first track.
function playAlbum(album) {
  const tracks = allTracks.value.filter((x) => x.album === album.name)
  if (!tracks.length) return
  player.clearQueue()
  player.queue = tracks.map((x) => ({ ...x }))
  player.queueSource = `library-album-${album.name}`
  player.currentIndex = 0
  player.setTrack(player.queue[0], false)
}

// --- New playlist dialog ---
async function createPlaylist() {
  if (!newPlaylistName.value.trim()) return
  try {
    await playlistsStore.createPlaylist(newPlaylistName.value.trim())
    newPlaylistName.value = ""
    showCreateDialog.value = false
  } catch (error) {
    console.error("Error creating playlist:", error)
  }
}

function cancelCreate() {
  showCreateDialog.value = false
  newPlaylistName.value = ""
}

watch(showCreateDialog, async (open) => {
  if (open) {
    await nextTick()
    nameInput.value?.focus()
  }
})

onMounted(async () => {
  await Promise.all([loadCounts(), loadRecentlyPlayed()])
  await playlistsStore.loadPlaylists()
})
</script>

<style scoped>
.library-page {
  display: flex;
  flex-direction: column;
  gap: 28px;
  min-height: 100%;
}

/* Header */
.library-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}

.header-title {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

.header-title h1 {
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.5rem, 4vw, 3.5rem);
  letter-spacing: -0.02em;
  line-height: 1.05;
  margin: 0;
  color: var(--text-primary);
}

.header-count {
  color: var(--muted-text);
  font-size: 15px;
  font-weight: 500;
}

/* Pill row */
.pill-row {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: var(--radius-full);
  background: var(--side-nav-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.pill:hover {
  background: var(--hover-bg);
  border-color: var(--accent);
}

.pill-count {
  color: var(--muted-text);
  font-weight: 500;
}

/* Body layout: albums grid + right sidebar */
.library-body {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 28px;
  align-items: start;
}

.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.section-title h2 {
  font-size: 22px;
  font-weight: 700;
  color: var(--text-color);
  margin: 0;
}

.sort-toggle {
  display: flex;
  gap: 4px;
}

.sort-toggle button {
  background: transparent;
  border: none;
  color: var(--muted-text);
  font-size: 13px;
  font-weight: 600;
  padding: 4px 10px;
  cursor: pointer;
  border-radius: var(--radius-sm);
}

.sort-toggle button:hover {
  color: var(--text-color);
}

.sort-toggle button.active {
  color: var(--accent);
}

.albums-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-1);
  margin: 0 calc(var(--space-3) * -1);
}

.library-sidebar {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.sidebar-panel {
  background: var(--side-nav-bg);
  border-radius: var(--radius-lg);
  padding: 18px;
}

.sidebar-panel h3 {
  font-size: 16px;
  font-weight: 700;
  color: var(--text-color);
  margin: 0 0 12px;
}

.sidebar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  margin: 0 -10px;
  cursor: pointer;
  border-radius: var(--radius-md);
}

.sidebar-row:hover {
  background: var(--hover-bg);
}

.sidebar-thumb {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  object-fit: cover;
  flex-shrink: 0;
}

.sidebar-thumb.default-cover {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--topbar-bg);
  color: var(--muted-text);
}

.sidebar-row-info {
  flex: 1;
  min-width: 0;
}

.sidebar-row-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-color);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar-row-sub {
  font-size: 12px;
  color: var(--muted-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sidebar-row-time {
  font-size: 12px;
  color: var(--muted-text);
  flex-shrink: 0;
}

.empty-hint {
  color: var(--muted-text);
  font-size: 13px;
  margin: 0;
}

.new-playlist-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 0;
  margin-top: 4px;
  background: transparent;
  border: none;
  color: var(--accent);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
}

.new-playlist-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px dashed var(--border-color);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

/* Empty state */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80px;
  gap: 16px;
}

.empty-icon {
  font-size: 72px;
  opacity: 0.4;
}

.accent-btn {
  padding: 12px 18px;
  border: none;
  border-radius: 12px;
  background: var(--accent);
  color: #fff;
  cursor: pointer;
  font-size: 15px;
  font-weight: 600;
}

.accent-btn:hover {
  background: var(--accent-hover);
}

/* Album detail view */
.dialog-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.dialog {
  background: var(--side-nav-bg);
  border-radius: var(--radius-lg);
  padding: 2rem;
  width: 90%;
  max-width: 400px;
  border: 1px solid var(--border-color);
}

.dialog h2 {
  margin: 0 0 1.5rem;
  font-size: 1.5rem;
  color: var(--text-color);
}

.dialog input {
  width: 100%;
  padding: 0.75rem;
  background: var(--topbar-bg);
  border: 2px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-color);
  font-size: 1rem;
  outline: none;
}

.dialog input:focus {
  border-color: var(--accent);
}

.dialog-actions {
  display: flex;
  gap: 0.75rem;
  margin-top: 1.5rem;
  justify-content: flex-end;
}

.btn-secondary,
.btn-primary {
  padding: 0.75rem 1.5rem;
  border: none;
  border-radius: 6px;
  font-size: 0.95rem;
  font-weight: 500;
  cursor: pointer;
}

.btn-secondary {
  background: var(--topbar-bg);
  color: var(--text-color);
}

.btn-secondary:hover {
  background: var(--border-color);
}

.btn-primary {
  background: var(--accent);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: var(--accent-hover);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

@media (max-width: 900px) {
  .library-body {
    grid-template-columns: 1fr;
  }
}
</style>
