<template>
  <transition name="slide-fade">
    <div
      v-if="showQueue"
      class="queue-panel"
      :class="{ embedded }"
      :style="embedded ? undefined : { width: panelWidth + 'px' }"
    >
      <div v-if="!embedded" class="resize-handle" @mousedown="startResize"></div>
      <div class="queue-header">
        <h3 class="queue-title">
          {{ t('queue.title') }}
          <span class="sep">/</span>
          <span class="count">{{ displayedQueue.length }}</span>
          <small v-if="player.shuffleEnabled" class="shuffled-pill">{{ t('queue.shuffled') }}</small>
        </h3>
        <button v-if="displayedQueue.length > 1" type="button" class="clear-btn" @click="player.clearUpcoming()">
          {{ t('queue.clear') }}
        </button>
        <button v-if="!embedded" class="close-btn icon-btn" @click="closeQueue" title="Close">
          <X :size="18" />
        </button>
      </div>

      <div v-if="displayedQueue.length" class="queue-list">
        <div
          v-for="(track, index) in displayedQueue"
          :key="track.id || index"
          class="queue-item"
          :class="{
            playing: player.currentTrack?.file_path === track.file_path,
          }"
          tabindex="0"
          draggable="true"
          @click="playSongFromQueue(track)"
          @keydown.enter.self="playSongFromQueue(track)"
          @keydown.alt.up.prevent="nudge(index, -1)"
          @keydown.alt.down.prevent="nudge(index, 1)"
          @dragstart="dragged = track"
          @dragend="dragged = null"
          @dragover.prevent
          @drop.prevent="dropOn(track)"
        >
          <span class="index">
            <AudioLines v-if="player.currentTrack?.file_path === track.file_path" :size="14" class="playing-icon" />
            <template v-else>{{ index + 1 }}</template>
          </span>

          <Cover
            class="queue-thumb"
            :src="track.coverDataUrl || ''"
            :size="40"
            radius="sm"
            :thumb-width="96"
            alt="Album Art"
          />

          <div class="track-details">
            <div class="track-title">{{ track.title }}</div>
            <div class="track-artist">{{ showArtists(track.artist) }}</div>
          </div>

          <span class="duration">{{ formatTime(track.duration) }}</span>

          <button
            class="remove-btn"
            title="Remove from queue"
            @click.stop="removeFromQueue(track)"
          >
            <X :size="14" />
          </button>
        </div>
      </div>
      <div v-else class="queue-empty">
        <span class="empty-tile"><ListMusic :size="22" /></span>
        <p>{{ t('queue.empty') }}</p>
      </div>
    </div>
  </transition>
</template>

<script setup>
import { showArtists } from "../utils/artistLinks.js"
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from "vue"
import { usePlayerStore } from "../store/player.js"
import { X, ListMusic, AudioLines } from "@lucide/vue"
import { formatTime, useQueueManagement } from "../utils/playerUtils.js"
import Cover from "./ui/Cover.vue"
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const props = defineProps({
  showQueue: {
    type: Boolean,
    required: true,
  },
  // Hosted inside RightPanel: fill the container, no resize handle/close button
  embedded: { type: Boolean, default: false },
})

const emit = defineEmits(["close"])

const player = usePlayerStore()
const { displayedQueue, playSongFromQueue, removeFromQueue } =
  useQueueManagement(player)

let dragged = null
const dropOn = (target) => {
  if (dragged) player.moveInQueue(dragged, target)
  dragged = null
}
// Alt+arrows: the keyboard's version of dragging.
const nudge = (index, step) => {
  const target = displayedQueue.value[index + step]
  if (target) player.moveInQueue(displayedQueue.value[index], target)
}

const closeQueue = () => {
  emit("close")
}

// Resizing logic
const panelWidth = ref(340)
const isResizing = ref(false)
const minWidth = 280
const maxWidth = 600

const startResize = (e) => {
  isResizing.value = true
  document.body.style.cursor = "ew-resize"
  document.body.style.userSelect = "none"
  e.preventDefault()
}

const handleResize = (e) => {
  if (!isResizing.value) return

  const newWidth = window.innerWidth - e.clientX

  if (newWidth >= minWidth && newWidth <= maxWidth) {
    panelWidth.value = newWidth
  }
}

const stopResize = () => {
  isResizing.value = false
  document.body.style.cursor = ""
  document.body.style.userSelect = ""
}

onMounted(() => {
  document.addEventListener("mousemove", handleResize)
  document.addEventListener("mouseup", stopResize)
})

onBeforeUnmount(() => {
  document.removeEventListener("mousemove", handleResize)
  document.removeEventListener("mouseup", stopResize)
})

