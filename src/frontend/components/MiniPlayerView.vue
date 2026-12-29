<template>
  <div class="mini-player-overlay">
    <!-- The cover, blurred and darkened, is the background: no palette step, so
         it works for every source of artwork -->
    <img :key="cover" :src="cover" alt="" class="mini-backdrop anim-fade" aria-hidden="true" />

    <div class="card">
      <header class="head">
        <div class="window-controls">
          <button type="button" class="btn win" :title="t('miniPlayer.minimize')" :aria-label="t('miniPlayer.minimize')" @click="winMinimize">
            <Minus :size="15" />
          </button>
          <button type="button" class="btn win expand-btn" :title="t('miniPlayer.close')" :aria-label="t('miniPlayer.close')" @click="exitMiniPlayer">
            <Maximize2 :size="13" />
          </button>
          <button type="button" class="btn win" :title="t('miniPlayer.closeWindow')" :aria-label="t('miniPlayer.closeWindow')" @click="winClose">
            <X :size="15" />
          </button>
        </div>
        <img :src="cover" alt="" class="mini-art" />
        <div class="meta">
          <h2 class="track-title">{{ player.currentTrack?.title || t("labels.noTrackSelected") }}</h2>
          <p class="track-subtitle">{{ subtitle }}</p>
          <div class="badge"><FormatBadge :track="player.currentTrack" /></div>
        </div>
      </header>

      <div class="timeline">
        <span class="time t-mono" aria-hidden="true">{{ formatTime(player.currentTime) }}</span>
        <div
          class="progress"
          :class="{ dragging: isDragging }"
          :style="{ '--p': progress }"
          role="slider"
          :tabindex="player.duration > 0 ? 0 : -1"
          :aria-label="t('playerBar.seek')"
          aria-valuemin="0"
          :aria-valuemax="Math.round(player.duration || 0)"
          :aria-valuenow="Math.round(player.currentTime || 0)"
          :aria-valuetext="t('playerBar.seekValue', { current: formatTime(player.currentTime), total: formatTime(player.duration) })"
          @pointerdown="startDrag"
          @pointermove="onPointerMove"
          @pointerup="onDragEnd"
          @pointercancel="onDragCancel"
          @keydown="onSeekKey"
        >
          <div class="track"><div class="fill"></div></div>
        </div>
        <span class="time time-remaining t-mono" aria-hidden="true">-{{ formatTime(remaining) }}</span>
      </div>

      <div class="controls">
        <button type="button" class="btn" data-action="volume" :class="{ on: tray === 'volume' }" :aria-expanded="tray === 'volume'" :title="t('miniPlayer.volume')" :aria-label="t('miniPlayer.volume')" @click="toggleTray('volume')">
          <component :is="getVolumeIcon(Number(volume), { Volume: Volume2, VolumeMute: VolumeX })" :size="18" />
        </button>
        <button type="button" class="btn" data-action="more" :class="{ on: tray === 'more' }" :aria-expanded="tray === 'more'" :title="t('miniPlayer.more')" :aria-label="t('miniPlayer.more')" @click="toggleTray('more')">
          <Ellipsis :size="18" />
        </button>

        <!-- The two buttons above swap the rest of the row, so nothing pops over a 160px window -->
        <div v-if="tray === 'volume'" class="tray">
          <input v-model="volume" type="range" min="0" max="100" class="volume" :style="{ '--v': volume + '%' }" :aria-label="t('miniPlayer.volume')" @input="onVolumeChange" />
        </div>
        <div v-else-if="tray === 'more'" class="tray">
          <button v-if="player.currentTrack?.source !== 'spotify' && (player.currentTrack?.source !== 'youtube' || youtube.signedIn)" type="button" class="btn" data-action="like" :class="{ on: player.currentTrack?.isLiked }" :aria-pressed="Boolean(player.currentTrack?.isLiked)" :title="likeLabel" :aria-label="likeLabel" @click="toggleLikedSong()">
            <Heart :size="18" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" />
          </button>
          <button type="button" class="btn" data-action="shuffle" :class="{ on: player.shuffleEnabled }" :aria-pressed="player.shuffleEnabled" :title="t('playerBar.shuffle')" :aria-label="t('playerBar.shuffle')" @click="player.toggleShuffle()">
            <Shuffle :size="18" />
          </button>
          <button type="button" class="btn" data-action="repeat" :class="{ on: player.repeatMode !== 'off' }" :title="t(`playerBar.repeat.${player.repeatMode}`)" :aria-label="t(`playerBar.repeat.${player.repeatMode}`)" @click="player.toggleRepeat()">
            <component :is="player.repeatMode === 'one' ? Repeat1 : Repeat" :size="18" />
          </button>
        </div>
        <template v-else>
          <div class="transport">
            <button type="button" class="btn big" data-action="previous" :disabled="!player.hasPrevious" :title="t('miniPlayer.previous')" :aria-label="t('miniPlayer.previous')" @click="playPreviousTrack">
              <Rewind :size="22" fill="currentColor" />
            </button>
            <button type="button" class="btn big" data-action="play" :title="t('miniPlayer.playPause')" :aria-label="t('miniPlayer.playPause')" @click="togglePlay">
              <component :is="player.isPlaying ? Pause : Play" :size="24" fill="currentColor" />
            </button>
            <button type="button" class="btn big" data-action="next" :disabled="!player.hasNext" :title="t('miniPlayer.next')" :aria-label="t('miniPlayer.next')" @click="playNextTrack">
              <FastForward :size="22" fill="currentColor" />
            </button>
          </div>
        </template>

        <button type="button" class="btn end" data-action="lyrics" :class="{ on: panel === 'lyrics' }" :disabled="!hasLyrics" :aria-pressed="panel === 'lyrics'" :title="t('miniPlayer.lyrics')" :aria-label="t('miniPlayer.lyrics')" @click="togglePanel('lyrics')">
          <MessageSquareQuote :size="18" />
        </button>
        <button type="button" class="btn" data-action="queue" :class="{ on: panel === 'queue' }" :aria-pressed="panel === 'queue'" :title="t('miniPlayer.queue')" :aria-label="t('miniPlayer.queue')" @click="togglePanel('queue')">
          <ListMusic :size="18" />
        </button>
      </div>
    </div>

    <section v-if="panel" class="mini-panel">
      <template v-if="panel === 'queue'">
        <button type="button" class="queue-clear" @click="player.clearQueue()">{{ t("miniPlayer.clear") }}</button>
        <QueueSidebar :show-queue="true" embedded />
      </template>
      <div v-else-if="isSynced" class="lyrics synced">
        <p v-for="slot in visibleWindow" :key="slot.key" class="lyric-line" :class="`dist-${slot.distance}`">{{ slot.line?.text }}</p>
      </div>
      <div v-else class="lyrics plain" tabindex="0">
        <p v-for="(line, i) in plainLyricLines" :key="i" class="lyric-line">{{ line }}</p>
      </div>
    </section>
  </div>
