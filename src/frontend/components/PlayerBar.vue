<template>
  <div class="playerbar-wrapper">
    <!-- === PROGRESS BAR === -->
    <div class="progress-bar-row">
      <span class="time-label time-elapsed">{{ formatTime(player.currentTime) }}</span>
      <div
        class="progress-bar"
        :class="{ dragging: isDragging }"
        :style="{ '--p': safeProgress }"
        @mousedown="startDrag($event)"
        @mousemove="showHoverTime($event)"
        @mouseleave="hideHoverTime"
      >
        <div class="progress-track">
          <div class="progress-fill"></div>
          <div class="progress-thumb"></div>
        </div>
        <div
          v-if="hoverTimeVisible"
          class="hover-time"
          :style="{ left: hoverX + 'px' }"
        >
          {{ formatTime(hoverTime) }}
        </div>
      </div>
      <span class="time-label time-remaining">-{{ formatTime(player.duration - player.currentTime) }}</span>
    </div>

    <footer class="player-bar floating" :style="playerBarStyle">
      <!-- LEFT: Song Info -->
      <div class="song-info">
        <Cover
          class="song-cover"
          :src="player.currentTrack?.coverDataUrl || ''"
          :size="52"
          radius="md"
          :thumb-width="128"
          alt="Album Art"
        />

        <div class="song-details">
          <p>{{ player.currentTrack?.title || t("labels.noTrackSelected") }}</p>
          <small class="artist-name" @click="openArtistFromPlayer">
            {{ player.currentTrack?.artist || t("labels.unknownArtist") }}
          </small>
        </div>
        <div class="chip-stack">
          <SignalChip />
          <EngineChip />
        </div>
      </div>

      <!-- CENTER: Playback cluster -->
      <div class="controls">
        <button
          @click="player.toggleShuffle"
          class="icon-btn toggle-shuffle"
          :class="{ active: player.shuffleEnabled }"
          :title="player.shuffleEnabled ? 'Shuffle: On' : 'Shuffle: Off'"
        >
          <Shuffle :size="17" />
        </button>

        <button
          @click="playPreviousTrack"
          class="icon-btn"
          :disabled="!player.hasPrevious"
          :class="{ disabled: !player.hasPrevious }"
        >
          <SkipBack :size="18" />
        </button>

        <button @click="togglePlay" class="icon-btn play-btn">
          <component
            :is="isPlaying ? Pause : Play"
            :size="24"
            fill="currentColor"
          />
        </button>

        <button
          @click="playNextTrack"
          class="icon-btn"
          :disabled="!player.hasNext"
          :class="{ disabled: !player.hasNext }"
        >
          <SkipForward :size="18" />
        </button>

        <button
          @click="player.toggleRepeat"
          class="icon-btn"
          :class="player.repeatMode"
          :title="`Repeat: ${player.repeatMode}`"
        >
          <component
            :is="player.repeatMode === 'one' ? Repeat1 : Repeat"
            :size="17"
          />
        </button>
      </div>

      <!-- RIGHT: Utility cluster + Volume -->
      <div class="right-section">
        <div class="track-utils">
          <button
            @click="toggleMiniPlayerMode"
            class="icon-btn"
            :title="t('miniPlayer.toggle')"
          >
            <component :is="isMiniPlayerActive ? Minimize2 : Maximize2" :size="17" />
          </button>
          <button
            @click="togglePlayListQueueView"
            class="icon-btn"
            :title="`Show Queue`"
          >
            <ListMusic :size="17" />
          </button>
          <button
            @click="toggleImmersiveMode"
            class="icon-btn"
            title="Toggle Immersive Mode"
          >
            <Cast :size="17" />
          </button>
          <button
            @click="openEqualizer"
            class="icon-btn"
            :title="t('labels.equalizer')"
          >
            <SlidersHorizontal :size="17" />
          </button>
          <button
            @click="toggleLikedSong()"
            class="icon-btn like-btn"
            :class="{ 'is-liked': player.currentTrack?.isLiked }"
            :title="`Like Song`"
          >
            <Heart
              :size="17"
              :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'"
            />
          </button>
          <button
            @click="player.toggleLyricsPanel()"
            class="icon-btn"
            :class="{ active: player.showLyricsPanel }"
            :title="t('labels.showLyrics')"
          >
            <Captions :size="17" />
          </button>
        </div>

        <div class="volume">
          <button
            @click="toggleMute"
            class="icon-btn"
            :title="`Volume: ${volume}%`"
          >
            <component :is="currentVolumeIcon" :size="17" />
          </button>

          <input
            type="range"
            min="0"
            max="100"
            v-model="volume"
            @input="onVolumeChange"
            class="volume-slider"
            :style="{ '--range-progress': volume + '%' }"
            :title="`Volume: ${volume}%`"
          />
        </div>
      </div>
    </footer>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import { usePlayerStore } from "../store/player.js"
