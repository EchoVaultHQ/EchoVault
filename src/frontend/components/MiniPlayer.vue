<template>
  <transition name="fade-slide">
    <div v-if="isMiniPlayerActive" class="mini-player-overlay">
      <div class="mini-top">
        <div class="top-hover-bar">
          <div class="window-controls">
            <button class="win-btn" :title="t('miniPlayer.minimize')" @click="winMinimize">
              <Minus :size="16" />
            </button>
            <button class="win-btn" :title="t('miniPlayer.closeWindow')" @click="winClose">
              <X :size="16" />
            </button>
          </div>
        </div>

        <img
          v-if="activeView === 'art'"
          class="mini-art"
          :src="player.currentTrack?.coverDataUrl || defaultCover"
          alt="Album Art"
        />

        <div v-else-if="activeView === 'queue'" class="queue-view">
          <div class="queue-view-header">
            <h3>{{ t("miniPlayer.upNext") }}</h3>
            <button class="text-btn" @click="player.clearQueue">
              {{ t("miniPlayer.clear") }}
            </button>
          </div>
          <div class="queue-view-list">
            <div
              v-for="(track, index) in displayedQueue"
              :key="track.id || index"
              class="queue-view-item"
              :class="{ playing: player.currentTrack?.file_path === track.file_path }"
              @click="playSongFromQueue(track, index)"
            >
              <img :src="track.coverDataUrl || defaultCover" class="queue-thumb" alt="" />
              <div class="queue-meta">
                <div class="queue-title">{{ track.title }}</div>
                <div class="queue-sub">
                  {{ track.artist }}<span v-if="track.album"> — {{ track.album }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-else-if="activeView === 'lyrics'" class="lyrics-view">
          <div v-if="hasLyrics" class="lyrics-scroll-area">
            <TransitionGroup
              v-if="player.lyrics.synchronized && player.lyrics.timestamps?.length"
              name="lyric"
              tag="div"
              class="lyrics-inner"
            >
              <div
                v-for="slot in visibleWindow"
                :key="slot.key"
                class="lyric-line"
                :class="`dist-${slot.distance}`"
              >
                <span class="lyric-text">{{ slot.line?.text }}</span>
              </div>
            </TransitionGroup>
            <div v-else class="lyrics-inner">
              <div v-for="(line, idx) in plainLyricLines" :key="idx" class="lyric-line plain">
                {{ line }}
              </div>
            </div>
          </div>
          <div v-else class="no-lyrics">{{ t("labels.noLyricsFound") }}</div>
        </div>
      </div>

      <div class="glass-card">
        <div class="card-top">
          <div class="track-info">
            <h2 class="track-title">
              {{ player.currentTrack?.title || t("labels.noTrackSelected") }}
            </h2>
            <p class="track-subtitle">
              {{ player.currentTrack?.artist || t("labels.unknownArtist") }}
              <span v-if="player.currentTrack?.album"> — {{ player.currentTrack.album }}</span>
            </p>
          </div>
          <FormatBadge class="mini-badge" :track="player.currentTrack" />
          <button
            class="icon-btn like-btn"
            :class="{ liked: player.currentTrack?.isLiked }"
            :title="player.currentTrack?.isLiked ? t('miniPlayer.unlike') : t('miniPlayer.like')"
            :aria-label="player.currentTrack?.isLiked ? t('miniPlayer.unlike') : t('miniPlayer.like')"
            @click="toggleLikedSong()"
          >
            <Heart :size="16" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" />
          </button>
          <button
            class="icon-btn expand-btn"
            :title="t('miniPlayer.close')"
            :aria-label="t('miniPlayer.close')"
            @click="exitMiniPlayer"
          >
            <Maximize2 :size="16" />
          </button>
        </div>

        <div class="progress-section">
          <span class="time-elapsed t-mono">{{ formatTime(player.currentTime) }}</span>
          <div
            class="progress-bar"
            :style="{ '--p': safeProgress }"
            @click="seek"
            @mousemove="showHoverTime"
            @mouseleave="hideHoverTime"
          >
            <div class="progress-fill"></div>
            <div v-if="hoverTimeVisible" class="hover-time" :style="{ left: hoverX + 'px' }">
              {{ formatTime(hoverTime) }}
            </div>
          </div>
          <span class="time-remaining t-mono">-{{ formatTime(player.duration - player.currentTime) }}</span>
        </div>

        <!-- Slim controls: lyrics | prev play next | queue -->
        <div class="bottom-controls">
          <button
            class="control-btn view-lyrics"
            :class="{ 'view-active': activeView === 'lyrics' }"
            :title="t('miniPlayer.lyrics')"
            @click="toggleLyricsView"
          >
            <Mic2 :size="18" />
          </button>

          <div class="transport">
            <button
              class="control-btn"
              :disabled="!player.hasPrevious"
              :title="t('miniPlayer.previous')"
              @click="playPreviousTrack"
            >
              <SkipBack :size="20" fill="currentColor" />
            </button>

            <button class="control-btn play-btn" :title="t('miniPlayer.playPause')" @click="togglePlay">
              <component :is="player.isPlaying ? Pause : Play" :size="22" fill="currentColor" />
            </button>

            <button
              class="control-btn"
              :disabled="!player.hasNext"
              :title="t('miniPlayer.next')"
              @click="playNextTrack"
            >
              <SkipForward :size="20" fill="currentColor" />
            </button>
          </div>

          <button
            class="control-btn view-queue"
            :class="{ 'view-active': activeView === 'queue' }"
            :title="t('miniPlayer.queue')"
            @click="toggleQueueView"
          >
            <ListMusic :size="18" />
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script setup>
import { computed, ref, onMounted, onUnmounted, watch } from "vue"
import { useI18n } from "vue-i18n"
import { usePlayerStore } from "../store/player.js"
import {
  SkipBack,
  SkipForward,
  Play,
  Pause,
  Heart,
  ListMusic,
  Mic2,
  Maximize2,
  Minus,
  X,
} from "@lucide/vue"
import FormatBadge from "./ui/FormatBadge.vue"
import {
  formatTime,
  useProgressBar,
  usePlaybackControls,
  useQueueManagement,
  useTrackLike,
} from "../utils/playerUtils.js"
import {
  isMiniPlayerActive,
  enterMiniPlayer,
  exitMiniPlayer,
} from "../utils/miniPlayerState.js"
import defaultCover from "../assets/images/default-cover.svg"

const { t } = useI18n()
const player = usePlayerStore()

const winMinimize = () => window.api.minimize()
const winClose = () => window.api.close()

// Which panel fills the top region: album art, the up-next queue, or lyrics.
const activeView = ref("art")
function toggleQueueView() {
  activeView.value = activeView.value === "queue" ? "art" : "queue"
}
function toggleLyricsView() {
  activeView.value = activeView.value === "lyrics" ? "art" : "lyrics"
}

const { toggleLikedSong } = useTrackLike(player)

const { displayedQueue, playSongFromQueue } = useQueueManagement(player)

// Lyrics sync (mirrors ImmersiveMode.vue's approach): driven by the playback
// clock via requestAnimationFrame, only does real work while the lyrics view
// is actually visible.
const hasLyrics = computed(() => !!player.lyrics?.text)
const plainLyricLines = computed(() =>
  (player.lyrics?.text || "").split("\n").filter((line) => line.trim())
)
const activeIndex = ref(-1)
let rafHandle = null

function tickLyricSync() {
  if (isMiniPlayerActive.value && activeView.value === "lyrics") {
    const timestamps = player.lyrics?.timestamps
    if (timestamps?.length) {
      const time = player.getLiveTime()
      const idx = timestamps.findIndex(
        (line) => time >= line.startTime && time < line.endTime
      )
      if (idx !== activeIndex.value) activeIndex.value = idx
    }
  }
  rafHandle = requestAnimationFrame(tickLyricSync)
}

const WINDOW_RADIUS = 4
const visibleWindow = computed(() => {
  const timestamps = player.lyrics?.timestamps
  const active = activeIndex.value
  const slots = []
  for (let offset = -WINDOW_RADIUS; offset <= WINDOW_RADIUS; offset++) {
    const realIdx = active + offset
    const line = timestamps?.[realIdx]
    slots.push({
      key: line ? `line-${realIdx}` : `pad-${offset}`,
      line,
      distance: Math.abs(offset),
    })
  }
  return slots
})

watch(
  () => player.lyrics,
  () => {
    activeIndex.value = -1
  }
)

// Use from utils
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

const safeProgress = computed(() => {
  const p = player.progress
  return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0
})

// Auto-activate mini mode when the window gets small, as a fallback to the
// manual toggle button in PlayerBar.vue. Both paths route through the same
// shared enterMiniPlayer()/exitMiniPlayer() helpers so state never desyncs.
let resizingFromCode = false
let resizeTimeout = null

function checkWindowSize() {
  if (resizingFromCode) return

  if (resizeTimeout) clearTimeout(resizeTimeout)
  resizeTimeout = setTimeout(() => {
    const width = window.innerWidth
    const height = window.innerHeight

    const miniThresholdW = 600
    const miniThresholdH = 700

    const shouldActivateMini = width < miniThresholdW || height < miniThresholdH
    const shouldDeactivateMini =
      width >= miniThresholdW && height >= miniThresholdH

    if (!isMiniPlayerActive.value && shouldActivateMini) {
      resizingFromCode = true
      enterMiniPlayer()
      setTimeout(() => (resizingFromCode = false), 600)
    } else if (isMiniPlayerActive.value && shouldDeactivateMini) {
      // Only deactivate if window is significantly larger to prevent bouncing
      const hasSignificantMargin =
        width > miniThresholdW + 50 && height > miniThresholdH + 50

      if (hasSignificantMargin) {
        resizingFromCode = true
        exitMiniPlayer()
        setTimeout(() => (resizingFromCode = false), 600)
      }
    }
  }, 250)
}

onMounted(() => {
  setTimeout(() => {
    checkWindowSize()
  }, 300)
  window.addEventListener("resize", checkWindowSize)
  rafHandle = requestAnimationFrame(tickLyricSync)
})

onUnmounted(() => {
  window.removeEventListener("resize", checkWindowSize)
  if (rafHandle) cancelAnimationFrame(rafHandle)
})
</script>

<style scoped>
.mini-player-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--surface-0);
  color: var(--text-primary);
}

