<template>
  <div class="playlists-wrapper">
    <!-- Playlists Grid View -->
    <div v-if="!selectedPlaylist" class="playlists-page">
    <div class="grid-hero glow-hero has-shader">
      <ShaderBackground variant="clouds" :intensity="0.3" />
      <PageHeader :title="t('nav.playlists')" :meta="t('playlist.countPlaylists', playlists.length)">
        <template #actions>
          <button type="button" class="new-playlist-pill" @click="showCreateDialog = true">
            <Plus :size="15" />
            {{ t("playlist.create") }}
          </button>
        </template>
      </PageHeader>
    </div>
    <div class="playlists-container">
      <!-- Create New Playlist Card -->
      <div class="playlist-card create-card" @click="showCreateDialog = true">
        <div class="card-cover create-cover"><Plus :size="30" /></div>
        <div class="card-info">
          <h3>{{ t("playlist.create") }}</h3>
          <p class="track-count">{{ t("playlist.createNew") }}</p>
        </div>
      </div>

      <!-- Liked Songs Card -->
      <div class="playlist-card liked-card" @click="selectPlaylist('liked')">
        <div class="card-cover liked-cover">
          <i class="fa-solid fa-heart"></i>
        </div>
        <div class="card-info">
          <h3>{{ t("liked.title") }}</h3>
          <p class="track-count">
            {{ likedTracks.length }} {{ t("playlist.tracks") }}
          </p>
        </div>
      </div>

      <!-- Enhanced Songs Card -->
      <div class="playlist-card enhanced-card" @click="selectPlaylist('enhanced')">
        <div class="card-cover enhanced-cover">
          <Sparkles :size="48" />
        </div>
        <div class="card-info">
          <h3>{{ t("enhancedPlaylist.title") }}</h3>
          <p class="track-count">
            {{ enhancedTracks.length }} {{ t("playlist.tracks") }}
          </p>
        </div>
      </div>

      <!-- User Playlists -->
      <div
        v-for="playlist in playlists"
        :key="playlist.id"
        class="playlist-card"
        @click="selectPlaylist(playlist.id)"
      >
        <div class="card-cover">
          <img
            v-if="playlist.coverUrl"
            :src="playlist.coverUrl"
            class="card-cover"
            draggable="false"
          />
          <div v-if="!playlist.coverUrl" class="default-cover">
            <i class="fa-solid fa-music"></i>
          </div>

          <!-- DELETE BUTTON -->
          <button
            class="delete-btn"
            @click.stop="deletePlaylist(playlist.id)"
            title="Delete playlist"
          >
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
        <div class="card-info">
          <h3>{{ playlist.name }}</h3>
          <p class="track-count">
            {{ playlist.track_count }} {{ t("playlist.tracks") }}
          </p>
        </div>
      </div>
    </div>
    </div>

    <!-- Playlist Tracks View -->
    <div v-else class="playlist-view">
      <div class="playlist-hero glow-hero glow-open has-shader">
        <ShaderBackground variant="clouds" :intensity="0.32" />
        <div class="hero-cover">
          <div v-if="selectedPlaylist === 'liked'" class="liked-hero-cover">
            <i class="fa-solid fa-heart"></i>
          </div>
          <div
            v-else-if="selectedPlaylist === 'enhanced'"
            class="enhanced-hero-cover"
          >
            <Sparkles :size="80" />
          </div>
          <img
            v-else-if="currentPlaylistCover"
            class="hero-cover-image"
            :src="currentPlaylistCover"
          />
          <div v-else class="hero-default-cover">
            <ImagePlus :size="36" />
            <p class="cover-placeholder-title">{{ t("playlist.coverPlaceholder") }}</p>
            <p class="cover-placeholder-sub">{{ t("home.browseFiles") }}</p>
          </div>
        </div>
        <div class="hero-info">
          <p class="playlist-type">
            {{
              selectedPlaylist === "liked"
                ? t("playlist.type.liked")
                : selectedPlaylist === "enhanced"
                  ? t("playlist.type.enhanced")
                  : t("playlist.type.playlist")
            }}
          </p>
          <h1>{{ currentPlaylistName }}</h1>
          <p class="playlist-meta">
            {{ currentTracks.length }} {{ t("playlist.tracks") }} · {{ formattedTotalDuration }}
          </p>
          <div class="hero-actions">
            <button
              class="play-btn"
              @click="playFromStart"
              :disabled="!currentTracks.length"
            >
              <Play :size="18" fill="currentColor" />
              <span>{{ t("playlist.play") }}</span>
            </button>
            <button
              class="shuffle-btn"
              @click="shuffleAndPlay"
              :disabled="!currentTracks.length"
            >
              <Shuffle :size="18" />
              <span>{{ t("playlist.shuffle") }}</span>
            </button>
            <button
              v-if="isRealPlaylist"
              class="shuffle-btn add-songs-btn"
              :class="{ active: finderOpen }"
              @click="finderOpen = !finderOpen"
            >
              <Plus :size="18" />
              <span>{{ t("playlistPicker.addSongs") }}</span>
            </button>
            <div
              v-if="selectedPlaylist !== 'liked' && selectedPlaylist !== 'enhanced'"
              class="hero-more"
            >
              <button
                class="more-options-btn"
                :title="t('playlist.moreOptions')"
                @click.stop="heroMenuOpen = !heroMenuOpen"
              >
                <Ellipsis :size="18" />
              </button>
              <div v-if="heroMenuOpen" class="hero-menu">
                <div class="dropdown-item" @click="openRenameDialog">
                  <PencilLine :size="16" /><span>{{ t("playlist.rename") }}</span>
                </div>
                <div class="dropdown-item danger" @click="deletePlaylist(selectedPlaylist)">
                  <Trash2 :size="16" /><span>{{ t("playlist.delete") }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="playlist-tracks">
        <div v-if="!sortedTracks.length && !isRealPlaylist" class="playlist-empty-state">
          <ListMusic :size="48" class="empty-icon" />
          <h2>{{ t("playlist.emptyTitle") }}</h2>
          <p>{{ t("playlist.emptySubtext") }}</p>
          <button class="accent-btn" @click="router.push('/songs')">
            {{ t("playlist.browseAllSongs") }}
          </button>
        </div>
        <template v-else-if="sortedTracks.length">
          <div class="tracks-toolbar">
            <span class="label-mono toolbar-label">
              {{ t("playlist.tracks") }} <span class="sep">/</span>
              <span class="count">{{ sortedTracks.length }}</span>
            </span>
            <TrackSortControls
              v-model:sortField="sortField"
              v-model:sortDirection="sortDirection"
            />
          </div>
          <TrackList
            :tracks="sortedTracks"
            :currentTrack="player.currentTrack"
            :formatDuration="formatTime"
            :currentPlaylistId="
              selectedPlaylist !== 'liked' && selectedPlaylist !== 'enhanced'
                ? selectedPlaylist
                : null
            "
            @select="playTrack"
            @remove-from-playlist="handleRemoveFromPlaylist"
          />
        </template>
      </div>

      <PlaylistSongFinder
        v-if="isRealPlaylist && (finderOpen || !sortedTracks.length)"
        :playlist-id="selectedPlaylist"
        :member-ids="currentTracks.map((tr) => tr.id)"
      />
    </div>

    <!-- Create Dialog -->
    <div
      v-if="showCreateDialog"
      class="dialog-overlay"
      @click.self="cancelCreate"
    >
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

    <!-- Rename Dialog -->
    <div
      v-if="showRenameDialog"
      class="dialog-overlay"
      @click.self="cancelRename"
    >
      <div class="dialog">
        <h2>{{ t("playlist.renameTitle") }}</h2>
        <input
          ref="renameInput"
          v-model="renamePlaylistName"
          type="text"
          @keyup.enter="confirmRename"
          @keyup.esc="cancelRename"
        />
        <div class="dialog-actions">
          <button class="btn-secondary" @click="cancelRename">
            {{ t("common.cancel") }}
          </button>
          <button
            class="btn-primary"
            @click="confirmRename"
            :disabled="!renamePlaylistName.trim()"
          >
            {{ t("common.save") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from "vue"
import { useRoute, useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { Play, Shuffle, Sparkles, ListMusic, ImagePlus, Ellipsis, PencilLine, Trash2, Plus } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { useEnhanceStore } from "../store/enhance.js"
import PageHeader from "./ui/PageHeader.vue"
import PlaylistSongFinder from "./PlaylistSongFinder.vue"
import TrackList from "./TrackList.vue"
import TrackSortControls from "./TrackSortControls.vue"
import { useTrackSort } from "../utils/useTrackSort.js"
import { formatTime, formatTotalDuration } from "../utils/playerUtils.js"
import { useI18n } from "vue-i18n"

const { t } = useI18n()
const player = usePlayerStore()
const route = useRoute()
const router = useRouter()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)
const enhanceStore = useEnhanceStore()

const likedTracks = ref([])
const enhancedTracks = ref([])
const selectedPlaylist = computed(() => route.params.id ?? null)
const playlistTracks = ref({})
const showCreateDialog = ref(false)
const newPlaylistName = ref("")
const nameInput = ref(null)
const heroMenuOpen = ref(false)
const showRenameDialog = ref(false)
const renamePlaylistName = ref("")
const renameInput = ref(null)

// Load liked tracks
async function loadLikedTracks() {
  const result = await window.api.getLikedTracks()
  const withCovers = await Promise.all(
    result.map(async (track) => {
      if (track.cover) {
        const url = track.cover.startsWith("/")
          ? `echovault://${track.cover}`
          : `echovault:///${track.cover}`
        return { ...track, coverDataUrl: url }
      }
      return { ...track, coverDataUrl: null }
    })
  )
  likedTracks.value = withCovers
}

// Load enhanced tracks
async function loadEnhancedTracks() {
  const result = await window.api.getEnhancedTracks()
  const withCovers = await Promise.all(
    result.map(async (track) => {
      if (track.cover) {
        const url = track.cover.startsWith("/")
          ? `echovault://${track.cover}`
          : `echovault:///${track.cover}`
        return { ...track, coverDataUrl: url }
      }
      return { ...track, coverDataUrl: null }
    })
  )
  enhancedTracks.value = withCovers
}

// Create new playlist
async function createPlaylist() {
  if (!newPlaylistName.value.trim()) return

  try {
    const created = await playlistsStore.createPlaylist(newPlaylistName.value.trim())
    newPlaylistName.value = ""
    showCreateDialog.value = false
    // Land inside the new playlist, where the song finder is waiting.
    if (created?.id != null) router.push(`/playlists/${created.id}`)
  } catch (error) {
    console.error("Error creating playlist:", error)
  }
}

function cancelCreate() {
  showCreateDialog.value = false
  newPlaylistName.value = ""
}

// Load playlist tracks
async function loadPlaylistTracks(playlistId) {
  try {
    const result = await window.api.getPlaylistTracks(playlistId)
    const withCovers = await Promise.all(
      result.map(async (track) => {
        if (track.cover) {
          const url = track.cover.startsWith("/")
            ? `echovault://${track.cover}`
            : `echovault:///${track.cover}`
          return { ...track, coverDataUrl: url }
        }
        return { ...track, coverDataUrl: null }
      })
    )
    playlistTracks.value[playlistId] = withCovers
  } catch (error) {
    console.error("Error loading playlist tracks:", error)
  }
}

// Select playlist
function selectPlaylist(playlistId) {
  router.push(playlistId ? `/playlists/${playlistId}` : "/playlists")
}

// Handle remove from playlist
async function handleRemoveFromPlaylist({ track, playlistId }) {
  try {
    await window.api.removeTrackFromPlaylist(playlistId, track.id)
    // Reload the playlist tracks
    delete playlistTracks.value[playlistId]
    await loadPlaylistTracks(playlistId)
    // Reload playlists to update track counts (sidebar + grid)
    await playlistsStore.loadPlaylists(true)
  } catch (error) {
    console.error("Error removing track from playlist:", error)
  }
}

// delete a playlist
async function deletePlaylist(id) {
  if (!confirm(t("playlist.confirmDelete") || "Delete this playlist?")) return

  try {
    const wasViewing = String(selectedPlaylist.value) === String(id)
    await playlistsStore.deletePlaylist(id)

    // If currently viewing this playlist, go back
    if (wasViewing) {
      router.push("/playlists")
    }
  } catch (err) {
    console.error("Failed to delete playlist:", err)
  }
}

// rename a playlist
function openRenameDialog() {
  renamePlaylistName.value = currentPlaylistName.value
  showRenameDialog.value = true
  heroMenuOpen.value = false
}

function cancelRename() {
  showRenameDialog.value = false
  renamePlaylistName.value = ""
}

async function confirmRename() {
  if (!renamePlaylistName.value.trim()) return
  await playlistsStore.renamePlaylist(selectedPlaylist.value, renamePlaylistName.value.trim())
  showRenameDialog.value = false
}

// Current tracks and playlist info
const currentTracks = computed(() => {
  if (selectedPlaylist.value === "liked") {
    return likedTracks.value
  }
  if (selectedPlaylist.value === "enhanced") {
    return enhancedTracks.value
  }
  return playlistTracks.value[selectedPlaylist.value] || []
})

const { sortField, sortDirection, sortedTracks } = useTrackSort(
  currentTracks,
  "echovault-sort-playlist"
)

const totalDurationSeconds = computed(() =>
  currentTracks.value.reduce((sum, t) => sum + (t.duration || 0), 0)
)
const formattedTotalDuration = computed(() => formatTotalDuration(totalDurationSeconds.value))

const currentPlaylistName = computed(() => {
  if (selectedPlaylist.value === "liked") return t("liked.title")
  if (selectedPlaylist.value === "enhanced") return t("enhancedPlaylist.title")
  const playlist = playlists.value.find(
    (p) => String(p.id) === String(selectedPlaylist.value)
  )
  return playlist?.name || ""
})

const currentPlaylistCover = computed(() => {
  if (selectedPlaylist.value === "liked" || selectedPlaylist.value === "enhanced")
    return null
  const playlist = playlists.value.find(
    (p) => String(p.id) === String(selectedPlaylist.value)
  )
  return playlist?.coverUrl || null
})

// Play track
function playTrack(track) {
  const queueSource =
    selectedPlaylist.value === "liked" || selectedPlaylist.value === "enhanced"
      ? selectedPlaylist.value
      : `playlist-${selectedPlaylist.value}`

  if (player.queueSource !== queueSource) {
    player.clearQueue()
    player.queue = sortedTracks.value.map((t) => ({ ...t }))
    player.queueSource = queueSource
  }

  const index = player.queue.findIndex((t) => t.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

function playFromStart() {
  if (sortedTracks.value.length) playTrack(sortedTracks.value[0])
}

function shuffleAndPlay() {
  if (!sortedTracks.value.length) return
  if (!player.shuffleEnabled) player.toggleShuffle()
  const randomIndex = Math.floor(Math.random() * sortedTracks.value.length)
  playTrack(sortedTracks.value[randomIndex])
}

// Watch for dialog show to focus input
watch(showCreateDialog, async (newVal) => {
  if (newVal) {
    await nextTick()
    nameInput.value?.focus()
  }
})

watch(showRenameDialog, async (newVal) => {
  if (newVal) {
    await nextTick()
    renameInput.value?.focus()
  }
})

function closeHeroMenu() {
  heroMenuOpen.value = false
}

watch(() => player.likedUpdated, loadLikedTracks)

// Songs added/removed anywhere (picker, finder, track menus): refetch the open playlist.
const finderOpen = ref(false)
const isRealPlaylist = computed(
  () => !!selectedPlaylist.value && !["liked", "enhanced"].includes(String(selectedPlaylist.value))
)
watch(
  () => playlistsStore.version,
  () => {
    if (!isRealPlaylist.value) return
    delete playlistTracks.value[selectedPlaylist.value]
    loadPlaylistTracks(selectedPlaylist.value)
  }
)
watch(() => route.params.id, () => (finderOpen.value = false))
watch(() => enhanceStore.completedCount, loadEnhancedTracks)

watch(
  () => route.params.id,
  (id) => {
    if (id && id !== "liked" && id !== "enhanced") loadPlaylistTracks(id)
  },
  { immediate: true }
)

onMounted(() => {
  loadLikedTracks()
  loadEnhancedTracks()
  playlistsStore.loadPlaylists()
  document.addEventListener("click", closeHeroMenu)
})

onUnmounted(() => {
  document.removeEventListener("click", closeHeroMenu)
})
</script>

<style scoped>
.playlists-wrapper {
  width: 100%;
}

.grid-hero {
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) var(--space-4);
  padding: var(--space-5) var(--space-5) var(--space-3);
}

.new-playlist-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px 16px;
  border: none;
  border-radius: var(--radius-full);
  background: var(--accent);
  color: var(--accent-contrast);
  font-size: var(--font-size-sm);
  font-weight: 600;
  cursor: pointer;
  transition: transform var(--dur-base) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.new-playlist-pill:hover {
  background: var(--accent-hover);
  transform: translateY(-2px);
}

.new-playlist-pill:active {
  transform: scale(0.97);
}

.playlists-container {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-1);
  max-width: 100%;
}

/* Cards match EntityCard: borderless until hovered, then a ring + lift */
.playlist-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
  padding: var(--space-3);
  border: 1px solid transparent;
  border-radius: var(--radius-lg);
  cursor: pointer;
  transition: transform var(--dur-base) var(--ease-out), background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.playlist-card:nth-child(2) { animation-delay: 40ms; }
.playlist-card:nth-child(3) { animation-delay: 80ms; }
.playlist-card:nth-child(4) { animation-delay: 120ms; }
.playlist-card:nth-child(5) { animation-delay: 160ms; }
.playlist-card:nth-child(6) { animation-delay: 200ms; }
.playlist-card:nth-child(n + 7) { animation-delay: 240ms; }

.playlist-card:hover {
  background: var(--surface-2);
  border-color: var(--border-strong);
  box-shadow: var(--shadow-float);
  transform: translateY(-3px);
}

.playlist-card:active {
  transform: translateY(0) scale(0.98);
}

.playlist-card .card-cover {
  transition: transform var(--dur-slow) var(--ease-out);
}

.playlist-card:hover .card-cover {
  transform: scale(1.03);
}

/* Create card: a dashed cover tile, same footprint as the others */
.create-cover {
  display: grid;
  place-items: center;
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  border: 1px dashed var(--border-strong);
  color: var(--text-secondary);
  transition: transform var(--dur-slow) var(--ease-out), color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.create-card:hover .create-cover {
  color: var(--text-primary);
  border-color: var(--text-secondary);
}

.create-cover svg {
  transition: transform var(--dur-base) var(--ease-spring);
}

.create-card:hover .create-cover svg {
  transform: rotate(90deg) scale(1.1);
}

/* Liked / Enhanced covers */
.liked-card .liked-cover {
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #ff7a93 0%, #b8326f 100%);
  color: #fff;
}

.enhanced-card .enhanced-cover {
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #8b6cff 0%, #3b82f6 100%);
  color: #fff;
}

.liked-cover svg { width: 56px; height: 56px; }
.enhanced-cover svg { width: 48px; height: 48px; }

/* Card cover */
.card-cover {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  margin-bottom: var(--space-2);
  border-radius: var(--radius-md);
  background-color: var(--surface-3);
  background-size: cover;
  background-position: center;
  overflow: hidden;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06), 0 8px 24px rgba(0, 0, 0, 0.35);
}

img.card-cover {
  object-fit: cover;
}

.default-cover {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
}

.default-cover svg {
  width: 48px;
  height: 48px;
  stroke-width: 1.5;
}

.card-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.card-info h3 {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-sm);
  font-weight: 600;
  letter-spacing: -0.005em;
  color: var(--text-primary);
}

.track-count {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.02em;
  color: var(--text-tertiary);
}

/* Playlist View */
.playlist-view {
  position: relative;
  width: 100%;
  min-height: 100%;
}

/* fav icons (grid view) */
i.fa-plus,
.fa-trash {
  font-size: 24px;
  color: currentColor;
}

.fa-heart,
.fa-music {
  font-size: 48px; /* adjust to your container */
  color: currentColor; /* inherits text color */
}

/* Playlist Hero */
.playlist-hero {
  display: flex;
  align-items: flex-end;
  gap: var(--space-5);
  /* bleed to the card edges, like the album page */
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  padding: var(--space-6) var(--space-5) var(--space-5);
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--accent) 26%, transparent),
    color-mix(in srgb, var(--accent) 6%, transparent) 70%,
    transparent
  );
}