import { useRouter } from "vue-router"
import { extractPalette } from "../utils/palette.js"
import SignalChip from "./ui/SignalChip.vue"
import EngineChip from "./ui/EngineChip.vue"
import Cover from "./ui/Cover.vue"
import {
  Shuffle,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Repeat,
  Repeat1,
  Heart,
  ListMusic,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Cast,
  Captions,
} from "@lucide/vue"

import {
  formatTime,
  useVolumeControl,
  useProgressBar,
  usePlaybackControls,
  useTrackLike,
  getVolumeIcon,
} from "../utils/playerUtils.js"
import { useI18n } from "vue-i18n"
import {
  isMiniPlayerActive,
  enterMiniPlayer,
  exitMiniPlayer,
} from "../utils/miniPlayerState.js"

const { t } = useI18n()
const emit = defineEmits([
  "toggle-queue",
  "toggle-immersive-mode",
  "open-equalizer",
])

const props = defineProps({
  isInImmersiveMode: {
    type: Boolean,
    default: false,
  },
})

const player = usePlayerStore()
const isPlaying = computed(() => player.isPlaying)
const router = useRouter()

const { volume, onVolumeChange, toggleMute } = useVolumeControl(player)
const {
  hoverTimeVisible,
  hoverTime,
  hoverX,
  isDragging,
  showHoverTime,
  hideHoverTime,
  startDrag,
} = useProgressBar(player)
const { togglePlay, playPreviousTrack, playNextTrack } =
  usePlaybackControls(player)
const { toggleLikedSong } = useTrackLike(player)

const currentVolumeIcon = computed(() =>
  getVolumeIcon(volume.value, { Volume: Volume2, VolumeMute: VolumeX })
)

const togglePlayListQueueView = () => {
  emit("toggle-queue")
}

const toggleImmersiveMode = () => {
  emit("toggle-immersive-mode")
}

const openEqualizer = () => {
  emit("open-equalizer")
}

const toggleMiniPlayerMode = () => {
  if (isMiniPlayerActive.value) {
    exitMiniPlayer()
  } else {
    enterMiniPlayer()
  }
}

const openArtistFromPlayer = () => {
  if (!player.currentTrack?.artist_id) return

  router.push(`/artists/${player.currentTrack.artist_id}`)
}

// Adaptive PlayerBar tint. The palette comes from the main process over the
// cover:pixels IPC (canvas readback of echovault:// images is tainted).
const coverTint = ref(null)
let tintToken = 0
watch(
  () => player.currentTrack?.cover,
  async (cover) => {
    const mine = ++tintToken
    const palette = cover ? await extractPalette(cover) : null
    if (mine === tintToken) coverTint.value = palette?.vibrant || null
  },
  { immediate: true }
)

const safeProgress = computed(() => {
  const p = player.progress
  return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0
})

const playerBarStyle = computed(() => {
  const c = coverTint.value
  return {
    "--cover-tint": c ? `${c.r}, ${c.g}, ${c.b}` : "0, 0, 0",
    "--cover-tint-opacity": c ? "0.25" : "0",
  }
})
</script>

<style scoped>
/* Player bar – includes playback controls, song info, volume */

.playerbar-wrapper {
  padding: 10px 20px 16px;
  -webkit-app-region: no-drag;
}

/* Playback progress bar */
.progress-bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 14px 10px;
}

.time-label {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  min-width: 34px;
  flex-shrink: 0;
}

.time-elapsed {
  text-align: right;
}

.progress-bar {
  position: relative;
  flex: 1;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
}

.progress-track {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--border-strong);
  container-type: inline-size;
  transition: height var(--dur-fast) var(--ease-out);
}

.progress-bar:hover .progress-track,
.progress-bar.dragging .progress-track {
  height: 6px;
}

/* Fill is scaled, not resized: compositor-only animation. The store ticks at
   ~5Hz, so a short linear transition turns the steps into smooth motion. */
.progress-fill {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--accent);
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
  transition: transform 220ms linear;
  will-change: transform;
}

