<template>
  <div class="album-page">
    <EmptyState v-if="loaded && !albumTracks.length" :title="t('albumPage.notFound')" />

    <template v-else-if="albumTracks.length">
      <section class="album-hero" :style="heroStyle">
        <button class="album-back" type="button" :aria-label="t('common.back')" @click="router.back()">
          <ArrowLeft :size="18" />
        </button>
        <Cover
          class="album-cover"
          :src="coverUrl"
          :alt="albumName"
          :size="232"
          radius="lg"
          :thumb-width="384"
          :shared-name="`cover-album-${albumName}`"
        />
        <div class="album-info">
          <p class="album-kicker">{{ t("albumPage.label") }}</p>
          <h1 class="album-title">{{ albumName }}</h1>
          <p class="album-artist">{{ albumArtist }}</p>
          <p class="album-meta">
            <span>{{ albumTracks.length }} {{ t("playlist.tracks") }}</span>
            <span>· {{ totalLength }}</span>
            <FormatBadge :track="albumTracks[0]" />
          </p>
          <div class="album-actions">
            <button class="album-play" type="button" @click="playAlbumFromStart">
              <Play :size="18" fill="currentColor" />
              <span>{{ t("playlist.play") }}</span>
            </button>
            <button class="album-shuffle" type="button" @click="shuffleAlbum">
              <Shuffle :size="18" />
              <span>{{ t("playlist.shuffle") }}</span>
            </button>
          </div>
        </div>
      </section>

      <TrackList
        :tracks="albumTracks"
        :currentTrack="player.currentTrack"
        :formatDuration="formatTime"
        :playlists="playlists"
        :currentPlaylistId="null"
        @select="playAlbumTrack"
        @add-to-playlist="handleAddToPlaylist"
      />
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { ArrowLeft, Play, Shuffle } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore } from "../store/playlists.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { formatTime, formatTotalDuration } from "../utils/playerUtils.js"
import { extractPalette } from "../utils/palette.js"
import TrackList from "./TrackList.vue"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import EmptyState from "./ui/EmptyState.vue"

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const player = usePlayerStore()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)

const allTracks = ref([])
const loaded = ref(false)
const palette = ref(null)

// vue-router already decodes params; decoding again would corrupt names containing "%".
const albumName = computed(() => String(route.params.name ?? ""))

const albumTracks = computed(() => allTracks.value.filter((x) => x.album === albumName.value))
const albumArtist = computed(() => albumTracks.value[0]?.artist || t("labels.unknownArtist"))
const rawCover = computed(() => albumTracks.value.find((x) => x.cover)?.cover || "")
const coverUrl = computed(() => albumTracks.value.find((x) => x.coverDataUrl)?.coverDataUrl || "")
const totalLength = computed(() =>
  formatTotalDuration(albumTracks.value.reduce((n, x) => n + (Number(x.duration) || 0), 0))
)

const heroStyle = computed(() => {
  const c = palette.value?.vibrant
  return c ? { "--hero-tint": `${c.r}, ${c.g}, ${c.b}` } : {}
})

let token = 0
watch(rawCover, async (cover) => {
  const mine = ++token
  const p = cover ? await extractPalette(cover) : null
  if (mine === token) palette.value = p
})

function playAlbumTrack(track) {
  const source = `library-album-${albumName.value}`
  if (player.queueSource !== source) {
    player.clearQueue()
    player.queue = albumTracks.value.map((x) => ({ ...x }))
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

function playAlbumFromStart() {
  if (albumTracks.value.length) playAlbumTrack(albumTracks.value[0])
}

function shuffleAlbum() {
  if (!albumTracks.value.length) return
  if (!player.shuffleEnabled) player.toggleShuffle()
  playAlbumTrack(albumTracks.value[Math.floor(Math.random() * albumTracks.value.length)])
}

async function handleAddToPlaylist({ track, playlistId }) {
  await window.api.addTrackToPlaylist(playlistId, track.id)
  await playlistsStore.loadPlaylists(true)
}

onMounted(async () => {
  allTracks.value = ((await window.api.getTracks()) || []).map(attachCoverUrl)
  loaded.value = true
  await playlistsStore.loadPlaylists()
})
</script>

<style scoped>
.album-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  min-height: 100%;
}

.album-hero {
  --hero-tint: 120, 120, 120;
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: var(--space-5);
  padding: calc(var(--space-8) + var(--space-4)) var(--space-5) var(--space-5);
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  background: linear-gradient(
    to bottom,
    rgba(var(--hero-tint), 0.38),
    rgba(var(--hero-tint), 0.1) 70%,
    transparent
  );
  animation: fade-in var(--dur-slow) var(--ease-out) both;
}

.album-back {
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
  color: var(--text-primary);
  cursor: pointer;
}

.album-cover {
  flex: none;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
}

.album-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.album-kicker {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.album-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2.5rem, 5vw, 4.5rem);
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.album-artist {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--text-primary);
}

.album-meta {
  margin: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.album-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.album-play,
.album-shuffle {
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

.album-play {
  background: var(--accent);
  color: var(--accent-contrast);
}

.album-shuffle {
  background: var(--surface-3);
  color: var(--text-primary);
}

.album-play:hover,
.album-shuffle:hover {
  transform: scale(1.04);
}

.album-play:active,
.album-shuffle:active {
  transform: scale(0.97);
}
</style>