watch(
  () => props.showQueue,
  async (val) => {
    if (val) {
      await nextTick()
      const list = document.querySelector(".queue-list")
      if (list) list.scrollTop = 0
    }
  }
)
</script>

<style scoped>
/* Queue panel layout (standalone variant is a hairline card) */
.queue-panel {
  position: relative;
  width: 340px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: var(--surface-1);
  box-shadow: var(--shadow-float);
  color: var(--text-primary);
}

.queue-panel.embedded {
  width: 100%;
  box-shadow: none;
  background: transparent;
}

.clear-btn {
  margin-left: auto;
  padding: 4px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  cursor: pointer;
}

.clear-btn:hover {
  color: var(--text-primary);
}

/* Resize handle: a quiet hairline, no accent */
.resize-handle {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: ew-resize;
  z-index: 10;
  transition: background var(--dur-fast) var(--ease-out);
}

.resize-handle:hover {
  background: var(--border-strong);
}

.resize-handle::before {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 2px;
  height: 40px;
  border-radius: 2px;
  background: var(--text-tertiary);
  transform: translate(-50%, -50%);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.resize-handle:hover::before {
  opacity: 1;
}

/* Header: mono label with count */
.queue-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 var(--space-4);
}

.queue-title {
  display: flex;
  align-items: center;
  gap: 0.6em;
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  letter-spacing: 0.04em;
  text-transform: lowercase;
  color: var(--text-secondary);
}

.queue-title .sep {
  color: var(--border-strong);
}

.queue-title .count {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.shuffled-pill {
  padding: 1px 8px;
  border-radius: var(--radius-full);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  font-size: 10px;
  color: var(--text-secondary);
}

.icon-btn {
  display: grid;
  place-items: center;
  padding: 6px;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.icon-btn:hover {
  background-color: var(--surface-3);
  color: var(--text-primary);
}

/* Queue list */
.queue-list {
  flex: 1;
  overflow-y: auto;
  padding: 0 var(--space-2) var(--space-3);
}

/* Rows: no dividers, rounded hover, playing row is tinted with a left tick */
.queue-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px var(--space-2);
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
  animation: fade-in var(--dur-slow) var(--ease-out) backwards;
}

.queue-item:nth-child(2) { animation-delay: 25ms; }
.queue-item:nth-child(3) { animation-delay: 50ms; }
.queue-item:nth-child(4) { animation-delay: 75ms; }
.queue-item:nth-child(5) { animation-delay: 100ms; }
.queue-item:nth-child(n + 6) { animation-delay: 125ms; }

.queue-item:hover {
  background-color: var(--surface-2);
}

.queue-item:active {
  transform: scale(0.99);
}

.queue-item.playing {
  background: color-mix(in srgb, var(--accent) 9%, var(--surface-1));
  box-shadow: inset 2px 0 0 var(--accent);
}

.index {
  display: grid;
  place-items: center;
  width: 22px;
  flex-shrink: 0;
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
}

.playing-icon {
  color: var(--accent);
}

.queue-thumb {
  flex-shrink: 0;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07);
}

.track-details {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow: hidden;
}

.track-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-sm);
  font-weight: 500;
  letter-spacing: -0.005em;
  color: var(--text-primary);
}

.queue-item.playing .track-title {
  color: var(--accent);
}

.track-artist {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-secondary);
}

.duration {
  flex-shrink: 0;
  margin-right: var(--space-5);
  font-family: var(--font-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
  transition: opacity var(--dur-fast) var(--ease-out);
}

/* Remove button replaces the duration on hover */
.remove-btn {
  position: absolute;
  right: 8px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-tertiary);
  opacity: 0;
  cursor: pointer;
  transition: opacity var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}

.queue-item:hover .remove-btn,
.remove-btn:focus-visible {
  opacity: 1;
}

.remove-btn:hover {
  color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

/* Empty queue */
.queue-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.empty-tile {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: var(--radius-xl);
  background: var(--surface-1);
  box-shadow: var(--shadow-raised);
  color: var(--text-secondary);
}

.queue-empty p {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.25rem;
  color: var(--text-secondary);
}

/* Standalone slide in/out */
.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-slow) var(--ease-out);
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  opacity: 0;
  transform: translateX(32px);
}

@media (max-width: 768px) {
  /* The bottom sheet is for the standalone panel; embedded ones fill their host. */
  .queue-panel:not(.embedded) {
    position: fixed;
    bottom: 80px;
    right: 0;
    left: 0;
    width: 100%;
    height: 60vh;
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    z-index: 9999;
  }
}
</style>