</template>

<script setup>
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"
import { computed, onMounted, onUnmounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import {
  Ellipsis, FastForward, Heart, ListMusic, Maximize2, MessageSquareQuote, Minus, Pause, Play,
  Repeat, Repeat1, Rewind, Shuffle, Volume2, VolumeX, X,
} from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import {
  formatTime, getVolumeIcon, useLyricsSync, usePlaybackControls, useProgressBar, useTrackLike, useVolumeControl,
} from "../utils/playerUtils.js"
import { exitMiniPlayer } from "../utils/miniPlayerState.js"
import QueueSidebar from "./QueueSidebar.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import defaultCover from "../assets/images/default-cover.svg"

const { t } = useI18n()
const player = usePlayerStore()

const winMinimize = () => window.api.minimize()
const winClose = () => window.api.close()

const cover = computed(() => player.currentTrack?.coverDataUrl || defaultCover)
const subtitle = computed(() => {
  const { artist, album } = player.currentTrack || {}
  return [artist || t("labels.unknownArtist"), album].filter(Boolean).join(" — ")
})
const likeLabel = computed(() => t(player.currentTrack?.isLiked ? "miniPlayer.unlike" : "miniPlayer.like"))

const { togglePlay, playPreviousTrack, playNextTrack } = usePlaybackControls(player)
const { volume, onVolumeChange } = useVolumeControl(player)
const { toggleLikedSong } = useTrackLike(player, t)
const youtube = useYouTubeLibrary()
const { hasLyrics, plainLyricLines, visibleWindow } = useLyricsSync(player, 3)
const { isDragging, dragRatio, startDrag, onDragMove, onDragEnd, onDragCancel, onSeekKey } = useProgressBar(player)

const progress = computed(() => {
  const p = isDragging.value ? dragRatio.value : player.progress
  return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0
})
const remaining = computed(() => Math.max(0, (player.duration || 0) - (player.currentTime || 0)))
const onPointerMove = (event) => isDragging.value && onDragMove(event)

const isSynced = computed(() => Boolean(player.lyrics?.synchronized && player.lyrics.timestamps?.length))
const tray = ref(null) // "volume" | "more": what the middle of the control row shows
const panel = ref(null) // "lyrics" | "queue": what hangs below the card
const toggleTray = (name) => (tray.value = tray.value === name ? null : name)
const togglePanel = (name) => (panel.value = panel.value === name ? null : name)

watch(panel, (value) => window.api.setMiniExpanded?.(Boolean(value)), { immediate: true })
watch(hasLyrics, (has) => {
  if (!has && panel.value === "lyrics") panel.value = null
})

// Escape closes what is open; it never leaves mini mode.
const onKeydown = (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return
  if (tray.value) tray.value = null
  else panel.value = null
}
onMounted(() => window.addEventListener("keydown", onKeydown))
onUnmounted(() => window.removeEventListener("keydown", onKeydown))
</script>

<style scoped>
/* A small card in the colour of its own artwork. The backdrop is always dark, so
   text uses fixed light values in every theme, and the tokens the badge and
   queue read are remapped to match. */
.mini-player-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #1b1b22;
  color: #fff;
  --text-primary: #fff;
  --text-secondary: rgba(255, 255, 255, 0.78);
  --text-tertiary: rgba(255, 255, 255, 0.62);
  --border-subtle: rgba(255, 255, 255, 0.12);
  --border-strong: rgba(255, 255, 255, 0.28);
  --surface-1: transparent;
  --surface-2: rgba(255, 255, 255, 0.1);
  --surface-3: rgba(255, 255, 255, 0.16);
  --accent: #fff;
}