.progress-bar.dragging .progress-fill {
  transition: none;
}

.progress-thumb {
  position: absolute;
  top: 50%;
  left: 0;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  background: var(--text-primary);
  border-radius: 50%;
  transform: translateX(calc(var(--p, 0) * 100cqw)) scale(0);
  transition: transform var(--dur-fast) var(--ease-spring);
  box-shadow: var(--shadow-md);
  pointer-events: none;
}

.progress-bar:hover .progress-thumb,
.progress-bar.dragging .progress-thumb {
  transform: translateX(calc(var(--p, 0) * 100cqw)) scale(1);
}

.hover-time {
  position: absolute;
  bottom: 110%;
  background: var(--surface-3);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 0.7rem;
  padding: 2px 5px;
  border-radius: 4px;
  transform: translateX(-50%);
  pointer-events: none;
  white-space: nowrap;
  z-index: 10001;
}

/* Player bar layout: floating glass pill */
.player-bar {
  height: 80px;
  display: grid;
  grid-template-columns: 1fr auto 1fr; /* Left | Center | Right */
  align-items: center;
  gap: 1rem;
  padding: 0 1.25rem;
  border-radius: var(--radius-xl);
  background-image: radial-gradient(
    120% 180% at 15% 50%,
    rgba(var(--cover-tint), var(--cover-tint-opacity, 0)),
    transparent 70%
  );
  background-color: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-float);
  color: var(--text-primary);
  overflow: hidden;
}

/* Left section: song info */
.song-info {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  min-width: 0;
  max-width: 320px;
  overflow: hidden;
  padding-right: 1rem;
  border-right: 1px solid var(--border-subtle);
}

/* Signal and engine chips one above the other, so they don't squeeze the title. */
.chip-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  flex-shrink: 0;
}

.song-cover {
  flex-shrink: 0;
  box-shadow: var(--elev-2);
}

.song-details {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}

.song-details p {
  margin: 0;
  font-weight: 600;
  font-size: 0.95rem;
  letter-spacing: -0.005em;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: all 0.3s ease;
  cursor: default;
}

/* Scrolling song title on hover */
.song-details p:hover {
  animation: scrollText 6s linear infinite;
}

@keyframes scrollText {
  0%,
  10% {
    transform: translateX(0);
  }
  90%,
  100% {
    transform: translateX(-60%);
  }
}

.song-details small {
  color: var(--text-secondary);
  font-size: 0.8rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Center section: playback controls */
.controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.play-btn {
  width: 44px;
  height: 44px;
  padding: 0;
  border-radius: 50%;
  background: var(--text-primary);
  color: var(--surface-0);
  opacity: 1;
  transition: transform var(--dur-fast) var(--ease-spring),
    background-color var(--dur-fast) var(--ease-out);
}

.play-btn:hover {
  background: var(--text-primary);
  transform: scale(1.08);
  opacity: 1;
}

.play-btn:active {
  transform: scale(0.95);
}

/* Right section: utilities and volume */
.right-section {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 16px;
}

.track-utils {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 1rem;
  border-right: 1px solid var(--border-subtle);
}

.volume {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Icon buttons */
.icon-btn {
  background: transparent;
  border: none;
  border-radius: var(--radius-full);
  padding: 8px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  transition: background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring),
    color var(--dur-fast) var(--ease-out);
}

.icon-btn:hover {
  background-color: var(--accent-soft);
  color: var(--text-primary);
  transform: scale(1.06);
}

.icon-btn:active {
  transform: scale(0.92);
}

.icon-btn.disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

/* Active states — shuffle/repeat/like all recolor to the accent */
.toggle-shuffle.active,
.icon-btn.all,
.icon-btn.one,
.icon-btn.active,
.like-btn.is-liked {
  color: var(--accent);
  opacity: 1;
}

/* Volume slider */
.volume-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 110px;
  height: 4px;
  border-radius: var(--radius-full);
  background: linear-gradient(
    to right,
    var(--accent) 0%,
    var(--accent) var(--range-progress, 50%),
    var(--border-strong) var(--range-progress, 50%),
    var(--border-strong) 100%
  );
  outline: none;
  cursor: pointer;
}

.volume-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  background: var(--text-primary);
  border-radius: 50%;
  cursor: pointer;
}

.artist-name {
  cursor: pointer;
  text-decoration: underline;
}

.artist-name:hover {
  opacity: 0.7;
}
</style>
