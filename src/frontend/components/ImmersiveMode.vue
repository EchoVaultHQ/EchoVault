<template>
  <div class="immersive" :class="{ 'is-idle': quiet, 'has-queue': queueOpen }">
    <ImmersiveStage />

    <button
      type="button"
      class="icon-btn immersive-close chrome"
      :aria-label="t('immersive.close')"
      :title="t('immersive.close')"
      @click="close"
    >
      <ChevronDown :size="22" />
    </button>

    <div class="foreground">
      <div v-if="isSynced" class="lyrics">
        <div
          v-for="slot in visibleWindow"
          :key="slot.key"
          class="lyric-line"
          :class="`dist-${slot.distance}`"
          v-memo="[slot.line?.text, slot.distance]"
        >
          {{ slot.line?.text }}
        </div>
      </div>
      <div v-else-if="showPlain && hasLyrics" class="lyrics plain-scroll" tabindex="0">
        <p v-for="(line, i) in plainLyricLines" :key="i" class="lyric-line plain">{{ line }}</p>
      </div>

      <div class="now-playing">
        <div class="meta">
          <h1 class="track-title">{{ player.currentTrack?.title || t("labels.unknownTrack") }}</h1>
          <p class="track-artist">
            {{ showArtists(player.currentTrack?.artist) || t("labels.unknownArtist") }}
            <span v-if="player.currentTrack?.album" class="track-album">{{ player.currentTrack.album }}</span>
          </p>
          <div class="badges">
            <FormatBadge :track="player.currentTrack" />
            <SignalChip />
          </div>
        </div>
        <div class="meta-actions chrome">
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
            <MicVocal :size="22" />
          </button>
          <button
            v-if="player.currentTrack?.source !== 'youtube' || youtube.signedIn"
            type="button"
            class="icon-btn like-btn"
            :class="{ liked: player.currentTrack?.isLiked }"
            :aria-pressed="player.currentTrack?.isLiked ? 'true' : 'false'"
            :aria-label="player.currentTrack?.isLiked ? t('playerBar.unlike') : t('playerBar.like')"
            :title="player.currentTrack?.isLiked ? t('playerBar.unlike') : t('playerBar.like')"
            @click="toggleLikedSong()"
          >
            <Heart :size="24" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" />
          </button>
        </div>
      </div>

      <ImmersiveControls class="chrome" :queue-open="queueOpen" @toggle-queue="queueOpen = !queueOpen" />
    </div>

    <Transition name="queue-slide">
      <aside v-if="queueOpen" class="immersive-queue">
        <QueueSidebar :show-queue="true" embedded />
        <button
          type="button"
          class="icon-btn queue-close"
          :aria-label="t('immersive.closeQueue')"
          :title="t('immersive.closeQueue')"
          @click="queueOpen = false"
        >
          <X :size="18" />
        </button>
      </aside>
    </Transition>
  </div>
</template>

