<template>
  <ul class="yt-list">
    <li v-for="(track, i) in tracks" :key="`${track.video_id}-${i}`" class="yt-item">
      <button
        type="button"
        class="yt-row"
        :class="{ playing: player.currentTrack?.file_path === track.file_path }"
        :aria-current="player.currentTrack?.file_path === track.file_path ? 'true' : undefined"
        @click="emit('play', i)"
      >
        <Cover :src="track.cover || ''" alt="" :size="44" radius="sm" />
        <span class="yt-meta">
          <span class="yt-title">{{ track.title }}</span>
          <span class="yt-artist">{{ track.artist }}</span>
        </span>
        <span class="yt-album">{{ track.album }}</span>
        <span class="yt-time">{{ track.duration ? formatTime(track.duration) : "" }}</span>
      </button>
      <span class="yt-actions">
        <IconButton v-if="youtube.signedIn" :label="t(youtube.isLiked(track) ? 'playerBar.unlike' : 'playerBar.like')" :aria-pressed="youtube.isLiked(track) ? 'true' : 'false'" data-action="like" @click="like(track)">
          <Heart :size="16" :fill="youtube.isLiked(track) ? 'currentColor' : 'none'" aria-hidden="true" />
        </IconButton>
        <IconButton v-if="youtube.signedIn" :label="t('playlistPicker.title')" data-action="add" @click="picker.show(track)">
          <ListPlus :size="16" aria-hidden="true" />
        </IconButton>
        <IconButton v-if="track.artist_id" :label="t('youtube.goToArtist')" data-action="artist" @click="goToArtist(track)">
          <User :size="16" aria-hidden="true" />
        </IconButton>
        <IconButton v-if="removable" :label="t('youtube.remove')" data-action="remove" @click="emit('remove', track)">
          <X :size="16" aria-hidden="true" />
        </IconButton>
      </span>
    </li>
  </ul>
</template>

<script setup>
import { onMounted } from "vue"
import { useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { Heart, ListPlus, User, X } from "@lucide/vue"
import Cover from "./ui/Cover.vue"
import IconButton from "./ui/IconButton.vue"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { useTrackLike } from "../utils/playerUtils.js"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"

defineProps({ tracks: { type: Array, required: true }, removable: { type: Boolean, default: false } })
const emit = defineEmits(["play", "remove"])
const player = usePlayerStore()
const youtube = useYouTubeLibrary()
const picker = usePlaylistPickerStore()
const router = useRouter()
const { t } = useI18n()
const { toggleLikedSong } = useTrackLike(player, t)

const like = (track) => toggleLikedSong({ ...track })
const goToArtist = (track) => router.push({ path: "/youtube", query: { artist: track.artist_id } })
onMounted(() => youtube.load())
</script>

<style scoped>
.yt-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.yt-item > .yt-row {
  flex: 1;
  min-width: 0;
}

.yt-actions {
  display: flex;
  flex: none;
}

.yt-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.yt-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 2fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  color: var(--text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.yt-row:hover {
  background: color-mix(in srgb, var(--text-primary) 8%, transparent);
}

.yt-row.playing .yt-title {
  color: var(--accent);
}

.yt-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.yt-title,
.yt-artist,
.yt-album {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.yt-artist,
.yt-album,
.yt-time {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}
</style>
