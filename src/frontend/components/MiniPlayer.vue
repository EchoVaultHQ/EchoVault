<template>
  <transition name="fade-slide">
    <MiniPlayerView v-if="isMiniPlayerActive" />
  </transition>
</template>

<script setup>
import { onMounted, onUnmounted } from "vue"
import { isMiniPlayerActive, enterMiniPlayer, exitMiniPlayer } from "../utils/miniPlayerState.js"
import MiniPlayerView from "./MiniPlayerView.vue"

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
})

onUnmounted(() => {
  window.removeEventListener("resize", checkWindowSize)
})
</script>

<style scoped>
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
