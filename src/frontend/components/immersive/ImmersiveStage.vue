<template>
  <div class="stage" aria-hidden="true">
    <template v-if="!cover">
      <div class="stage-field"></div>
      <ShaderBackground class="stage-shader" variant="aurora" color-var="--album-accent" :intensity="0.6" :fade="false" />
    </template>
    <img
      v-else
      :key="cover"
      :src="cover"
      alt=""
      class="stage-still anim-fade"
      :class="{ drift: !reduced, paused: !player.isPlaying }"
    />
    <video
      v-if="videoUrl"
      ref="videoEl"
      :key="videoUrl"
      :src="videoUrl"
      crossorigin="anonymous"
      class="stage-video"
      :class="{ ready }"
      muted
      loop
      playsinline
      @playing="ready = true"
      @error="videoUrl = null"
    ></video>
    <div class="stage-scrim"></div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue"
import { usePlayerStore } from "../../store/player.js"
import { isMotionArtEnabled } from "../../utils/motionArtPref.js"
import ShaderBackground from "../ui/ShaderBackground.vue"

const player = usePlayerStore()
const cover = computed(() => player.currentTrack?.coverDataUrl || null)
const reduced =
  document.documentElement.dataset.motion === "reduced" ||
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)

const videoEl = ref(null)
const videoUrl = ref(null)
const ready = ref(false)
let request = 0
let shownAlbum = null

async function loadMotionArt(track) {
  // Motion art belongs to the album: the next song on it keeps the loop running.
  const album = track?.album ? JSON.stringify([track.source, track.album, track.artist]) : null
  if (album && album === shownAlbum && videoUrl.value) return
  shownAlbum = album
  const mine = ++request
  videoUrl.value = null
  ready.value = false
  if (!track || reduced || !isMotionArtEnabled()) return
  const catalogId = track.source === "apple" ? track.catalog_id || track.apple_id : undefined
  if (!catalogId && !(track.album && track.artist)) return
  let art = null
  try {
    art = await window.api.apple.motionArt({ catalogId, album: track.album, artist: track.artist })
  } catch (err) {
    window.api.warn?.(`immersive :: motion art failed: ${err?.message || err}`)
  }
  if (mine !== request || !art?.video) return
  videoUrl.value = art.video
  await nextTick()
  syncPlayback()
}

function syncPlayback() {
  const video = videoEl.value
  if (!video) return
  if (player.isPlaying && !document.hidden) video.play()?.catch(() => {})
  else video.pause()
}

watch(() => player.currentTrack?.file_path, () => loadMotionArt(player.currentTrack), { immediate: true })
watch(() => player.isPlaying, syncPlayback)
onMounted(() => document.addEventListener("visibilitychange", syncPlayback))
onUnmounted(() => {
  request++
  document.removeEventListener("visibilitychange", syncPlayback)
})
</script>

<style scoped>
/* The artwork is the screen. It is always dark under the text, so anything
   drawn over it uses fixed light values rather than theme tokens. */
.stage {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #000;
}

.stage-still,
.stage-video,
.stage-field,
.stage-shader,
.stage-scrim {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.stage-still,
.stage-video {
  object-fit: cover;
}

.stage-still.drift {
  animation: drift 40s var(--ease-in-out) infinite alternate;
}

.stage-still.paused {
  animation-play-state: paused;
}

@keyframes drift {
  from {
    transform: scale(1.02);
  }
  to {
    transform: scale(1.14) translate3d(-2%, -3%, 0);
  }
}

:global(:root[data-motion="reduced"] .stage-still.drift) {
  animation: none;
}

.stage-video {
  opacity: 0;
  transition: opacity var(--dur-hero) var(--ease-out);
}

.stage-video.ready {
  opacity: 1;
}

.stage-field {
  background: color-mix(in srgb, var(--album-accent, #555) 28%, #000);
}

.stage-shader {
  mix-blend-mode: screen;
}

/* Bottom-weighted, with a second wash from the left where the lyrics sit:
   white text must hold on a white cover. */
.stage-scrim {
  background:
    linear-gradient(to top, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.74) 26%, rgba(0, 0, 0, 0.4) 55%, rgba(0, 0, 0, 0.08) 78%, rgba(0, 0, 0, 0.36) 100%),
    linear-gradient(to right, rgba(0, 0, 0, 0.5) 0%, rgba(0, 0, 0, 0.22) 50%, transparent 75%);
}
</style>