/* Oversized so the blur has no soft edge; dark enough for a white cover */
.mini-backdrop {
  position: absolute;
  inset: -60px;
  width: calc(100% + 120px);
  height: calc(100% + 120px);
  object-fit: cover;
  filter: blur(48px) saturate(1.7) brightness(0.4);
  pointer-events: none;
}

.card {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  height: 160px;
  padding: 0 var(--space-3) var(--space-1);
}

/* The head moves the window, as in any mini player; buttons opt back out */
.head {
  display: flex;
  align-items: flex-end;
  gap: var(--space-3);
  height: 88px;
  padding-bottom: var(--space-1);
  -webkit-app-region: drag;
}

.window-controls {
  position: absolute;
  top: 4px;
  right: var(--space-2);
  display: flex;
  -webkit-app-region: no-drag;
}

.mini-art {
  width: 64px;
  height: 64px;
  flex: none;
  border-radius: var(--radius-sm);
  object-fit: cover;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14);
}

.meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.track-title,
.track-subtitle {
  width: 100%;
  margin: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  line-height: 1.35;
}

.track-title {
  font-family: var(--font-ui);
  font-size: 0.95rem;
  font-weight: 600;
}

.track-subtitle {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

/* Kept short so a long title starts below the window buttons */
.badge {
  height: 16px;
  line-height: 16px;
}

.badge :deep(.format-badge) {
  vertical-align: top;
  border: none;
  background: none;
  padding: 0;
  color: var(--text-tertiary);
}

.timeline {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  height: 24px;
}

.time {
  min-width: 5ch;
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.time-remaining {
  text-align: right;
}

/* A 20px hit area around a 4px line */
.progress {
  flex: 1;
  display: flex;
  align-items: center;
  height: 20px;
  cursor: pointer;
  touch-action: none;
}

.track {
  width: 100%;
  height: 4px;
  overflow: hidden;
  border-radius: var(--radius-full);
  background: rgba(255, 255, 255, 0.2);
  transition: transform var(--dur-fast) var(--ease-out);
}

.progress:hover .track,
.progress.dragging .track {
  transform: scaleY(1.75);
}

.fill {
  width: 100%;
  height: 100%;
  background: #fff;
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
}

.controls {
  display: flex;
  align-items: center;
  flex: 1;
}

.transport,
.tray {
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
}

.btn {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.btn.big {
  width: 44px;
  color: #fff;
}

.btn.win {
  width: 28px;
  height: 28px;
}

.btn:hover:not(:disabled) {
  color: #fff;
  background: var(--surface-2);
}

.btn:active:not(:disabled) {
  transform: scale(0.92);
}

.btn.on {
  color: #fff;
  background: var(--surface-3);
}

.btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.btn:focus-visible,
.progress:focus-visible,
.volume:focus-visible,
.lyrics:focus-visible,
.queue-clear:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 1px;
}

.volume {
  appearance: none;
  flex: 1;
  height: 4px;
  margin: 0 var(--space-3);
  border-radius: var(--radius-full);
  background: linear-gradient(to right, #fff var(--v, 50%), rgba(255, 255, 255, 0.24) var(--v, 50%));
  cursor: pointer;
}

.volume::-webkit-slider-thumb {
  appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
}

.mini-panel {
  position: relative;
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--border-subtle);
}

/* Sits on the queue's own header row */
.queue-clear {
  position: absolute;
  top: 10px;
  right: var(--space-3);
  z-index: 1;
  padding: var(--space-1) var(--space-3);
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.queue-clear:hover {
  color: #fff;
  background: var(--surface-2);
}

.lyrics {
  height: 100%;
  padding: var(--space-4);
  overflow-y: auto;
  scrollbar-width: none;
}

.lyric-line {
  margin: 0;
  padding: var(--space-1) 0;
  overflow-wrap: anywhere;
}

.synced {
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
  font-size: 1.2rem;
  font-weight: 600;
  line-height: 1.3;
}

.synced .lyric-line {
  min-height: 1.3em;
  opacity: 0.4;
  transition: opacity var(--dur-slow) var(--ease-out);
}

.synced .lyric-line.dist-0 {
  opacity: 1;
}

.plain {
  line-height: 1.6;
}
</style>
