<template>
  <div ref="wrapperEl" class="playerbar-wrapper">
    <!-- Polite announcements: the current track (debounced) and any playback failure -->
    <p class="sr-only" role="status" aria-live="polite" data-testid="now-playing-status">{{ announcement }}</p>

    <footer class="player-bar floating" data-tour="player" :class="{ 'signal-open': signalVisible }">
      <!-- Signal path: the bar grows upward to hold it instead of raising a separate card -->
      <div id="signal-drawer" class="signal-drawer" :inert="!signalVisible" @keydown.esc="signalOpen = false">
        <div class="signal-drawer-inner">
          <SignalReadout />
        </div>
      </div>
    <!-- Scrubber: the top edge of the bar, above the controls -->
    <div class="progress-bar-row">
      <span class="time-label time-elapsed" aria-hidden="true">{{ formatTime(player.currentTime) }}</span>
      <div
        class="progress-bar"
        :class="{ dragging: isDragging, loading: player.isLoading, inert: !hasDuration, 'has-waveform': waveBars.length }"
        :style="{ '--p': shownProgress }"
        role="slider"
        :tabindex="hasDuration ? 0 : -1"
        :aria-label="t('playerBar.seek')"
        aria-valuemin="0"
        :aria-valuemax="hasDuration ? Math.round(player.duration) : 0"
        :aria-valuenow="hasDuration ? Math.round(player.currentTime) : 0"
        :aria-valuetext="seekText"
        :aria-disabled="hasDuration ? undefined : 'true'"
        :aria-busy="player.isLoading ? 'true' : undefined"
        @pointerdown="startDrag($event)"
        @pointermove="onPointerMove($event)"
        @pointerup="onDragEnd($event)"
        @pointercancel="onDragCancel($event)"
        @mouseleave="hideHoverTime"
        @keydown="onSeekKey($event)"
      >
        <!-- Two copies of one drawing: the second is clipped to the played part -->
        <template v-if="waveBars.length">
          <div class="wave-wrap" aria-hidden="true">
            <svg class="waveform" :viewBox="`0 0 ${waveBars.length} 1`" preserveAspectRatio="none">
              <path :d="waveformPath" />
            </svg>
            <div class="waveform-played">
              <svg :viewBox="`0 0 ${waveBars.length} 1`" preserveAspectRatio="none">
                <path :d="waveformPath" />
              </svg>
            </div>
          </div>
          <div class="playhead" aria-hidden="true"></div>
          <div v-if="hoverTimeVisible" class="hover-line" :style="{ left: hoverX + 'px' }" aria-hidden="true"></div>
        </template>
        <div class="progress-track">
          <div class="progress-fill"></div>
          <div class="progress-thumb"></div>
        </div>
        <div v-if="hoverTimeVisible" class="hover-time" :style="{ left: hoverX + 'px' }" aria-hidden="true">
          {{ formatTime(hoverTime) }}
        </div>
      </div>
      <span class="time-label time-remaining" aria-hidden="true">{{ remainingText || "—" }}</span>
    </div>
      <div class="player-row">
      <!-- LEFT: Song Info -->
      <div class="song-info" @contextmenu="openSongMenu">
        <div class="art">
          <Cover
            class="song-cover"
            :src="player.currentTrack?.coverDataUrl || ''"
            :size="60"
            radius="md"
            :thumb-width="128"
            alt=""
          />
        </div>

        <div class="song-details">
          <p class="song-title" :title="trackTitle">{{ trackTitle }}</p>
          <p v-if="problem" class="problem" data-testid="problem">
            <TriangleAlert :size="12" aria-hidden="true" />
            {{ problem }}
          </p>
          <span v-else-if="player.currentTrack?.artist_id && credited.length > 1" class="artist-name">
            <template v-for="(name, i) in credited" :key="name">
              <template v-if="i">, </template>
              <button
                type="button"
                class="artist-link link"
                :title="t('playerBar.artistLink', { artist: name })"
                @click="openArtist(router, player.currentTrack, name)"
              >
                {{ name }}
              </button>
            </template>
          </span>
          <button
            v-else-if="player.currentTrack?.artist_id || appleSongId"
            type="button"
            class="artist-name link"
            :title="t('playerBar.artistLink', { artist: artistName })"
            @click="openArtistFromPlayer"
          >
            {{ artistName }}
          </button>
          <span v-else class="artist-name" :title="artistName">{{ artistName }}</span>
        </div>
        <button
          v-if="player.currentTrack?.source !== 'youtube' || youtube.signedIn"
          type="button"
          class="icon-btn like-btn"
          :class="{ 'is-liked': player.currentTrack?.isLiked, active: player.currentTrack?.isLiked }"
          :disabled="!hasTrack"
          :aria-label="likeLabel"
          :aria-pressed="player.currentTrack?.isLiked ? 'true' : 'false'"
          :title="likeLabel"
          @click="toggleLikedSong()"
        >
          <Heart :size="17" :fill="player.currentTrack?.isLiked ? 'currentColor' : 'none'" aria-hidden="true" />
        </button>
        <button
          v-if="player.currentTrack?.source === 'youtube' && youtube.signedIn"
          type="button"
          class="icon-btn add-btn"
          :aria-label="t('playlistPicker.title')"
          :title="t('playlistPicker.title')"
          @click="picker.show(player.currentTrack)"
        >
          <ListPlus :size="17" aria-hidden="true" />
        </button>
        <button
          v-if="appleSongId"
          type="button"
          class="icon-btn add-btn"
          :aria-label="t('apple.addToPlaylist')"
          :title="t('apple.addToPlaylist')"
          @click="openApplePlaylists"
        >
          <ListPlus :size="17" aria-hidden="true" />
        </button>
        <AppleTrackMenu v-if="appleMenu" v-bind="appleMenu" playlists-only @close="appleMenu = null" />
      </div>

      <!-- CENTER: transport over the scrubber -->
      <div class="transport">
      <div class="controls">
        <button
          type="button"
          class="icon-btn toggle-shuffle"
          :class="{ active: player.shuffleEnabled }"
          :aria-label="hint(t('playerBar.shuffle'), 'shuffleToggle')"
          :aria-pressed="player.shuffleEnabled ? 'true' : 'false'"
          :title="hint(t('playerBar.shuffle'), 'shuffleToggle')"
          @click="player.toggleShuffle"
        >
          <Shuffle :size="17" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="icon-btn"
          :disabled="!player.hasPrevious"
          :aria-label="hint(t('playerBar.previous'), 'previousTrack')"
          :title="hint(t('playerBar.previous'), 'previousTrack')"
          @click="playPreviousTrack"
        >
          <SkipBack :size="18" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="icon-btn play-btn"
          :disabled="!hasTrack"
          :aria-label="hint(isPlaying ? t('playerBar.pause') : t('playerBar.play'), 'playPause')"
          :title="hint(isPlaying ? t('playerBar.pause') : t('playerBar.play'), 'playPause')"
          :aria-busy="player.isLoading ? 'true' : undefined"
          @click="togglePlay"
        >
          <span v-if="player.isLoading" class="spinner" aria-hidden="true"></span>
          <component :is="isPlaying ? Pause : Play" v-else :size="20" fill="currentColor" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="icon-btn"
          :disabled="!player.hasNext"
          :aria-label="hint(t('playerBar.next'), 'nextTrack')"
          :title="hint(t('playerBar.next'), 'nextTrack')"
          @click="playNextTrack"
        >
          <SkipForward :size="18" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="icon-btn toggle-repeat"
          :class="[player.repeatMode, { active: player.repeatMode !== 'off' }]"
          :aria-label="hint(repeatLabel, 'repeatCycle')"
          :aria-pressed="player.repeatMode !== 'off' ? 'true' : 'false'"
          :title="hint(repeatLabel, 'repeatCycle')"
          @click="player.toggleRepeat"
        >
          <component :is="player.repeatMode === 'one' ? Repeat1 : Repeat" :size="17" aria-hidden="true" />
        </button>
      </div>

      </div>

      <!-- RIGHT: Utility cluster + Volume -->
      <div class="right-section">
        <SignalChip v-model:open="signalOpen" inline />
        <div class="track-utils">
          <button
            type="button"
            class="icon-btn queue-btn"
            :class="{ active: layout.panel === 'queue' }"
            :aria-label="t('playerBar.queue')"
            :aria-pressed="layout.panel === 'queue' ? 'true' : 'false'"
            :title="t('playerBar.queue')"
            @click="togglePlayListQueueView"
          >
            <ListMusic :size="17" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="icon-btn lyrics-btn"
            :class="{ active: player.showLyricsPanel }"
            :aria-label="t('labels.showLyrics')"
            :aria-pressed="player.showLyricsPanel ? 'true' : 'false'"
            :title="t('labels.showLyrics')"
            @click="player.toggleLyricsPanel()"
          >
            <Captions :size="17" aria-hidden="true" />
          </button>
          <button
            ref="moreEl"
            type="button"
            class="icon-btn more-btn"
            :class="{ active: moreOpen }"
            aria-haspopup="menu"
            :aria-expanded="moreOpen ? 'true' : 'false'"
            :aria-label="t('playerBar.more')"
            :title="t('playerBar.more')"
            @click="moreOpen = !moreOpen"
          >
            <Ellipsis :size="17" aria-hidden="true" />
          </button>
          <Popover v-model:open="moreOpen" :anchor="moreEl" placement="top">
            <ul class="more-menu" role="menu" :aria-label="t('playerBar.more')">
              <li role="none">
                <button type="button" role="menuitem" class="more-item" data-action="equalizer" @click="menu(openEqualizer)">
                  <SlidersHorizontal :size="16" aria-hidden="true" /> {{ t("labels.equalizer") }}
                </button>
              </li>
              <li role="none">
                <button type="button" role="menuitem" class="more-item" data-action="immersive" @click="menu(toggleImmersiveMode)">
                  <Maximize :size="16" aria-hidden="true" /> {{ t("playerBar.immersive") }}
                </button>
              </li>
              <li role="none">
                <button type="button" role="menuitem" class="more-item" data-action="mini" @click="menu(toggleMiniPlayerMode)">
                  <component :is="isMiniPlayerActive ? Minimize2 : Maximize2" :size="16" aria-hidden="true" />
                  {{ t("miniPlayer.toggle") }}
                </button>
              </li>
            </ul>
          </Popover>
        </div>

        <div v-if="compact" class="volume-compact">
          <button
            ref="volumeEl"
            type="button"
            class="icon-btn"
            :class="{ active: volumeOpen }"
            aria-haspopup="dialog"
            :aria-expanded="volumeOpen ? 'true' : 'false'"
            :aria-label="t('playerBar.volume')"
            :title="t('playerBar.volume')"
            @click="volumeOpen = !volumeOpen"
          >
            <component :is="currentVolumeIcon" :size="17" aria-hidden="true" />
          </button>
          <Popover v-model:open="volumeOpen" :anchor="volumeEl" placement="top" narrow>
            <div class="volume-pop">
              <span class="volume-readout" aria-hidden="true">{{ Math.round(volume) }}</span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                v-model="volume"
                class="volume-slider vertical"
                :aria-label="t('playerBar.volume')"
                :aria-valuetext="`${volume}%`"
                :aria-orientation="'vertical'"
                :style="{ '--range-progress': volume + '%' }"
                @input="onVolumeChange"
                @wheel.prevent="onVolumeWheel"
              />
              <button
                type="button"
                class="icon-btn"
                :aria-label="volume === 0 ? t('playerBar.unmute') : t('playerBar.mute')"
                :title="volume === 0 ? t('playerBar.unmute') : t('playerBar.mute')"
                @click="toggleMute"
              >
                <component :is="currentVolumeIcon" :size="17" aria-hidden="true" />
              </button>
            </div>
          </Popover>
        </div>

        <div v-else class="volume">
          <button
            type="button"
            class="icon-btn"
            :aria-label="hint(volume === 0 ? t('playerBar.unmute') : t('playerBar.mute'), 'muteToggle')"
            :title="hint(volume === 0 ? t('playerBar.unmute') : t('playerBar.mute'), 'muteToggle')"
            @click="toggleMute"
          >
            <component :is="currentVolumeIcon" :size="17" aria-hidden="true" />
          </button>

          <input
            type="range"
            min="0"
            max="100"
            step="1"
            v-model="volume"
            class="volume-slider"
            :aria-label="t('playerBar.volume')"
            :aria-valuetext="`${volume}%`"
            :style="{ '--range-progress': volume + '%' }"
            :title="t('playerBar.volumeNote')"
            @input="onVolumeChange"
            @wheel.prevent="onVolumeWheel"
          />
          <span class="volume-readout" aria-hidden="true">{{ Math.round(volume) }}</span>
        </div>
      </div>
      </div>
    </footer>
  </div>