<script setup>
import { showArtists } from "../utils/artistLinks.js"
import { computed, onMounted, onUnmounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { ChevronDown, Heart, MicVocal, X } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { useLyricsSync, useTrackLike } from "../utils/playerUtils.js"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"
import { useIdle } from "../utils/useIdle.js"
import ImmersiveStage from "./immersive/ImmersiveStage.vue"
import ImmersiveControls from "./immersive/ImmersiveControls.vue"
import QueueSidebar from "./QueueSidebar.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import SignalChip from "./ui/SignalChip.vue"

const { t } = useI18n()
const emit = defineEmits(["close-immersive-mode"])
const player = usePlayerStore()

const { hasLyrics, plainLyricLines, visibleWindow } = useLyricsSync(player, 1)
const { toggleLikedSong } = useTrackLike(player, t)
const youtube = useYouTubeLibrary()
const { idle } = useIdle(3000)

const isSynced = computed(() => Boolean(player.lyrics?.synchronized && player.lyrics.timestamps?.length))
const showPlain = ref(false)
const queueOpen = ref(false)
const quiet = computed(() => idle.value && player.isPlaying && !queueOpen.value)

watch(() => player.currentTrack?.file_path, () => (showPlain.value = false))

const close = () => emit("close-immersive-mode")
const onKeydown = (e) => {
  if (e.key !== "Escape" || e.defaultPrevented) return
  if (queueOpen.value) queueOpen.value = false
  else close()
}
onMounted(() => window.addEventListener("keydown", onKeydown))
onUnmounted(() => window.removeEventListener("keydown", onKeydown))
</script>

<style scoped>
/* A full-window film: the artwork is the screen and everything else is type on
   its scrim. Text colours are fixed light values because the scrim is dark in
   every theme. */
.immersive {
  position: fixed;
  inset: 0;
  z-index: 10;
  color: #fff;
  -webkit-app-region: no-drag;
  --inset: clamp(24px, 5vw, 80px);
}

/* Buttons and the seek bar set their own cursor, so override them too */
.immersive.is-idle,
.immersive.is-idle :deep(*) {
  cursor: none !important;
}

.chrome {
  transition: opacity var(--dur-slow) var(--ease-out);
}

.is-idle .chrome {
  opacity: 0;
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

.immersive-close {
  position: absolute;
  top: 24px;
  left: 24px;
  z-index: 2;
  background: rgba(0, 0, 0, 0.4);
}

.foreground {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: var(--space-5);
  padding: 88px var(--inset) clamp(16px, 3vh, 32px);
  min-height: 0;
}

.lyrics {
  max-width: 22em;
  font-size: clamp(1.6rem, min(3.6vw, 6vh), 3.4rem);
  line-height: 1.16;
  font-family: var(--font-display);
  text-shadow: 0 2px 24px rgba(0, 0, 0, 0.6);
  text-wrap: balance;
}

.lyric-line {
  min-height: 1.16em;
  margin: 0;
  padding: 0.12em 0;
  transform-origin: left center;
  transition:
    opacity var(--dur-slow) var(--ease-out),
    transform var(--dur-slow) var(--ease-out);
}

/* Scale and opacity only, so lines never reflow while the song plays */
.lyric-line.dist-1 {
  opacity: 0.42;
  transform: scale(0.68);
}

.lyric-line.dist-0 {
  opacity: 1;
}

.plain-scroll {
  min-height: 0;
  overflow-y: auto;
  font-family: var(--font-ui);
  font-size: clamp(1.05rem, 1.6vw, 1.4rem);
  line-height: 1.55;
  scrollbar-width: none;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 2em, #000 calc(100% - 2em), transparent);
  mask-image: linear-gradient(to bottom, transparent, #000 2em, #000 calc(100% - 2em), transparent);
}

.lyric-line.plain:first-child {
  padding-top: 2em;
}

.lyric-line.plain:last-child {
  padding-bottom: 2em;
}

.now-playing {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-4);
}

.meta {
  min-width: 0;
}

.track-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(1.75rem, 3vw, 2.75rem);
  line-height: 1.1;
  letter-spacing: -0.01em;
  overflow-wrap: anywhere;
}

.track-artist {
  margin: 6px 0 0;
  font-size: clamp(0.95rem, 1.2vw, 1.15rem);
  color: rgba(255, 255, 255, 0.86);
}

.track-album {
  margin-left: var(--space-3);
  color: rgba(255, 255, 255, 0.62);
}

/* Badges use theme tokens; on the dark scrim they need light ones in any theme */
.badges {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
  --text-primary: #fff;
  --text-secondary: rgba(255, 255, 255, 0.82);
  --text-tertiary: rgba(255, 255, 255, 0.66);
  --border: rgba(255, 255, 255, 0.2);
  --border-strong: rgba(255, 255, 255, 0.32);
}

.meta-actions {
  display: flex;
  gap: var(--space-1);
}

.immersive-queue {
  position: absolute;
  top: 16px;
  right: 16px;
  bottom: 16px;
  z-index: 3;
  width: min(380px, calc(100vw - 32px));
  overflow: hidden;
  border-radius: var(--radius-xl);
  background: var(--surface-1);
  color: var(--text-primary);
  box-shadow: 0 24px 60px -12px rgba(0, 0, 0, 0.8);
}

/* The panel can sit over the queue button, so it carries its own way out.
   It is a theme surface, so theme colours, not the scrim's white. */
.queue-close {
  position: absolute;
  top: 6px;
  right: 8px;
  width: 36px;
  height: 36px;
  color: var(--text-secondary);
}

.queue-close:hover {
  color: var(--text-primary);
  background: var(--surface-3);
}

.queue-close:focus-visible {
  outline-color: var(--focus-ring);
}

.has-queue .foreground {
  padding-right: calc(380px + 16px + var(--inset) / 2);
}

.queue-slide-enter-active,
.queue-slide-leave-active {
  transition:
    transform var(--dur-slow) var(--ease-out),
    opacity var(--dur-slow) var(--ease-out);
}

.queue-slide-enter-from,
.queue-slide-leave-to {
  transform: translateX(24px);
  opacity: 0;
}

@media (max-width: 900px) {
  .has-queue .foreground {
    padding-right: var(--inset);
  }

  .track-album {
    display: none;
  }
}
</style>
