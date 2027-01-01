<template>
  <div id="app" :class="{ 'immersive-active': isImmersiveMode }">
    <TopBar v-if="!isImmersiveMode" />

    <div class="main-layout" :style="shellVars">
      <AmbientBackground />
      <SideNav />
      <main class="content-area">
        <SourceTabs v-if="onSource" />
        <router-view v-slot="{ Component }">
          <Transition name="route" mode="out-in">
            <KeepAlive include="AppleMusicView,SearchResults">
              <component :is="Component" :key="libraryKey" />
            </KeepAlive>
          </Transition>
        </router-view>
      </main>
      <RightPanel />
    </div>

    <PlayerBar
      @toggle-queue="toggleQueue"
      @toggle-immersive-mode="toggleImmersiveMode"
      @open-equalizer="openEqualizer"
      v-if="!isImmersiveMode"
    />
    <ImmersiveMode
      v-if="isImmersiveMode && !isMiniPlayerActive"
      @close-immersive-mode="toggleImmersiveMode"
    />
    <MiniPlayer />
    <Toast />
    <PlaylistPicker />
    <TransferReport />
    <ContextMenu />
    <UpdateBanner />
    <OnboardingTour />
  </div>
</template>

<script setup>
import { rememberScroll } from "./utils/scrollMemory.js"
import { bindFileDrop } from "./utils/fileDrop.js"
import { bindOpenedFiles } from "./utils/openedFiles.js"
import { bindMediaSession } from "./utils/mediaSession.js"
import { restoreSession, saveSession } from "./utils/session.js"
import { ref, computed, watch, onMounted, onUnmounted } from "vue"
import { useRouter, useRoute } from "vue-router"
import { useI18n } from "vue-i18n"
import TopBar from "./components/TopBar.vue"
import SideNav from "./components/SideNav.vue"
import SourceTabs from "./components/SourceTabs.vue"
import PlayerBar from "./components/PlayerBar.vue"
import RightPanel from "./components/RightPanel.vue"
import AmbientBackground from "./components/AmbientBackground.vue"
import ContextMenu from "./components/ContextMenu.vue"
import Toast from "./components/Toast.vue"
import PlaylistPicker from "./components/PlaylistPicker.vue"
import TransferReport from "./components/TransferReport.vue"
import MiniPlayer from "./components/MiniPlayer.vue"
import { isMiniPlayerActive } from "./utils/miniPlayerState.js"
import ImmersiveMode from "./components/ImmersiveMode.vue"
import UpdateBanner from "./components/UpdateBanner.vue"
import OnboardingTour from "./components/OnboardingTour.vue"
import { useTourStore } from "./store/tour.js"
import { useUpdateStore } from "./store/update.js"
import { usePlayerStore } from "./store/player.js"
import { useShortcutsStore } from "./store/shortcuts.js"
import { useProfileStore } from "./store/profile.js"
import { useAccentStore } from "./store/accent.js"
import { useEnhanceQueueStore } from "./store/enhanceQueue.js"
import { useLayoutStore } from "./store/layout.js"
import { useDynamicColorStore } from "./store/dynamicColor.js"
import { normalizeKeyEvent, isEditableTarget } from "./utils/keyCombo.js"

const { t } = useI18n()
const updateStore = useUpdateStore()
const playerStore = usePlayerStore()
const shortcutsStore = useShortcutsStore()
const profileStore = useProfileStore()
const layout = useLayoutStore()
// Instantiated for its side effect: applies the saved accent color to the DOM
// on startup, instead of only when the Appearance settings page is opened.
useAccentStore()
// Same idea: publishes --album-* colours from the playing cover.
useDynamicColorStore()
const router = useRouter()
const route = useRoute()
const onSource = computed(() => /^\/(source\/|youtube$|apple$)/.test(route.path))
// Screens that list tracks remount (and so refetch) when files change on disk.
const libraryVersion = ref(0)
const libraryKey = computed(() =>
  /^\/($|songs|library|artists|playlists)/.test(route.path) ? libraryVersion.value : undefined
)
let unsubscribeLibrary = null
let unsubscribeUpdate = null
let unsubscribeTrayControl = null
let tourTimer = null

function handleGlobalKeydown(e) {
  if (e.defaultPrevented || isEditableTarget(e.target)) return
  const combo = normalizeKeyEvent(e)
  if (!combo) return
  const action = shortcutsStore.actionForCombo(combo)
  if (!action) return
  e.preventDefault()

  switch (action) {
    case "playPause":
      playerStore.togglePlay()
      break
    case "nextTrack":
      playerStore.playNext()
      break
    case "previousTrack":
      playerStore.playPrevious()
      break
    case "seekForward":
      playerStore.seekTo(playerStore.getLiveTime() + 5)
      break
    case "seekBackward":
      playerStore.seekTo(playerStore.getLiveTime() - 5)
      break
    case "volumeUp":
      playerStore.setVolume(playerStore.volume + 0.1)
      break
    case "volumeDown":
      playerStore.setVolume(playerStore.volume - 0.1)
      break
    case "muteToggle":
      playerStore.toggleMute()
      break
    case "shuffleToggle":
      playerStore.toggleShuffle()
      break
    case "repeatCycle":
      playerStore.toggleRepeat()
      break
    case "focusSearch":
      document.getElementById("global-search-input")?.focus()
      break
    case "goToLibrary":
      router.push("/library")
      break
    case "goToHome":
      router.push("/")
      break
    case "goToSongs":
      router.push("/songs")
      break
    case "goToArtists":
      router.push("/artists")
      break
    case "goToPlaylists":
      router.push("/playlists")
      break
  }
}