</template>

<script setup>
import { artistNames, openArtist, showArtists } from "../utils/artistLinks.js"
import { formatCombo } from "../utils/keyCombo.js"
import { useCollectionMenu } from "../utils/collectionMenu.js"
import { ListPlus } from "@lucide/vue"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { computed, ref, watch, onMounted, onBeforeUnmount } from "vue"
import { usePlayerStore } from "../store/player.js"
import { useAppleStore } from "../store/apple.js"
import { useLayoutStore } from "../store/layout.js"
import { useShortcutsStore } from "../store/shortcuts.js"
import { useRouter } from "vue-router"
import { artistRoute } from "../utils/sourcePath.js"
import SignalChip from "./ui/SignalChip.vue"
import SignalReadout from "./ui/SignalReadout.vue"
import { useSignalStages } from "../utils/useSignalStages.js"
import Popover from "./ui/Popover.vue"
import Cover from "./ui/Cover.vue"
import AppleTrackMenu from "./AppleTrackMenu.vue"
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
  Maximize,
  Maximize2,
  Minimize2,
  Captions,
  Ellipsis,
  TriangleAlert,
} from "@lucide/vue"

import {
  formatTime,
  formatRemaining,
  useVolumeControl,
  useProgressBar,
  usePlaybackControls,
  useTrackLike,
  getVolumeIcon,
} from "../utils/playerUtils.js"
import { describeFormat } from "../utils/audioFormat.js"
import { useI18n } from "vue-i18n"
import {
  isMiniPlayerActive,
  enterMiniPlayer,
  exitMiniPlayer,
} from "../utils/miniPlayerState.js"

