<template>
  <div ref="root" class="mini-player-overlay" :class="{ 'is-idle': quiet }">
    <ImmersiveStage shape="tall" />

    <!-- Nothing top-left: that is where macOS puts its traffic lights -->
    <div class="drag-strip" :inert="queueOpen || undefined">
      <div class="window-controls chrome">
        <button type="button" class="icon-btn win-btn expand-btn" :title="t('miniPlayer.close')" :aria-label="t('miniPlayer.close')" @click="exitMiniPlayer">
          <Maximize2 :size="15" />
        </button>
        <button type="button" class="icon-btn win-btn" :title="t('miniPlayer.minimize')" :aria-label="t('miniPlayer.minimize')" @click="winMinimize">
          <Minus :size="16" />
        </button>
        <button type="button" class="icon-btn win-btn" :title="t('miniPlayer.closeWindow')" :aria-label="t('miniPlayer.closeWindow')" @click="winClose">
          <X :size="16" />
        </button>
      </div>
    </div>

    <div class="foreground" :inert="queueOpen || undefined">
      <div v-if="showPlain && hasLyrics && !isSynced" class="plain-scroll" tabindex="0">
        <p v-for="(line, i) in plainLyricLines" :key="i" class="lyric-line plain">{{ line }}</p>
      </div>
      <p v-else-if="currentLine" class="lyric-line current">{{ currentLine }}</p>

      <div class="now-playing">
        <div class="meta">
          <h2 class="track-title">{{ player.currentTrack?.title || t("labels.noTrackSelected") }}</h2>
          <p class="track-subtitle">
            {{ player.currentTrack?.artist || t("labels.unknownArtist") }}
            <span v-if="player.currentTrack?.album"> — {{ player.currentTrack.album }}</span>
          </p>
        </div>
        <button
          type="button"
          class="icon-btn like-btn chrome"
          :class="{ liked: player.currentTrack?.isLiked }"
          :aria-pressed="player.currentTrack?.isLiked ? 'true' : 'false'"
          :aria-label="player.currentTrack?.isLiked ? t('miniPlayer.unlike') : t('miniPlayer.like')"
          :title="player.currentTrack?.isLiked ? t('miniPlayer.unlike') : t('miniPlayer.like')"
          @click="toggleLikedSong()"
        >
          <Heart :size="22" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" />
        </button>
      </div>

      <ImmersiveControls compact class="chrome" :queue-open="queueOpen" @toggle-queue="queueOpen = !queueOpen">
        <button
          v-if="hasLyrics && !isSynced"
          type="button"
          class="icon-btn lyrics-toggle"
          :class="{ on: showPlain }"
          :aria-pressed="showPlain ? 'true' : 'false'"
          :aria-label="t('immersive.lyrics')"
          :title="t('immersive.lyrics')"
          @click="showPlain = !showPlain"
        >
          <MicVocal :size="20" />
        </button>
      </ImmersiveControls>
    </div>

    <Transition name="queue-up">
      <aside v-if="queueOpen" class="mini-queue">
        <div class="queue-bar">
          <button type="button" class="queue-clear" @click="player.clearQueue()">{{ t("miniPlayer.clear") }}</button>
          <button
            type="button"
            class="icon-btn queue-close"
            :aria-label="t('immersive.closeQueue')"
            :title="t('immersive.closeQueue')"
            @click="queueOpen = false"
          >
            <X :size="18" />
          </button>
        </div>
        <div class="queue-body">
          <QueueSidebar :show-queue="true" embedded />
        </div>
      </aside>
    </Transition>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { Heart, Maximize2, MicVocal, Minus, X } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { useLyricsSync, useTrackLike } from "../utils/playerUtils.js"
import { exitMiniPlayer } from "../utils/miniPlayerState.js"
import { useIdle } from "../utils/useIdle.js"
import ImmersiveStage from "./immersive/ImmersiveStage.vue"
import ImmersiveControls from "./immersive/ImmersiveControls.vue"
import QueueSidebar from "./QueueSidebar.vue"

const { t } = useI18n()
const player = usePlayerStore()

const winMinimize = () => window.api.minimize()
const winClose = () => window.api.close()

const { hasLyrics, plainLyricLines, visibleWindow } = useLyricsSync(player, 0)
const { toggleLikedSong } = useTrackLike(player, t)
const { idle } = useIdle(3000)

