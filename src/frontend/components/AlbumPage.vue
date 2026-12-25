<template>
  <div class="album-page">
    <EmptyState v-if="loaded && !albumTracks.length" :title="t('albumPage.notFound')" />

    <template v-else-if="albumTracks.length">
      <DetailHeader
        class="album-hero"
        title-class="album-title"
        subtitle-class="album-artist"
        meta-class="album-meta"
        :title="albumName"
        :kicker="t('albumPage.label')"
        :subtitle="albumArtist"
        :cover="rawCover"
      >
        <template #art>
          <Cover :src="coverUrl" :alt="albumName" :size="232" radius="lg" :thumb-width="384" :shared-name="`cover-album-${albumName}`" />
        </template>
        <template #meta>
          <span>{{ albumTracks.length }} {{ t("playlist.tracks") }}</span>
          <span>· {{ totalLength }}</span>
          <FormatBadge :track="albumTracks[0]" />
        </template>
        <template #actions>
          <BaseButton class="album-play" variant="primary" size="lg" @click="playAlbumFromStart">
            <Play :size="18" fill="currentColor" aria-hidden="true" />{{ t("playlist.play") }}
          </BaseButton>
          <BaseButton class="album-shuffle" size="lg" @click="shuffleAlbum">
            <Shuffle :size="18" aria-hidden="true" />{{ t("playlist.shuffle") }}
          </BaseButton>
        </template>
      </DetailHeader>

      <TrackList
        :tracks="albumTracks"
        :currentTrack="player.currentTrack"
        :formatDuration="formatTime"
        @select="playAlbumTrack"
      />
    </template>
  </div>
</template>

<script setup>
import DetailHeader from "./ui/DetailHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import { ref, computed, watch, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute } from "vue-router"
import { Play, Shuffle } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { formatTime, formatTotalDuration } from "../utils/playerUtils.js"
import TrackList from "./TrackList.vue"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import EmptyState from "./ui/EmptyState.vue"

const { t } = useI18n()
const route = useRoute()
const player = usePlayerStore()

const allTracks = ref([])
const loaded = ref(false)

// vue-router already decodes params; decoding again would corrupt names containing "%".
const albumName = computed(() => String(route.params.name ?? ""))

const albumTracks = computed(() => allTracks.value.filter((x) => x.album === albumName.value))
const albumArtist = computed(() => albumTracks.value[0]?.artist || t("labels.unknownArtist"))
const rawCover = computed(() => albumTracks.value.find((x) => x.cover)?.cover || "")
const coverUrl = computed(() => albumTracks.value.find((x) => x.coverDataUrl)?.coverDataUrl || "")
const totalLength = computed(() =>
  formatTotalDuration(albumTracks.value.reduce((n, x) => n + (Number(x.duration) || 0), 0))
)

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

</style>