const openMenu = useCollectionMenu()

const { t } = useI18n()
const emit = defineEmits([
  "toggle-queue",
  "toggle-immersive-mode",
  "open-equalizer",
])

const player = usePlayerStore()
const appleStore = useAppleStore()
const layout = useLayoutStore()
const shortcuts = useShortcutsStore()
const isPlaying = computed(() => player.isPlaying)
const router = useRouter()

const signalOpen = ref(false)
const { stages: signalStages } = useSignalStages()
// the drawer only exists while there is a path to show (it closes itself when the track goes away)
const signalVisible = computed(() => signalOpen.value && signalStages.value.length > 0)

const moreOpen = ref(false)
const moreEl = ref(null)

// narrow bar: the volume slider moves into a vertical popup instead of being cut
const COMPACT_BELOW = 1240
const wrapperEl = ref(null)
const compact = ref(false)
const volumeOpen = ref(false)
const volumeEl = ref(null)
let resizeObs = null
onMounted(() => {
  if (!wrapperEl.value || typeof ResizeObserver === "undefined") return
  resizeObs = new ResizeObserver(([entry]) => {
    compact.value = entry.contentRect.width < COMPACT_BELOW
    if (!compact.value) volumeOpen.value = false
  })
  resizeObs.observe(wrapperEl.value)
})
onBeforeUnmount(() => resizeObs?.disconnect())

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
const { togglePlay, playPreviousTrack, playNextTrack } =
  usePlaybackControls(player)
