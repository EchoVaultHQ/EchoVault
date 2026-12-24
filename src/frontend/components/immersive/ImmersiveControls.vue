<template>
  <div class="immersive-controls" :class="{ compact }">
    <div class="timeline">
      <span class="time t-mono" aria-hidden="true">{{ formatTime(player.currentTime) }}</span>
      <div
        class="progress immersive-mode-progress"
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
        @mouseleave="hideHoverTime"
        @keydown="onSeekKey"
      >
        <div class="track"><div class="fill"></div></div>
        <div v-if="hoverTimeVisible" class="hover-time t-mono" :style="{ left: hoverX + 'px' }" aria-hidden="true">
          {{ formatTime(hoverTime) }}
        </div>
      </div>
      <span class="time t-mono" aria-hidden="true">{{ formatTime(player.duration) }}</span>
    </div>

    <div class="row">
      <div v-if="compact" class="lead"><slot /></div>
      <div class="transport">
        <button
          v-if="!compact"
          type="button"
          class="btn"
          data-action="shuffle"
          :class="{ on: player.shuffleEnabled }"
          :aria-pressed="player.shuffleEnabled ? 'true' : 'false'"
          :aria-label="t('playerBar.shuffle')"
          :title="t('playerBar.shuffle')"
          @click="player.toggleShuffle()"
        >
          <Shuffle :size="20" />
        </button>
        <button
          type="button"
          class="btn"
          data-action="previous"
          :disabled="!player.hasPrevious"
          :aria-label="t('playerBar.previous')"
          :title="t('playerBar.previous')"
          @click="playPreviousTrack"
        >
          <SkipBack :size="26" fill="currentColor" />
        </button>
        <button
          type="button"
          class="btn play"
          data-action="play"
          :aria-label="player.isPlaying ? t('playerBar.pause') : t('playerBar.play')"
          :title="player.isPlaying ? t('playerBar.pause') : t('playerBar.play')"
          @click="togglePlay"
        >
          <component :is="player.isPlaying ? Pause : Play" :size="30" fill="currentColor" />
        </button>
        <button
          type="button"
          class="btn"
          data-action="next"
          :disabled="!player.hasNext"
          :aria-label="t('playerBar.next')"
          :title="t('playerBar.next')"
          @click="playNextTrack"
        >
          <SkipForward :size="26" fill="currentColor" />
        </button>
        <button
          v-if="!compact"
          type="button"
          class="btn"
          data-action="repeat"
          :class="{ on: player.repeatMode !== 'off' }"
          :aria-label="t(`playerBar.repeat.${player.repeatMode}`)"
          :title="t(`playerBar.repeat.${player.repeatMode}`)"
          @click="player.toggleRepeat()"
        >
          <component :is="player.repeatMode === 'one' ? Repeat1 : Repeat" :size="20" />
        </button>
      </div>

      <div class="extras">
        <button
          type="button"
          class="btn"
          data-action="queue"
          :class="{ on: queueOpen }"
          :aria-pressed="queueOpen ? 'true' : 'false'"
          :aria-label="t('playerBar.queue')"
          :title="t('playerBar.queue')"
          @click="emit('toggle-queue')"
        >
          <ListMusic :size="20" />
        </button>
        <button
          v-if="!compact"
          type="button"
          class="btn"
          data-action="mute"
          :aria-label="volume > 0 ? t('playerBar.mute') : t('playerBar.unmute')"
          :title="volume > 0 ? t('playerBar.mute') : t('playerBar.unmute')"
          @click="toggleMute"
        >
          <component :is="getVolumeIcon(Number(volume), { Volume: Volume2, VolumeMute: VolumeX })" :size="20" />
        </button>
        <input
          v-if="!compact"
          v-model="volume"
          type="range"
          min="0"
          max="100"
          class="volume"
          :style="{ '--v': volume + '%' }"
          :aria-label="t('playerBar.volume')"
          @input="onVolumeChange"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from "vue"
import { useI18n } from "vue-i18n"
import { ListMusic, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from "@lucide/vue"
import { usePlayerStore } from "../../store/player.js"
import {
  formatTime,
  getVolumeIcon,
  usePlaybackControls,
  useProgressBar,
  useVolumeControl,
} from "../../utils/playerUtils.js"

// compact (mini player): transport and queue only, the slot takes the left cell.
defineProps({ queueOpen: { type: Boolean, default: false }, compact: { type: Boolean, default: false } })
const emit = defineEmits(["toggle-queue"])

const { t } = useI18n()
const player = usePlayerStore()
const { togglePlay, playPreviousTrack, playNextTrack } = usePlaybackControls(player)
const { volume, onVolumeChange, toggleMute } = useVolumeControl(player)
const {
  hoverTimeVisible,
  hoverTime,
  hoverX,
  isDragging,
  dragRatio,
  showHoverTime,
  hideHoverTime,
  startDrag,
  onDragMove,
  onDragEnd,
  onDragCancel,
  onSeekKey,
} = useProgressBar(player)

const progress = computed(() => {
  const p = isDragging.value ? dragRatio.value : player.progress
  return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0
})
const onPointerMove = (event) => (isDragging.value ? onDragMove(event) : showHoverTime(event))
</script>

<style scoped>
/* No pill, card or glass: type and controls sit straight on the stage scrim. */
.immersive-controls {
  color: #fff;
}

.timeline {
  display: flex;
  align-items: center;
  gap: var(--space-4);
}

.time {
  min-width: 5ch;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.7);
}

.time:last-child {
  text-align: right;
}

/* A 20px hit area around a 4px line */
.progress {
  position: relative;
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
  background: rgba(255, 255, 255, 0.24);
  transition: transform var(--dur-fast) var(--ease-out);
}

.progress:hover .track,
.progress.dragging .track {
  transform: scaleY(1.75);
}

.fill {
  width: 100%;
  height: 100%;
  background: var(--album-accent, #fff);
  transform-origin: left center;
  transform: scaleX(var(--p, 0));
}

.hover-time {
  position: absolute;
  bottom: 100%;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  background: #000;
  font-size: 0.7rem;
  white-space: nowrap;
  transform: translateX(-50%);
  pointer-events: none;
}

.row {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--space-4);
  margin-top: var(--space-2);
}

.transport {
  grid-column: 2;
  display: flex;
  align-items: center;
  gap: var(--space-4);
}

.extras {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2);
}

.btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: rgba(255, 255, 255, 0.78);
  cursor: pointer;
  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.btn:hover:not(:disabled) {
  color: #fff;
  background: rgba(255, 255, 255, 0.12);
}

.btn:active:not(:disabled) {
  transform: scale(0.92);
}

.btn:focus-visible,
.progress:focus-visible,
.volume:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}

.btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.btn.on {
  color: var(--album-accent, #fff);
}

.btn.play,
.btn.play:hover:not(:disabled) {
  width: 60px;
  height: 60px;
  background: #fff;
  color: #000;
}

.volume {
  appearance: none;
  width: 110px;
  height: 4px;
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

@media (max-width: 700px) {
  .volume {
    display: none;
  }

  .row {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
  }

  .transport {
    gap: var(--space-1);
  }
}

/* One line at 350px, over the narrow-window wrap above. */
.compact .row {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: var(--space-2);
}

.compact .transport {
  gap: var(--space-2);
}
</style>