// Lets the main process keep the computer awake while something plays.
watch(() => playerStore.isPlaying, (playing) => window.api.setPlaying?.(playing))

let unbindMediaSession = null
let stopScrollMemory = null
let unbindFileDrop = null
let unbindOpenedFiles = null
let sessionTimer = null
const persistSession = () => saveSession(playerStore)

onMounted(() => {
  profileStore.load()
  useEnhanceQueueStore().init()
  playerStore.initPlaybackEngine()
  unbindMediaSession = bindMediaSession(playerStore)
  stopScrollMemory = rememberScroll(router)
  unbindFileDrop = bindFileDrop({ player: playerStore, route, notify: (key) => window.api.showToast?.(t(key), "info") })
  restoreSession(playerStore)
  unbindOpenedFiles = bindOpenedFiles(playerStore) // after the restore, so an opened file wins
  sessionTimer = setInterval(persistSession, 5000)
  window.addEventListener("beforeunload", persistSession)
  unsubscribeUpdate = window.api.onUpdateAvailable((data) => updateStore.setResult(data))
  unsubscribeTrayControl = window.api.onTrayControl((action) => {
    if (action === "toggle-play") playerStore.togglePlay()
    else if (action === "next") playerStore.playNext()
    else if (action === "previous") playerStore.playPrevious()
    else if (action === "toggle-shuffle") playerStore.toggleShuffle()
    else if (action === "toggle-repeat") playerStore.toggleRepeat()
    else if (action === "open-settings") router.push("/settings")
    else if (action === "volume-up") playerStore.setVolume(playerStore.volume + 0.1)
    else if (action === "volume-down") playerStore.setVolume(playerStore.volume - 0.1)
  })
  unsubscribeLibrary = window.api.onLibraryChanged?.(() => libraryVersion.value++)
  window.addEventListener("keydown", handleGlobalKeydown)
  // First launch only: let the shell settle, then offer the walkthrough.
  tourTimer = setTimeout(() => useTourStore().maybeAutoStart(), 800)
})

onUnmounted(() => {
  if (unsubscribeUpdate) unsubscribeUpdate()
  if (unsubscribeTrayControl) unsubscribeTrayControl()
  unsubscribeLibrary?.()
  clearTimeout(tourTimer)
  unbindMediaSession?.()
  stopScrollMemory?.()
  unbindFileDrop?.()
  unbindOpenedFiles?.()
  clearInterval(sessionTimer)
  window.removeEventListener("beforeunload", persistSession)
  window.removeEventListener("keydown", handleGlobalKeydown)
})

const isImmersiveMode = ref(false)

// Column widths for the grid shell; the grid animates between them.
const shellVars = computed(() => ({
  "--sidebar-w": "64px",
  "--panel-w": layout.panel ? "380px" : "0px",
  "--panel-gap": layout.panel ? "8px" : "0px",
}))

const toggleQueue = () => {
  layout.togglePanel("queue")
}

const openEqualizer = () => {
  router.push({ path: "/settings", query: { tab: "playback" } })
}

const toggleImmersiveMode = () => {
  isImmersiveMode.value = !isImmersiveMode.value
  if (isImmersiveMode.value) {
    window.api.setImmersiveMode()
  } else {
    window.api.resetImmersiveMode()
  }
}
</script>

<style>
/* Global shell: top bar, grid (sidebar | content | right panel), player bar */

/* Main layout wrapper (between top bar and player bar) */
.main-layout {
  position: relative;
  display: grid;
  /* Cards float on the --surface-0 canvas; gutters live in the tracks so the
     column animation moves them with the cards. */
  grid-template-columns:
    calc(var(--sidebar-w, 64px) + var(--gutter))
    minmax(0, 1fr)
    calc(var(--panel-w, 0px) + var(--panel-gap, 0px));
  flex: 1;
  min-height: 0;
  background-color: var(--surface-0);
  overflow: hidden;
  transition: grid-template-columns var(--dur-slow) var(--ease-out);
}

/* The three shell cards */
.main-layout > .content-area,
.main-layout > .right-panel {
  position: relative;
  z-index: 1;
  min-width: 0;
  margin-bottom: var(--gutter);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-1) 86%, transparent);
  box-shadow: 0 12px 32px -16px rgba(0, 0, 0, 0.8);
}

/* Clip the right panel to its rounded corners. The content card must NOT be
   overflow:hidden here: it is the app's main scroll container. */
.main-layout > .right-panel {
  overflow: hidden;
}

/* The sidebar is two cards of its own (see SideNav.vue) */
.main-layout > .side-nav {
  position: relative;
  margin: 0 0 var(--gutter) var(--gutter);
}

.main-layout > .right-panel {
  margin-right: var(--gutter);
}

/* Content area: the page scroll container */
.content-area {
  padding: var(--space-5);
  overflow-x: hidden;
  overflow-y: auto;
  color: var(--text-primary);
  margin-left: var(--gutter);
  margin-right: var(--gutter);
}

#app.immersive-active .main-layout {
  /* Collapse the main layout when immersive is active */
  height: 0;
  flex: 0 0 0;
}

#app.immersive-active .content-area {
  /* Hide content area fully */
  display: none;
}

#app.immersive-active {
  /* Ensures nothing overflows the screen when in immersive mode */
  overflow: hidden;
}

/* Narrow windows: the right panel overlays the content instead of squeezing it */
@media (max-width: 900px) {
  .main-layout {
    grid-template-columns: calc(var(--sidebar-w, 64px) + var(--gutter)) minmax(0, 1fr);
  }

  .main-layout > .right-panel {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 380px;
    box-shadow: var(--elev-3);
    z-index: var(--z-panel);
  }
}
</style>