const youtube = useYouTubeLibrary()
const picker = usePlaylistPickerStore()
const { toggleLikedSong } = useTrackLike(player, t)
const likeLabel = computed(() => {
  const track = player.currentTrack
  if (track?.source === "apple" && track.isLiked) return t("apple.loved")
  return track?.isLiked ? t("playerBar.unlike") : t("playerBar.like")
})

const currentVolumeIcon = computed(() =>
  getVolumeIcon(Math.round(volume.value), { Volume: Volume2, VolumeMute: VolumeX })
)

const hasTrack = computed(() => !!player.currentTrack?.file_path)
const hasDuration = computed(() => player.duration > 0 && Number.isFinite(player.duration))
const trackTitle = computed(() => player.currentTrack?.title || t("labels.noTrackSelected"))
const appleSongId = computed(() =>
  player.currentTrack?.source === "apple" ? appleStore.catalogIdOf(player.currentTrack) : null,
)
const credited = computed(() => artistNames(player.currentTrack?.artist))
const artistName = computed(() => showArtists(player.currentTrack?.artist) || t("labels.unknownArtist"))

const safeProgress = computed(() => {
  const p = player.progress
  return Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0
})
// while dragging the bar follows the pointer; the audio seeks once, on release
const shownProgress = computed(() => (isDragging.value ? dragRatio.value : safeProgress.value))