.hero-cover {
  width: 200px;
  height: 200px;
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--shadow-lg);
  flex-shrink: 0;
}

.liked-hero-cover {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #ff7a93 0%, #b8326f 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
}

.liked-hero-cover svg {
  width: 80px;
  height: 80px;
}

.enhanced-hero-cover {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #8b6cff 0%, #3b82f6 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
}

.hero-cover-image {
  width: 100%;
  height: 100%;
  background-size: cover;
  background-position: center;
}

.hero-default-cover {
  width: 100%;
  height: 100%;
  background: transparent;
  border: 2px dashed var(--border-color);
  border-radius: var(--radius-lg);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: var(--muted-text);
}

.hero-default-cover svg {
  stroke-width: 1.5;
}

.cover-placeholder-title {
  font-size: 0.85rem;
  font-weight: 600;
  margin: 0;
}

.cover-placeholder-sub {
  font-size: 0.75rem;
  margin: 0;
  opacity: 0.8;
}

.hero-info {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding-bottom: 1rem;
}

.playlist-type {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.14em;
  color: var(--text-secondary);
  margin: 0;
}

.hero-info h1 {
  font-family: var(--font-display);
  font-size: clamp(2.5rem, 5vw, 4.5rem);
  font-weight: 400;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  margin: 0;
  line-height: 1;
}