const isSynced = computed(() => Boolean(player.lyrics?.synchronized && player.lyrics.timestamps?.length))
const currentLine = computed(() => (isSynced.value ? visibleWindow.value[0].line?.text : ""))
const showPlain = ref(false)
const queueOpen = ref(false)
// The queue covers everything, so focus moves in with it and back out after.
const root = ref(null)
watch(queueOpen, (open) => root.value?.querySelector(open ? ".queue-close" : '[data-action="queue"]')?.focus(), { flush: "post" })
const quiet = computed(() => idle.value && player.isPlaying && !queueOpen.value && !showPlain.value)

watch(() => player.currentTrack?.file_path, () => (showPlain.value = false))

// Escape closes a panel; it never leaves mini mode.
const onKeydown = (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return
  if (queueOpen.value) queueOpen.value = false
  else showPlain.value = false
}
onMounted(() => window.addEventListener("keydown", onKeydown))
onUnmounted(() => window.removeEventListener("keydown", onKeydown))
</script>

<style scoped>
/* Immersive mode's film at 350x500: art is the window, type sits on its scrim,
   in fixed light colours because the scrim is dark in every theme. */
.mini-player-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  overflow: hidden;
  color: #fff;
}

/* Buttons and the seek bar set their own cursor, so override them too */
.mini-player-overlay.is-idle,
.mini-player-overlay.is-idle :deep(*) {
  cursor: none !important;
}

.chrome {
  transition: opacity var(--dur-slow) var(--ease-out);
}

.is-idle .chrome {
  opacity: 0;
}

/* Drag areas swallow pointer events, so this stays small */
.drag-strip {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 2;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  height: 44px;
  padding: 0 var(--space-2);
  -webkit-app-region: drag;
}

.window-controls {
  display: flex;
  gap: 6px;
  -webkit-app-region: no-drag;
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex: none;
  padding: 0;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: rgba(255, 255, 255, 0.82);
  cursor: pointer;
}

.icon-btn:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.12);
}

.icon-btn:focus-visible,
.plain-scroll:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}

.icon-btn.on,
.icon-btn.liked {
  color: var(--album-accent, #fff);
}

/* Over bare art, so they carry their own backing */
.win-btn {
  width: 30px;
  height: 30px;
  background: rgba(0, 0, 0, 0.45);
}

.win-btn:hover {
  background: rgba(0, 0, 0, 0.7);
}

.foreground {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: var(--space-3);
  padding: 52px var(--space-4) var(--space-3);
}

.lyric-line {
  margin: 0;
  overflow-wrap: anywhere;
}

.lyric-line.current,
.track-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  flex: none;
}

.lyric-line.current {
  font-family: var(--font-display);
  font-size: 1.45rem;
  line-height: 1.22;
  text-shadow: 0 2px 18px rgba(0, 0, 0, 0.7);
  text-wrap: balance;
}

.plain-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-3);
  border-radius: var(--radius-lg);
  background: rgba(0, 0, 0, 0.68);
  font-size: 1rem;
  line-height: 1.6;
  scrollbar-width: none;
}

.now-playing {
  display: flex;
  align-items: flex-end;
  gap: var(--space-2);
}

.meta {
  flex: 1;
  min-width: 0;
}

.track-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.75rem;
  line-height: 1.12;
  overflow-wrap: anywhere;
}

.track-subtitle {
  margin: 4px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-sm);
  color: rgba(255, 255, 255, 0.82);
}

/* A theme surface, so theme colours from here on */
.mini-queue {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  background: var(--surface-1);
  color: var(--text-primary);
}

.queue-bar {
  display: flex;
  flex: none;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2);
  height: 44px;
  padding: 0 var(--space-2);
  -webkit-app-region: drag;
}

.queue-bar button {
  -webkit-app-region: no-drag;
}

.queue-clear {
  padding: var(--space-2) var(--space-3);
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.queue-clear:hover,
.queue-close:hover {
  color: var(--text-primary);
  background: var(--surface-3);
}

.queue-close {
  width: 36px;
  height: 36px;
  color: var(--text-secondary);
}

.queue-clear:focus-visible,
.queue-close:focus-visible {
  outline: 2px solid var(--focus-ring);
}

.queue-body {
  flex: 1;
  min-height: 0;
}

.queue-up-enter-active,
.queue-up-leave-active {
  transition:
    transform var(--dur-slow) var(--ease-out),
    opacity var(--dur-slow) var(--ease-out);
}

.queue-up-enter-from,
.queue-up-leave-to {
  transform: translateY(24px);
  opacity: 0;
}
</style>