// The engine sends more peaks than the scrubber can show as separate points.
const MAX_BARS = 220
const waveBars = computed(() => {
  const peaks = player.waveform
  let bars = peaks
  if (peaks.length > MAX_BARS) {
    // the mean of each slice, not its peak: a loud master would otherwise be a solid block
    bars = Array.from({ length: MAX_BARS }, (_, i) => {
      const slice = peaks.slice(
        Math.floor((i * peaks.length) / MAX_BARS),
        Math.floor(((i + 1) * peaks.length) / MAX_BARS)
      )
      return slice.reduce((sum, p) => sum + p, 0) / slice.length
    })
  }
  if (bars.length < 8) return bars
  // Modern masters sit near full scale everywhere, so stretch the range the track
  // really uses (10th..97th percentile) or the silhouette is a flat wall.
  const sorted = [...bars].sort((x, y) => x - y)
  const lo = sorted[Math.floor(sorted.length * 0.1)]
  const hi = sorted[Math.floor(sorted.length * 0.97)]
  const span = hi - lo
  if (span < 0.02) return bars
  const stretched = bars.map((v) => Math.min(1, Math.max(0, (v - lo) / span)))
  // light smoothing so neighbouring points read as one contour, detail kept
  return stretched.map((v, i) => (stretched[i - 1] ?? v) * 0.15 + v * 0.7 + (stretched[i + 1] ?? v) * 0.15)
})

// Segments that continue a path from pts[0] as one smooth line (quadratic
// curves through the midpoints).
function smoothSegments(pts) {
  let d = ""
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(3)
    const my = ((pts[i][1] + pts[i + 1][1]) / 2).toFixed(3)
    d += `Q${pts[i][0]} ${pts[i][1]} ${mx} ${my}`
  }
  const last = pts[pts.length - 1]
  return d + `L${last[0]} ${last[1]}`
}

// The upper half of the silhouette on a 1-unit box: it rises from a baseline.
const waveformPath = computed(() => {
  const bars = waveBars.value
  if (!bars.length) return ""
  const rise = (v) => +(0.1 + 0.9 * Math.min(1, Math.max(0, v)) ** 1.15).toFixed(3)
  const top = bars.map((v, i) => [i + 0.5, +(1 - rise(v)).toFixed(3)])
  return `M${top[0][0]} 1L${top[0][0]} ${top[0][1]}${smoothSegments(top)}L${top[top.length - 1][0]} 1Z`
})

const remainingText = computed(() => formatRemaining(player.duration, player.currentTime))
const seekText = computed(() =>
  hasDuration.value
    ? t("playerBar.seekValue", { current: formatTime(player.currentTime), total: formatTime(player.duration) })
    : t("playerBar.loadingShort")
)

// "Play (Space)": the label plus the user's own binding for it
function hint(label, action) {
  const combo = shortcuts.keymap?.[action]
  if (!combo) return label
  return `${label} (${formatCombo(combo)})`
}

const repeatLabel = computed(() =>
  t(`playerBar.repeat.${player.repeatMode === "all" || player.repeatMode === "one" ? player.repeatMode : "off"}`)
)

// One honest line when something is wrong with the loaded track
const problem = computed(() => {
  if (player.playbackEngine !== "native" && /\.(dsf|dff)$/i.test(player.currentTrack?.file_path || "")) {
    return t("playerBar.dsdNeedsEngine")
  }
  const err = player.playbackError
  if (err) return t(`playerBar.error.${err.kind}`, { title: err.title })
  const isApple =
    player.currentTrack?.source === "apple" ||
    (typeof player.currentTrack?.file_path === "string" && player.currentTrack.file_path.startsWith("apple://"))
  if (!isApple && describeFormat(player.currentTrack).codec === "ALAC") return t("playerBar.alacUnsupported")
  return ""
})