.mini-top {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: var(--surface-0);
}

.mini-art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* The art fades into the control card instead of ending in a hard edge */
.mini-top::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 38%;
  pointer-events: none;
  background: linear-gradient(to bottom, transparent, var(--surface-0));
}

/* Window controls overlaid on the top region */
.top-hover-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 5;
  display: flex;
  justify-content: flex-end;
  padding: var(--space-2);
  opacity: 0;
  transform: translateY(-6px);
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out);
  -webkit-app-region: drag;
}

.mini-top:hover .top-hover-bar {
  opacity: 1;
  transform: none;
}

.window-controls {
  display: flex;
  gap: 6px;
  -webkit-app-region: no-drag;
}

.win-btn {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.45);
  color: #fff;
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}

.win-btn:hover {
  background: rgba(0, 0, 0, 0.7);
}

/* Queue + lyrics panels (replace the art) */
.queue-view,
.lyrics-view {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  padding: var(--space-4);
  background: var(--surface-0);
  overflow: hidden;
}

.queue-view-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: var(--space-3);
}

.queue-view-header h3 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.6rem;
}

.text-btn {
  border: none;
  background: none;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.text-btn:hover {
  color: var(--accent);
}

.queue-view-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.queue-view-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}

.queue-view-item:hover {
  background: var(--surface-2);
}

