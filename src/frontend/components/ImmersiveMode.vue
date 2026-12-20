<template>
  <div class="immersive-background">
    <img
      v-if="player.currentTrack?.coverDataUrl"
      :src="player.currentTrack.coverDataUrl"
      alt=""
      class="background-blur-img"
    />
    <div class="background-overlay"></div>
    <ShaderBackground
      class="immersive-shader"
      variant="aurora"
      color-var="--album-accent"
      :intensity="0.42"
      :fade="false"
    />
  </div>

  <div class="top-left-cluster">
    <button class="icon-btn corner-btn" :title="t('miniPlayer.close')" @click="closeImmersiveMode">
      <ChevronDown :size="20" />
    </button>
  </div>

  <div class="top-right-cluster">
    <button class="icon-btn corner-btn" title="Equalizer" @click="openEqualizer">
      <SlidersHorizontal :size="18" />
    </button>
  </div>

  <div class="immersive-content">
    <div class="artwork-column">
      <div class="artwork-wrapper">
        <img
          v-if="player.currentTrack?.coverDataUrl"
          :src="player.currentTrack.coverDataUrl"
          alt="Album Art"
          class="artwork-img"
        />
        <img v-else src="../assets/images/default-cover.svg" alt="Album Art" class="artwork-img" />
      </div>

      <div class="meta">
        <div class="meta-text">
          <h1 class="track-title">
            {{ player.currentTrack?.title || t("labels.unknownTrack") }}
          </h1>
          <h2 class="track-artist">
            {{ player.currentTrack?.artist || t("labels.unknownArtist") }}
          </h2>
        </div>
        <button
          class="icon-btn like-btn"
          :class="{ liked: player.currentTrack?.isLiked }"
          :title="player.currentTrack?.isLiked ? t('miniPlayer.unlike') : t('miniPlayer.like')"
          @click="toggleLikedSong()"
        >
          <Heart :size="22" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" />
        </button>
      </div>

      <div class="signal-row">
        <FormatBadge :track="player.currentTrack" />
        <SignalChip />
      </div>
    </div>

    <div class="lyrics-column">
      <div v-if="hasLyrics" class="lyrics-scroll-area">
        <template v-if="player.lyrics.synchronized && player.lyrics.timestamps?.length">
          <div
            v-for="slot in visibleWindow"
            :key="slot.key"
            class="lyric-line"
            :class="`dist-${slot.distance}`"
            v-memo="[slot.line?.text, slot.distance]"
          >
            {{ slot.line?.text }}
          </div>
        </template>
        <template v-else>
          <div v-for="(line, idx) in plainLyricLines" :key="idx" class="lyric-line plain">
            {{ line }}
          </div>
        </template>
      </div>
      <div v-else class="no-lyrics">{{ t("labels.noLyricsFound") }}</div>
    </div>
  </div>

  <div class="immersive-playerbar">
    <div class="immersive-progress-container">
      <div
        class="progress-bar immersive-mode-progress"
        :style="{ '--p': safeProgress }"
        @click="seek($event)"
        @mousemove="showHoverTime($event)"
        @mouseleave="hideHoverTime"
      >
        <div class="progress-fill"></div>
        <div v-if="hoverTimeVisible" class="progress-cursor-dot" :style="{ left: hoverX + 'px' }"></div>
        <div v-if="hoverTimeVisible" class="hover-time" :style="{ left: hoverX + 'px' }">
          {{ formatTime(hoverTime) }}
        </div>
      </div>
      <div class="time-labels t-mono">
        <span class="current-time">{{ formatTime(player.currentTime) }}</span>
        <span class="duration">{{ formatTime(player.duration) }}</span>
      </div>
    </div>

    <footer class="player-bar immersive-controls-bar">
      <div class="track-utils">
        <button class="icon-btn" title="Queue" @click="emit('toggle-queue')">
          <ListMusic :size="18" />
        </button>
        <div class="more-wrap">
          <button class="icon-btn" :class="{ active: showMoreMenu }" title="More" @click="showMoreMenu = !showMoreMenu">
            <Ellipsis :size="18" />
          </button>
          <div v-if="showMoreMenu" class="more-menu-backdrop" @click="showMoreMenu = false"></div>
          <div v-if="showMoreMenu" class="more-menu anim-rise">
            <button class="more-menu-item" @click="onLikeFromMenu">
              <Heart :size="16" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" />
              <span>{{ player.currentTrack?.isLiked ? t("miniPlayer.unlike") : t("miniPlayer.like") }}</span>
            </button>
            <button class="more-menu-item" @click="closeImmersiveMode">
              <Minimize2 :size="16" />
              <span>{{ t("miniPlayer.close") }}</span>
            </button>
          </div>
        </div>
      </div>

      <div class="controls">
        <button
          class="icon-btn toggle-shuffle"
          :class="{ active: player.shuffleEnabled }"
          :title="player.shuffleEnabled ? 'Shuffle: On' : 'Shuffle: Off'"
          @click="player.toggleShuffle"
        >
          <Shuffle :size="18" />
        </button>
        <button
          class="icon-btn prev-next-btn"
          :disabled="!player.hasPrevious"
          :class="{ disabled: !player.hasPrevious }"
          @click="playPreviousTrack"
        >
          <SkipBack :size="20" fill="currentColor" />
        </button>
        <button class="icon-btn play-btn" :title="isPlaying ? 'Pause' : 'Play'" @click="togglePlay">
          <component :is="isPlaying ? Pause : Play" :size="24" fill="currentColor" class="play-icon" />
        </button>
        <button
          class="icon-btn prev-next-btn"
          :disabled="!player.hasNext"
          :class="{ disabled: !player.hasNext }"
          @click="playNextTrack"
        >
          <SkipForward :size="20" fill="currentColor" />
        </button>
        <button
          class="icon-btn"
          :class="{ active: player.repeatMode !== 'off' }"
          :title="`Repeat: ${player.repeatMode}`"
          @click="player.toggleRepeat"
        >
          <component :is="player.repeatMode === 'one' ? Repeat1 : Repeat" :size="18" />
        </button>
      </div>

      <div class="right-section">
        <div class="volume">
          <button class="icon-btn" :title="`Volume: ${volume}%`" @click="toggleMute">
            <component :is="currentVolumeIcon" :size="18" />
          </button>
          <input
            type="range"
            min="0"
            max="100"
            v-model="volume"
            class="volume-slider"
            :style="{ '--range-progress': volume + '%' }"
            :title="`Volume: ${volume}%`"
            @input="onVolumeChange"
          />
        </div>
      </div>
    </footer>
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { computed, ref, onMounted, onUnmounted } from "vue"
import { usePlayerStore } from "../store/player.js"
import {
  ChevronDown,
  SlidersHorizontal,
  ListMusic,
  Ellipsis,
  Heart,
  Shuffle,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Minimize2,
} from "@lucide/vue"
import FormatBadge from "./ui/FormatBadge.vue"
import SignalChip from "./ui/SignalChip.vue"
import {
  formatTime,
  useVolumeControl,
  useProgressBar,
  usePlaybackControls,
  useTrackLike,
  useLyricsSync,
  getVolumeIcon,
} from "../utils/playerUtils.js"
import { useI18n } from "vue-i18n"

