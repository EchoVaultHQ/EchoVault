<template>
  <transition name="slide-fade">
    <div v-if="embedded || player.showLyricsPanel" class="lyrics-panel" :class="{ embedded }">
      <div v-if="!embedded" class="lyrics-panel-header">
        <span class="lyrics-panel-title">{{ t("labels.showLyrics") }}</span>
        <button
          class="lyrics-close-btn"
          :title="t('common.close')"
          @click="player.toggleLyricsPanel()"
        >
          <X :size="18" />
        </button>
      </div>
      <div class="lyrics-panel-body">
        <div v-if="!player.currentTrack?.file_path" class="no-lyrics">
          {{ t('labels.noTrackSelected') }}
        </div>
        <div v-else-if="hasLyrics" class="lyrics-scroll-area">
          <TransitionGroup
            v-if="player.lyrics.synchronized && player.lyrics.timestamps?.length"
            name="lyric"
            tag="div"
            class="lyrics-stack"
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
          <template v-else>
            <div v-for="(line, idx) in plainLyricLines" :key="idx" class="lyric-line plain">
              {{ line }}
            </div>
          </template>
        </div>
        <div v-else class="no-lyrics">{{ t('labels.noLyricsFound') }}</div>
      </div>
    </div>
  </transition>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { X } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { useLyricsSync } from "../utils/playerUtils.js"

defineProps({
  // Hosted inside RightPanel: the tab decides visibility and the host owns the chrome.
  embedded: { type: Boolean, default: false },
})

const { t } = useI18n()
const player = usePlayerStore()
// Wider radius than ImmersiveMode's fullscreen view — this panel has no
// artwork column competing for space, so more context lines fill it instead
// of leaving the block centered with dead space above/below.
const { hasLyrics, plainLyricLines, visibleWindow } = useLyricsSync(player, 9)
</script>

<style scoped>
.lyrics-panel {
  width: 360px;
  flex-shrink: 0;
  height: 100%;
  background-color: var(--content-bg);
  border-left: 2px solid var(--border-color);
  color: var(--text-color);
  display: flex;
  flex-direction: column;
  box-shadow: -4px 0 12px rgba(0, 0, 0, 0.5);
}

.lyrics-panel.embedded {
  width: 100%;
  border-left: none;
  box-shadow: none;
  background: transparent;
}

.lyrics-panel-header {
  height: 56px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 1.25rem;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
}

.lyrics-panel-title {
  font-size: 0.85rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted-text);
}

.lyrics-close-btn {
  width: var(--control-md);
  height: var(--control-md);
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: var(--radius-full);
  color: var(--muted-text);
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.lyrics-close-btn:hover {
  background: var(--hover-bg);
  color: var(--text-color);
}

.lyrics-panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 2rem 1.5rem;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.lyrics-scroll-area {
  position: relative;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent);
  mask-image: linear-gradient(to bottom, transparent, #000 14%, #000 86%, transparent);
}

.lyrics-stack {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 18px;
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
  font-size: 1.55rem;
  line-height: 1.22;
  /* wrap at 1/1.06 of the width so the scaled active line fits exactly */
  max-width: 94%;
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
  color: var(--muted-text);
  font-size: 0.95rem;
  text-align: center;
}

.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.3s ease;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  opacity: 0;
  transform: translateX(100%);
}

@media (max-width: 768px) {
  .lyrics-panel {
    width: 100%;
    height: 60vh;
    position: fixed;
    bottom: 80px;
    right: 0;
    left: 0;
    border-left: none;
    border-top: 2px solid var(--border-color);
    border-radius: 16px 16px 0 0;
    box-shadow: 0 -4px 12px rgba(0, 0, 0, 0.4);
    z-index: 9999;
  }
}
</style>