// now-playing announcement, debounced so rapid skipping doesn't flood a screen reader
const announcement = ref("")
let announceTimer = null
watch(
  () => [player.currentTrack?.file_path, problem.value],
  () => {
    clearTimeout(announceTimer)
    announceTimer = setTimeout(() => {
      announcement.value = problem.value
        ? problem.value
        : hasTrack.value
          ? t("playerBar.nowPlaying", { title: trackTitle.value, artist: artistName.value })
          : ""
    }, 400)
  }
)
onBeforeUnmount(() => clearTimeout(announceTimer))

function onPointerMove(event) {
  if (isDragging.value) onDragMove(event)
  else showHoverTime(event)
}

function onVolumeWheel(event) {
  const next = Math.max(0, Math.min(100, Math.round(volume.value) + (event.deltaY < 0 ? 2 : -2)))
  volume.value = next
  onVolumeChange()
}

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

const menu = (fn) => {
  moreOpen.value = false
  fn()
}

// streamed songs have no library row, so there is nothing to offer for them
const openSongMenu = (event) => {
  const track = player.currentTrack
  if (track?.id) openMenu(event, () => [track], { track, playing: true })
}

const openArtistFromPlayer = async () => {
  if (appleSongId.value) return openAppleArtist(appleSongId.value)
  if (!player.currentTrack?.artist_id) return

  router.push(artistRoute(player.currentTrack))
}

// Holds the song as clicked, so a track change doesn't retarget the open list.
const appleMenu = ref(null)
const openApplePlaylists = (event) => {
  const { left, top } = event.currentTarget.getBoundingClientRect()
  appleMenu.value = { song: player.currentTrack, x: left, y: top - 8 }
}

// Apple songs carry no artist id: ask the catalog, then let the Apple page open the card.
async function openAppleArtist(songId) {
  try {
    const card = (await window.api.apple.getSongLinks(songId))?.artist
    if (!card?.id) throw new Error("no link")
    appleStore.pendingCard = card
    // Already there: the page sees pendingCard, and a push would drop its ?view=detail and close it.
    if (router.currentRoute.value.path !== "/apple") router.push("/apple")
  } catch (err) {
    window.api?.warn?.(`player bar :: go to artist failed: ${err?.message || err}`)
    document.dispatchEvent(
      new CustomEvent("show-toast", { detail: { message: t("apple.errors.open"), type: "error" } }),
    )
  }
}
</script>

<style scoped>
/* Player bar: playback controls, song info, volume */

.playerbar-wrapper {
  container-type: inline-size;
  /* same edges and radius as the shell cards above */
  padding: 0 var(--gutter) var(--gutter);
  -webkit-app-region: no-drag;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

/* Scrubber: the second line of the centre column */
.progress-bar-row {
  display: flex;
  align-items: flex-end;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-3) var(--space-4) 0;
  flex-shrink: 0;
}

.time-label {
  align-self: flex-end;
  line-height: 1;
  padding-bottom: 1px;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  min-width: 5ch;
  flex-shrink: 0;
}

.time-elapsed {
  text-align: right;
}

.progress-bar {
  position: relative;
  flex: 1;
  height: 26px;
  display: flex;
  align-items: flex-end;
  cursor: pointer;
  touch-action: none;
  border-radius: var(--radius-sm);
  container-type: inline-size;
}

.progress-bar.inert {
  cursor: default;
}

/* The drawing melts into the bar at both ends instead of stopping at an edge. */
.wave-wrap {
  position: absolute;
  inset: 0;
  pointer-events: none;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
  mask-image: linear-gradient(90deg, transparent, #000 6%, #000 94%, transparent);
}

/* a baseline the silhouette rises from */
.has-waveform::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 1px;
  background: var(--border-subtle);
  pointer-events: none;
}

.waveform,
.waveform-played,
.waveform-played svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

/* unplayed is a tint of the text colour, so it sits quietly on every theme */
.waveform path {
  fill: color-mix(in srgb, var(--text-primary) 16%, transparent);
}

.waveform-played path {
  fill: color-mix(in srgb, var(--accent) 82%, var(--surface-1));
}

/* the clip and its drawing move in opposite directions, so the bars stay put
   while the lit part grows: compositor-only */