.playlist-meta {
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-tertiary);
  margin: 0;
}

.hero-actions {
  display: flex;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.hero-actions .play-btn,
.hero-actions .shuffle-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 22px;
  border-radius: var(--radius-full);
  font-weight: 600;
  font-size: 0.95rem;
  cursor: pointer;
}

.hero-actions .play-btn {
  background: var(--accent);
  color: var(--accent-contrast);
  border: none;
  transition:
    background-color 0.2s ease,
    transform 0.1s ease;
}

.hero-actions .play-btn:hover:not(:disabled) {
  background: var(--accent-hover);
  transform: scale(1.03);
}

.hero-actions .shuffle-btn {
  background: transparent;
  color: var(--text-primary);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  border: none;
  transition: background-color var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-spring);
}

.hero-actions .shuffle-btn:hover:not(:disabled) {
  background: var(--surface-3);
}

.hero-actions .shuffle-btn:active:not(:disabled),
.hero-actions .play-btn:active:not(:disabled) {
  transform: scale(0.96);
}

.hero-actions button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.hero-more {
  position: relative;
}

.more-options-btn {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-full);
  background: var(--hover-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.2s ease;
}

.more-options-btn:hover {
  background: var(--border-color);
}

.hero-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 180px;
  background: var(--side-nav-bg);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  padding: 6px;
  z-index: 20;
}