.queue-view-item.playing {
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}

.queue-thumb {
  width: 38px;
  height: 38px;
  flex: none;
  border-radius: var(--radius-sm);
  object-fit: cover;
}

.queue-meta {
  min-width: 0;
}

.queue-title,
.queue-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-title {
  font-weight: 500;
}

.queue-sub {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.queue-view-item.playing .queue-title {
  color: var(--accent);
}

.lyrics-scroll-area {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 16%, #000 84%, transparent);
  mask-image: linear-gradient(to bottom, transparent, #000 16%, #000 84%, transparent);
}

.lyrics-inner {
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Each line is two layers: the outer .lyric-line only ever translates (Vue's
   FLIP move animation), the inner .lyric-text carries scale/opacity/blur by
   distance from the active line. Nothing here changes layout, so advancing a
   line glides instead of jumping. */
.lyric-line {
  min-height: 1.25em;
  transition: transform calc(var(--dur-slow) * 1.9) var(--ease-out);
  will-change: transform;
}

.lyric-text {
  display: block;
  font-family: var(--font-display);
  font-size: 1.5rem;
  line-height: 1.22;
  letter-spacing: -0.01em;
  color: var(--text-primary);
  transform-origin: left center;
  transition:
    transform calc(var(--dur-slow) * 1.6) var(--ease-out),
    opacity calc(var(--dur-slow) * 1.4) var(--ease-out),
    filter calc(var(--dur-slow) * 1.4) var(--ease-out),
    text-shadow calc(var(--dur-slow) * 1.4) var(--ease-out);
  will-change: transform, opacity, filter;
}

.lyric-line.dist-0 .lyric-text {
  opacity: 1;
  transform: scale(1.06);
  text-shadow: 0 0 32px var(--accent-soft), 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent);
}

.lyric-line.dist-1 .lyric-text {
  opacity: 0.5;
  transform: scale(0.88);
  filter: blur(0.4px);
}

.lyric-line.dist-2 .lyric-text {
  opacity: 0.3;
  transform: scale(0.78);
  filter: blur(1px);
}

.lyric-line.dist-3 .lyric-text,
.lyric-line.dist-4 .lyric-text,
.lyric-line.dist-5 .lyric-text,
.lyric-line.dist-6 .lyric-text,
.lyric-line.dist-7 .lyric-text,
.lyric-line.dist-8 .lyric-text,
.lyric-line.dist-9 .lyric-text {
  opacity: 0.14;
  transform: scale(0.7);
  filter: blur(2px);
}

.lyric-line.plain {
  font-family: var(--font-ui);
  font-size: 1rem;
  line-height: 1.6;
  color: var(--text-primary);
  opacity: 0.85;
  transform: none;
}

/* New lines rise in out of a blur; the departing line is removed from flow at
   once so the rest of the stack glides up into its place. */
.lyric-enter-active {
  transition:
    opacity calc(var(--dur-slow) * 1.6) var(--ease-out),
    transform calc(var(--dur-slow) * 1.9) var(--ease-out),
    filter calc(var(--dur-slow) * 1.6) var(--ease-out);
}

.lyric-enter-from {
  opacity: 0;
  transform: translateY(36px);
  filter: blur(8px);
}

.lyric-leave-active {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  transition: none;
}

.no-lyrics {
  margin: auto;
  font-family: var(--font-display);
  font-size: 1.4rem;
  color: var(--text-tertiary);
}

/* Control card */
.glass-card {
  flex: none;
  padding: var(--space-2) var(--space-4) var(--space-3);
  background: var(--surface-0);
}

.card-top {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.track-info {
  flex: 1;
  min-width: 0;
}

.track-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.55rem;
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.track-subtitle {
  margin: 2px 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-badge {
  flex: none;
}

.icon-btn,
.control-btn {
  display: grid;
  place-items: center;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.icon-btn {
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 50%;
}

.icon-btn:hover,
.control-btn:hover:not(:disabled) {
  color: var(--text-primary);
}

.progress-section {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin: var(--space-2) 0;
  font-size: 0.7rem;
  color: var(--text-tertiary);
}

.progress-bar {
  position: relative;
  flex: 1;
  height: 4px;
  border-radius: 999px;
  background: var(--surface-3);
  cursor: pointer;
}

.progress-bar::before {
  /* generous hit area without making the bar thick */
  content: "";
  position: absolute;
  inset: -8px 0;
}

.progress-fill {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
}

.hover-time {
  position: absolute;
  bottom: 160%;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--surface-3);
  color: var(--text-primary);
  font-size: 0.68rem;
  transform: translateX(-50%);
  pointer-events: none;
  white-space: nowrap;
}

.bottom-controls {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  margin-top: var(--space-1);
}

.bottom-controls > :first-child {
  justify-self: start;
}

.bottom-controls > :last-child {
  justify-self: end;
}

.transport {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.like-btn {
  transition: color var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-spring);
}

.like-btn:hover {
  color: var(--text-primary);
}

.like-btn.liked {
  color: #ff6b8a;
}

.like-btn:active {
  transform: scale(0.85);
}

.control-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
}

.control-btn:active:not(:disabled) {
  transform: scale(0.92);
}

.control-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.control-btn.active,
.control-btn.view-active {
  color: var(--accent);
}

.play-btn {
  width: 46px;
  height: 46px;
  background: var(--text-primary);
  color: var(--surface-0);
}

.play-btn:hover:not(:disabled) {
  background: var(--text-primary);
  color: var(--surface-0);
  transform: scale(1.06);
}

/* Mini mode enter/leave */
.fade-slide-enter-active,
.fade-slide-leave-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.fade-slide-enter-from,
.fade-slide-leave-to {
  opacity: 0;
  transform: translateY(10px);
}
</style>