.waveform-played {
  overflow: hidden;
  transform: translateX(calc((var(--p, 0) - 1) * 100%));
  transition: transform var(--dur-base) linear;
}

.waveform-played svg {
  transform: translateX(calc((1 - var(--p, 0)) * 100%));
  transition: transform var(--dur-base) linear;
}

.progress-bar.dragging .waveform-played,
.progress-bar.dragging .waveform-played svg {
  transition: none;
}

/* with a waveform, the drawing is the track */
.has-waveform .progress-track {
  visibility: hidden;
}

/* a soft playhead rides the boundary between played and unplayed */
.playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 2px;
  margin-left: -1px;
  border-radius: var(--radius-full);
  background: var(--text-primary);
  transform: translateX(calc(var(--p, 0) * 100cqw));
  transition: transform var(--dur-base) linear, opacity var(--dur-fast) var(--ease-out);
  opacity: 0.9;
  pointer-events: none;
}
.progress-bar.dragging .playhead {
  transition: opacity var(--dur-fast) var(--ease-out);
}
.progress-bar.inert .playhead {
  opacity: 0;
}

.hover-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: color-mix(in srgb, var(--text-primary) 45%, transparent);
  pointer-events: none;
}

.progress-bar.loading .progress-track {
  opacity: 0.6;
}

.progress-bar:focus-visible {
  outline: 2px solid var(--focus-ring, var(--accent));
  outline-offset: 2px;
}

.progress-track {
  position: relative;
  width: 100%;
  margin-bottom: 2px;
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--border-strong);
  container-type: inline-size;
  transition: height var(--dur-fast) var(--ease-out);
}

.progress-bar:hover:not(.inert) .progress-track,
.progress-bar:focus-visible .progress-track,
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
  transition: transform var(--dur-base) linear;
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

.progress-bar:hover:not(.inert) .progress-thumb,
.progress-bar:focus-visible .progress-thumb,
.progress-bar.dragging .progress-thumb {
  transform: translateX(calc(var(--p, 0) * 100cqw)) scale(1);
}

.hover-time {
  position: absolute;
  top: 0;
  background: var(--surface-3);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  transform: translateX(-50%);
  pointer-events: none;
  white-space: nowrap;
  z-index: var(--z-tooltip, 100);
}

/* The player bar: one card, three columns, the transport on the true centre */
.player-bar {
  display: flex;
  flex-direction: column;
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  box-shadow: 0 12px 32px -16px rgba(0, 0, 0, 0.8);
  overflow: hidden;
}

.player-row {
  height: 76px;
  flex-shrink: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(300px, 38cqw, 720px) minmax(0, 1fr);
  align-items: center;
  gap: var(--space-4);
  padding: 0 var(--space-4);
}

/* Signal drawer: same surface as the bar, separated by a hairline. Rows animate
   0fr -> 1fr so the bar's own height does the work; opacity follows. */
.signal-drawer {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows var(--dur-base) var(--ease-out), opacity var(--dur-base) var(--ease-out);
}

.signal-open .signal-drawer {
  grid-template-rows: 1fr;
  opacity: 1;
}

.signal-drawer-inner {
  min-height: 0;
  overflow: hidden;
  margin: 0 var(--space-4);
}

.signal-open .signal-drawer-inner {
  padding: var(--space-4) 0 var(--space-3);
  border-bottom: 1px solid var(--border-subtle);
}

/* LEFT */
.song-info {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.art {
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: var(--radius-md);
  line-height: 0;
}

.song-details {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 0 1 auto;
}

.song-title {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-base);
  font-weight: 600;
  color: var(--text-primary);
}

