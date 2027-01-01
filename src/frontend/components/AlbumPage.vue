<template>
  <div class="album-page">
    <EmptyState v-if="loaded && !albumTracks.length" :title="t('albumPage.notFound')" />

    <template v-else-if="albumTracks.length">
      <section class="album-hero glow-hero glow-open has-shader" :style="heroStyle">
        <ShaderBackground variant="aurora" :tint="tintRgb" :intensity="0.34" />
        <Cover
          class="album-cover"
          :src="coverUrl"
          :alt="albumName"
          :size="232"
          radius="lg"
          :thumb-width="384"
          :shared-name="`cover-album-${albumName}-${albumBy}`"
        />
        <div class="album-info">
          <p class="album-kicker">{{ t("albumPage.label") }}</p>
          <h1 class="album-title">{{ albumName }}</h1>
          <p class="album-artist">{{ showArtists(albumArtist) }}</p>
          <p class="album-meta">
            <span>{{ t("artists.tracks", albumTracks.length) }}</span>
            <span>· {{ totalLength }}</span>
            <span v-if="year">· {{ year }}</span>
            <span v-if="genre">· {{ genre }}</span>
            <FormatBadge v-if="sameFormat" :track="albumTracks[0]" />
            <span v-else>· {{ albumFormat(albumTracks, t("library.mixedFormats")) }}</span>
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
        selectable
        v-model:selected="selectedIds"
        :tracks="albumTracks"
        :currentTrack="player.currentTrack"
        :formatDuration="formatTime"
        @select="playAlbumTrack"
      />
      <SelectionBar :tracks="selectedTracks" @clear="selectedIds = []" />
    </template>
  </div>
</template>

<script setup>
import SelectionBar from "./SelectionBar.vue"
import { useSelection } from "../utils/useSelection.js"
import { describeFormat } from "../utils/audioFormat.js"
import { showArtists } from "../utils/artistLinks.js"
import { albumFormat, albumOwner, albumOrder } from "../utils/album.js"
import ShaderBackground from "./ui/ShaderBackground.vue"
import { ref, computed, watch, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute } from "vue-router"
import { Play, Shuffle } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { formatTime, formatTotalDuration } from "../utils/playerUtils.js"
import { extractPalette } from "../utils/palette.js"
import TrackList from "./TrackList.vue"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import EmptyState from "./ui/EmptyState.vue"

const { t } = useI18n()
const route = useRoute()
const player = usePlayerStore()

const allTracks = ref([])
const loaded = ref(false)
const palette = ref(null)

// vue-router already decodes params; decoding again would corrupt names containing "%".
const albumName = computed(() => String(route.params.name ?? ""))

// Without ?by= (an old link) every album of that name is shown.
const albumBy = computed(() => (route.query.by == null ? null : String(route.query.by)))
const albumTracks = computed(() =>
  allTracks.value
    .filter((x) => x.album === albumName.value && (albumBy.value === null || albumOwner(x) === albumBy.value))
    .sort(albumOrder)
)
// The badge speaks for the whole album only when every song reads the same
const sameFormat = computed(
  () => new Set(albumTracks.value.map(describeFormat).map((i) => `${i.codec} ${i.detail}`)).size === 1
)

const albumArtist = computed(
  () => albumTracks.value[0]?.album_artist || albumTracks.value[0]?.artist || t("labels.unknownArtist")
)
const year = computed(() => albumTracks.value.find((x) => x.year)?.year)
const genre = computed(() => albumTracks.value.find((x) => x.genre)?.genre)
const rawCover = computed(() => albumTracks.value.find((x) => x.cover)?.cover || "")
const coverUrl = computed(() => albumTracks.value.find((x) => x.coverDataUrl)?.coverDataUrl || "")
const totalLength = computed(() =>
  formatTotalDuration(albumTracks.value.reduce((n, x) => n + (Number(x.duration) || 0), 0))
)

const { selectedIds, selected: selectedTracks } = useSelection(albumTracks)

const tintRgb = computed(() => {
  const c = palette.value?.vibrant
  return c ? `${c.r}, ${c.g}, ${c.b}` : ""
})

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
  const source = `library-album-${albumName.value}${albumBy.value === null ? "" : `-${albumBy.value}`}`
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

onMounted(async () => {
  allTracks.value = ((await window.api.getTracks()) || []).map(attachCoverUrl)
  loaded.value = true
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
  --tint: var(--hero-tint);
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: var(--space-5);
  padding: var(--space-5);
  margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  background: linear-gradient(
    to bottom,
    rgba(var(--hero-tint), 0.38),
    rgba(var(--hero-tint), 0.1) 70%,
    transparent
  );
  animation: fade-in var(--dur-slow) var(--ease-out) both;
}

.album-cover {
  flex: none;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 24px 60px rgba(0, 0, 0, 0.55);
  animation: rise-in var(--dur-hero) var(--ease-out) backwards;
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