.hero-menu .dropdown-item {
  padding: 9px 10px;
  border-radius: var(--radius-sm);
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.hero-menu .dropdown-item:hover {
  background: var(--hover-bg);
}

.hero-menu .dropdown-item.danger {
  color: #ff4a4a;
}

/* Playlist Tracks */
.playlist-tracks {
  padding: 2rem;
}

.tracks-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}

.toolbar-label {
  flex: 1;
  align-items: center;
  text-transform: lowercase;
}

.toolbar-label::after {
  content: "";
  flex: 1;
  height: 1px;
  background: linear-gradient(90deg, var(--border-strong), transparent);
}

.tracks-toolbar :deep(.sort-controls) {
  margin-bottom: 0;
}

.playlist-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 4rem 2rem;
  gap: 0.75rem;
}

.playlist-empty-state .empty-icon {
  color: var(--muted-text);
  opacity: 0.4;
  margin-bottom: 0.5rem;
}

.playlist-empty-state h2 {
  margin: 0;
  color: var(--text-color);
  font-size: 1.25rem;
}

.playlist-empty-state p {
  margin: 0;
  color: var(--muted-text);
  font-size: 0.95rem;
}

.playlist-empty-state .accent-btn {
  margin-top: 0.5rem;
}

/* Dialog */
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
  margin: 0 0 1.5rem 0;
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
  transition: border-color 0.2s;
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
  transition: all 0.2s;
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
  color: var(--accent-contrast);
}

.btn-primary:hover:not(:disabled) {
  background: var(--accent-hover);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Delete: a round chip in the cover's corner, revealed on hover */
.delete-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: var(--text-primary);
  opacity: 0;
  transform: scale(0.85);
  cursor: pointer;
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-spring),
    background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
  z-index: 5;
}

.delete-btn:hover {
  background: var(--danger);
  color: #fff;
}

.delete-btn svg,
.delete-btn .fa-trash {
  width: 14px;
  height: 14px;
  font-size: 13px;
}

.playlist-card:hover .delete-btn,
.delete-btn:focus-visible {
  opacity: 1;
  transform: scale(1);
}

@media (max-width: 768px) {
  .playlists-container {
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  }

  .playlist-card {
    padding: var(--space-2);
  }

  .playlist-hero {
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 2rem 1rem;
  }

  .hero-cover {
    width: 160px;
    height: 160px;
  }

  .hero-info h1 {
    font-size: 2rem;
  }

  .playlist-tracks {
    padding: 1rem;
  }
}
</style>