const { t } = useI18n()
const emit = defineEmits(["toggle-queue", "close-immersive-mode", "open-equalizer"])
defineProps({
  isInImmersiveMode: {
    type: Boolean,
    default: false,
  },
})

const player = usePlayerStore()
const isPlaying = computed(() => player.isPlaying)

const { hasLyrics, plainLyricLines, visibleWindow } = useLyricsSync(player)

const { volume, onVolumeChange, toggleMute } = useVolumeControl(player)
const {
  hoverTimeVisible,
  hoverTime,
  hoverX,
  showHoverTime,
  hideHoverTime,
  seek,
} = useProgressBar(player)
const { togglePlay, playPreviousTrack, playNextTrack } =
  usePlaybackControls(player)
const { toggleLikedSong } = useTrackLike(player, t)

const currentVolumeIcon = computed(() =>
  getVolumeIcon(volume.value, { Volume: Volume2, VolumeMute: VolumeX })
)

const safeProgress = computed(() => {
  const p = player.progress
  return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0
})

const closeImmersiveMode = () => emit("close-immersive-mode")
const openEqualizer = () => emit("open-equalizer")

const handleKeydown = (e) => {
  if (e.key === "Escape") closeImmersiveMode()
}
onMounted(() => window.addEventListener("keydown", handleKeydown))
onUnmounted(() => window.removeEventListener("keydown", handleKeydown))

const showMoreMenu = ref(false)
const onLikeFromMenu = () => {
  toggleLikedSong()
  showMoreMenu.value = false
}
</script>