.artist-name {
  display: block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0;
  background: none;
  border: none;
  text-align: left;
  font: inherit;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.artist-link {
  padding: 0;
  background: none;
  border: none;
  font: inherit;
  color: inherit;
}

.artist-name.link,
.artist-link {
  cursor: pointer;
}

.artist-name.link:hover,
.artist-link:hover {
  color: var(--text-primary);
  text-decoration: underline;
}

.artist-name.link:focus-visible,
.artist-link:focus-visible {
  outline: 2px solid var(--focus-ring, var(--accent));
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.problem {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  margin: 0;
  font-size: var(--font-size-xs);
  line-height: 1.3;
  color: var(--danger);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* CENTER */
.transport {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
}

.controls {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

/* RIGHT */
.right-section {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-3);
  min-width: 0;
}

.track-utils {
  display: flex;
  align-items: center;
}

.right-section .signal-wrap {
  margin-right: var(--space-1);
  white-space: nowrap;
}

/* 36px round targets */
.icon-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  min-height: 36px;
  padding: 0;
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out);
}

.icon-btn:hover:not(:disabled) {
  color: var(--text-primary);
  background: var(--surface-2);
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.icon-btn:focus-visible {
  outline: 2px solid var(--focus-ring, var(--accent));
  outline-offset: 1px;
}

/* On/off state: colour plus a dot, so it survives a monochrome theme */
.icon-btn.active,
.icon-btn.like-btn.is-liked {
  color: var(--accent);
}

.icon-btn.active::after {
  content: "";
  position: absolute;
  bottom: 2px;
  left: 50%;
  width: 4px;
  height: 4px;
  margin-left: -2px;
  border-radius: 50%;
  background: currentColor;
}

.play-btn {
  min-width: 40px;
  min-height: 40px;
  width: 40px;
  height: 40px;
  background: var(--text-primary);
  color: var(--surface-0);
}

.play-btn:hover:not(:disabled) {
  background: var(--text-primary);
  color: var(--surface-0);
  transform: scale(1.04);
}

.play-btn:disabled {
  opacity: 0.35;
}

.spinner {
  width: 18px;
  height: 18px;
  border: 2px solid color-mix(in srgb, var(--surface-0) 30%, transparent);
  border-top-color: var(--surface-0);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* overflow menu */
.more-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
  min-width: 200px;
}

.more-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: 40px;
  padding: 0 var(--space-3);
  background: none;
  border: none;
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.more-item:hover,
.more-item:focus-visible {
  background: var(--surface-2);
  outline: none;
}

/* volume: a taller hit area around a 4px track, with a numeric readout */
.volume {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

.volume-slider {
  -webkit-appearance: none;
  appearance: none;
  width: clamp(64px, 6cqw, 104px);
  height: 24px;
  margin: 0;
  background: transparent;
  cursor: pointer;
}

.volume-slider::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: var(--radius-full);
  background: linear-gradient(to right, var(--accent) var(--range-progress, 0%), var(--border-strong) var(--range-progress, 0%));
}

.volume-slider::-moz-range-track {
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--border-strong);
}

.volume-slider::-moz-range-progress {
  height: 4px;
  border-radius: var(--radius-full);
  background: var(--accent);
}

.volume-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border-radius: 50%;
  background: var(--text-primary);
  border: none;
}

.volume-slider::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--text-primary);
  border: none;
}

.volume-slider:focus-visible {
  outline: 2px solid var(--focus-ring, var(--accent));
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.volume-readout {
  min-width: 2.2ch;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

/* narrow windows: drop the least critical controls first instead of clipping */
/* compact volume: a vertical slider in a popup (see `compact` in the script) */
.volume-pop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
}

.volume-slider.vertical {
  writing-mode: vertical-lr;
  direction: rtl; /* min at the bottom */
  width: 24px;
  height: 120px;
}

.volume-slider.vertical::-webkit-slider-runnable-track {
  width: 4px;
  height: auto;
  background: linear-gradient(to top, var(--accent) var(--range-progress, 0%), var(--border-strong) var(--range-progress, 0%));
}

.volume-slider.vertical::-webkit-slider-thumb {
  margin-top: 0;
  margin-left: -4px;
}

@container (max-width: 820px) {
  .player-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 300px) auto;
    gap: var(--space-2);
    padding: 0 var(--space-3);
  }
  .queue-btn,
  .lyrics-btn,
  .toggle-shuffle,
  .toggle-repeat {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .signal-drawer { transition: none; }
  .spinner { animation: none; }
  .progress-fill,
  .waveform-played,
  .waveform-played svg,
  .playhead { transition: none; }
}
:root[data-motion="reduced"] .spinner { animation: none; }
:root[data-motion="reduced"] .signal-drawer { transition: none; }
:root[data-motion="reduced"] .progress-fill,
:root[data-motion="reduced"] .waveform-played,
:root[data-motion="reduced"] .waveform-played svg,
:root[data-motion="reduced"] .playhead { transition: none; }
</style>