<style scoped>
/* Immersive mode: a full-window cinematic view. It always sits on a dark
   scrim, so text colours here are fixed light values rather than theme tokens. */

.immersive-background {
  position: fixed;
  inset: 0;
  z-index: 0;
  background: #000;
  overflow: hidden;
}

.background-blur-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(60px) saturate(1.4) brightness(0.55);
  transform: scale(1.35);
}

.immersive-shader {
  z-index: 1;
  mix-blend-mode: screen;
}

.background-overlay {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(120% 90% at 30% 40%, transparent 0%, rgba(0, 0, 0, 0.55) 100%),
    linear-gradient(180deg, rgba(0, 0, 0, 0.25) 0%, rgba(0, 0, 0, 0.7) 100%);
}

.top-left-cluster,
.top-right-cluster {
  position: fixed;
  top: 28px;
  z-index: 30;
  display: flex;
  gap: 12px;
  -webkit-app-region: no-drag;
}

.top-left-cluster {
  left: 28px;
}

.top-right-cluster {
  right: 28px;
}

.icon-btn {
  display: grid;
  place-items: center;
  padding: 8px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: rgba(255, 255, 255, 0.72);
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.icon-btn:hover:not(:disabled) {
  color: #fff;
  background: rgba(255, 255, 255, 0.1);
}

.icon-btn:active:not(:disabled) {
  transform: scale(0.94);
}

.icon-btn.active {
  color: var(--accent);
}

.icon-btn.disabled,
.icon-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.corner-btn {
  width: 42px;
  height: 42px;
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(255, 255, 255, 0.12);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
}

/* Two columns: artwork + meta, then lyrics */
.immersive-content {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: grid;
  grid-template-columns: minmax(300px, 42%) minmax(0, 1fr);
  align-items: center;
  gap: clamp(32px, 6vw, 96px);
  padding: 84px clamp(32px, 6vw, 96px) 200px;
}

.artwork-column {
  justify-self: end;
  width: min(100%, 520px);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.artwork-wrapper {
  width: 100%;
  max-width: min(520px, 46vh);
  aspect-ratio: 1;
  align-self: center;
  border-radius: var(--radius-xl);
  overflow: hidden;
  box-shadow:
    0 40px 90px rgba(0, 0, 0, 0.65),
    0 0 0 1px rgba(255, 255, 255, 0.06);
}

.artwork-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.meta {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  max-width: min(520px, 46vh);
  width: 100%;
  align-self: center;
}

.meta-text {
  min-width: 0;
}

.track-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2rem, 3.4vw, 3rem);
  line-height: 1.05;
  letter-spacing: -0.01em;
  color: #fff;
  overflow-wrap: anywhere;
}

.track-artist {
  margin: 6px 0 0;
  font-size: clamp(1rem, 1.3vw, 1.2rem);
  font-weight: 500;
  color: rgba(255, 255, 255, 0.62);
}

.like-btn {
  flex: none;
  margin-top: 4px;
  color: rgba(255, 255, 255, 0.8);
}

.like-btn.liked {
  color: var(--accent);
}

.signal-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  max-width: min(520px, 46vh);
  width: 100%;
  align-self: center;
}

/* Lyrics */
.lyrics-column {
  min-width: 0;
  height: 100%;
  max-height: 100%;
  display: flex;
  align-items: center;
}

.lyrics-scroll-area {
  width: 100%;
  max-height: 100%;
  padding-left: 28px;
  overflow-y: auto;
  scrollbar-width: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 20px;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent);
  mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent);
}

.lyrics-scroll-area::-webkit-scrollbar {
  display: none;
}

.lyric-line {
  font-family: var(--font-display);
  font-size: clamp(1.7rem, 2.6vw, 2.6rem);
  line-height: 1.15;
  color: #fff;
  transform-origin: left center;
  transition:
    transform var(--dur-slow) var(--ease-out),
    opacity var(--dur-slow) var(--ease-out);
  will-change: transform, opacity;
}

/* Emphasis by scale + opacity only, so lines never reflow as the song plays */
.lyric-line.dist-3,
.lyric-line.dist-2 {
  opacity: 0.22;
  transform: scale(0.62);
}

.lyric-line.dist-1 {
  opacity: 0.45;
  transform: scale(0.78);
}

.lyric-line.dist-0 {
  position: relative;
  opacity: 1;
  transform: scale(1.12);
}

.lyric-line.dist-0::before {
  content: "";
  position: absolute;
  left: -20px;
  top: 10%;
  bottom: 10%;
  width: 3px;
  border-radius: 2px;
  background: var(--accent);
}

.lyric-line.plain {
  font-family: var(--font-ui);
  font-size: clamp(1.1rem, 1.6vw, 1.5rem);
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.82);
  transform: none;
}

.no-lyrics {
  padding-left: 28px;
  font-family: var(--font-display);
  font-size: 1.6rem;
  color: rgba(255, 255, 255, 0.3);
}

/* Floating glass controls */
.immersive-playerbar {
  position: fixed;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: min(920px, 94%);
  z-index: 20;
  padding: 0 0 28px;
  -webkit-app-region: no-drag;
}

.immersive-progress-container {
  padding: 0 var(--space-4);
}

.progress-bar {
  position: relative;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  cursor: pointer;
  transition: height var(--dur-fast) var(--ease-out);
}

.progress-bar:hover {
  height: 6px;
}

.progress-fill {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: #fff;
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
}

.progress-cursor-dot {
  position: absolute;
  top: 50%;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  transform: translate(-50%, -50%);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
  pointer-events: none;
  z-index: 2;
}

.hover-time {
  position: absolute;
  bottom: 140%;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.8);
  color: #fff;
  font-size: 0.7rem;
  transform: translateX(-50%);
  pointer-events: none;
  white-space: nowrap;
}

.time-labels {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 0.72rem;
  color: rgba(255, 255, 255, 0.55);
}

.player-bar.immersive-controls-bar {
  height: 76px;
  margin-top: 12px;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 1rem;
  padding: 0 28px;
  border-radius: 999px;
  background: rgba(10, 10, 10, 0.5);
  border: 1px solid rgba(255, 255, 255, 0.1);
  -webkit-backdrop-filter: blur(24px) saturate(1.4);
  backdrop-filter: blur(24px) saturate(1.4);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
  color: #fff;
}

.controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
}

.play-btn {
  width: 52px;
  height: 52px;
  background: #fff;
  color: #000;
}

.play-btn:hover:not(:disabled) {
  background: #fff;
  color: #000;
  transform: scale(1.06);
}

.play-icon {
  margin-left: 1px;
}

.track-utils,
.right-section {
  display: flex;
  align-items: center;
  gap: 8px;
}

.right-section {
  justify-content: flex-end;
}

.volume {
  display: flex;
  align-items: center;
  gap: 8px;
}

.volume-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 110px;
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    #fff 0%,
    #fff var(--range-progress, 50%),
    rgba(255, 255, 255, 0.2) var(--range-progress, 50%),
    rgba(255, 255, 255, 0.2) 100%
  );
  outline: none;
  cursor: pointer;
}

.volume-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
}

/* More menu */
.more-wrap {
  position: relative;
}

.more-menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 999;
}

.more-menu {
  position: absolute;
  bottom: 100%;
  left: 0;
  z-index: 1000;
  margin-bottom: 10px;
  min-width: 170px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-radius: var(--radius-lg);
  background: rgba(20, 20, 20, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.1);
  -webkit-backdrop-filter: blur(18px);
  backdrop-filter: blur(18px);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
}

.more-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: rgba(255, 255, 255, 0.9);
  font: inherit;
  font-size: 0.85rem;
  white-space: nowrap;
  cursor: pointer;
}

.more-menu-item:hover {
  background: rgba(255, 255, 255, 0.1);
}

/* Tablet: smaller artwork, still two columns */
@media (max-width: 1024px) {
  .immersive-content {
    grid-template-columns: minmax(240px, 40%) minmax(0, 1fr);
    gap: 32px;
    padding: 80px 40px 200px;
  }
}

/* Narrow: stack artwork above lyrics */
@media (max-width: 700px) {
  .immersive-content {
    grid-template-columns: 1fr;
    align-content: start;
    justify-items: center;
    padding: 76px 24px 220px;
    overflow-y: auto;
    gap: 24px;
  }

  .artwork-column {
    justify-self: center;
  }

  .artwork-wrapper {
    max-width: min(60vw, 280px);
  }

  .lyrics-scroll-area,
  .no-lyrics {
    padding-left: 0;
    text-align: center;
  }

  .lyric-line {
    transform-origin: center;
  }

  .lyric-line.dist-0::before {
    display: none;
  }

  .player-bar.immersive-controls-bar {
    padding: 0 12px;
  }

  .volume-slider {
    width: 70px;
  }
}
</style>
