<template>
  <aside class="side-nav">
    <nav ref="navEl" class="rail" :aria-label="t('nav.mainNav')">
      <span class="active-indicator" :style="indicatorStyle" aria-hidden="true"></span>

      <router-link
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="nav-item"
        :class="{ active: isActive(item.to) }"
        :aria-label="t(item.labelKey)"
      >
        <component :is="item.icon" class="nav-icon" :size="20" />
        <span class="tip" aria-hidden="true">{{ t(item.labelKey) }}</span>
      </router-link>

      <span class="rail-divider" aria-hidden="true"></span>

      <button
        type="button"
        class="library-toggle"
        :class="{ open: layout.libraryOpen }"
        :aria-label="t('nav.yourLibrary')"
        :aria-expanded="layout.libraryOpen ? 'true' : 'false'"
        @click="layout.toggleLibrary()"
      >
        <ListMusic class="nav-icon" :size="20" />
        <span class="tip" aria-hidden="true">{{ t("nav.yourLibrary") }}</span>
      </button>
    </nav>

    <transition name="flyout">
      <section v-if="layout.libraryOpen" class="library-flyout" :aria-label="t('nav.yourLibrary')">
        <header class="flyout-head">
          <h2 class="flyout-title">{{ t("nav.yourLibrary") }}</h2>
          <router-link to="/playlists" class="browse-all" :title="t('nav.browseAll')" :aria-label="t('nav.browseAll')">
            <ArrowUpRight :size="16" />
          </router-link>
        </header>

        <div class="library-filters">
          <Chip :selected="filter === 'all'" @click="filter = 'all'">{{ t("nav.filter.all") }}</Chip>
          <Chip :selected="filter === 'playlists'" @click="filter = 'playlists'">
            {{ t("nav.filter.playlists") }}
          </Chip>
        </div>

        <div class="playlist-list">
          <router-link
            v-if="filter === 'all'"
            to="/playlists/liked"
            class="playlist-item"
            :title="t('liked.title')"
          >
            <div class="playlist-thumb playlist-thumb-liked"><Heart :size="14" fill="currentColor" /></div>
            <div class="playlist-text">
              <span class="playlist-name">{{ t("liked.title") }}</span>
            </div>
          </router-link>

          <router-link
            v-for="p in playlists"
            :key="p.id"
            :to="`/playlists/${p.id}`"
            class="playlist-item"
            :title="p.name"
          >
            <Cover v-if="p.coverUrl" class="playlist-thumb" :src="p.coverUrl" :size="40" radius="sm" :thumb-width="96" />
            <div v-else class="playlist-thumb playlist-thumb-default">
              <Music :size="14" />
            </div>
            <div class="playlist-text">
              <span class="playlist-name">{{ p.name }}</span>
              <span v-if="p.track_count != null" class="playlist-meta t-mono">
                {{ p.track_count }} {{ t("playlist.tracks") }}
              </span>
            </div>
          </router-link>

          <p v-if="!playlists.length" class="empty-hint">{{ t("labels.noPlaylists") }}</p>
        </div>
      </section>
    </transition>
  </aside>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { storeToRefs } from "pinia"
import { useI18n } from "vue-i18n"
import { useRoute } from "vue-router"
import {
  Home,
  Music,
  User,
  Library,
  ListMusic,
  FolderCog,
  Heart,
  ArrowUpRight,
} from "@lucide/vue"
import { usePlaylistsStore } from "../store/playlists.js"
import { useLayoutStore } from "../store/layout.js"
import Chip from "./ui/Chip.vue"
import Cover from "./ui/Cover.vue"

const { t } = useI18n()
const route = useRoute()
const layout = useLayoutStore()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)

const filter = ref("all") // "all" | "playlists"

const items = [
  { to: "/", labelKey: "nav.home", icon: Home },
  { to: "/songs", labelKey: "nav.allSongs", icon: Music },
  { to: "/artists", labelKey: "nav.artists", icon: User },
  { to: "/library", labelKey: "nav.library", icon: Library },
  { to: "/media", labelKey: "nav.media", icon: FolderCog },
]

function isActive(to) {
  return to === "/" ? route.path === "/" : route.path === to || route.path.startsWith(`${to}/`)
}

// Sliding active indicator: measured from the active link, moved with transform.
const navEl = ref(null)
const metrics = ref({ x: 0, y: 0, w: 0, h: 0, visible: false })

function measure() {
  const el = navEl.value?.querySelector(".nav-item.active")
  metrics.value = el
    ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, visible: true }
    : { x: 0, y: 0, w: 0, h: 0, visible: false }
}

const indicatorStyle = computed(() => ({
  width: `${metrics.value.w}px`,
  height: `${metrics.value.h}px`,
  transform: `translate(${metrics.value.x}px, ${metrics.value.y}px)`,
  opacity: metrics.value.visible ? 1 : 0,
}))

// The flyout is an overlay: Escape, a click outside the sidebar, or navigating closes it.
function onKeydown(e) {
  if (e.key === "Escape" && layout.libraryOpen) layout.closeLibrary()
}
function onPointerDown(e) {
  if (layout.libraryOpen && !e.target.closest?.(".side-nav")) layout.closeLibrary()
}

onMounted(() => {
  playlistsStore.loadPlaylists()
  measure()
  document.addEventListener("keydown", onKeydown)
  document.addEventListener("mousedown", onPointerDown)
})
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown)
  document.removeEventListener("mousedown", onPointerDown)
})
watch(
  () => route.path,
  () => {
    layout.closeLibrary()
    nextTick(measure)
  }
)
</script>

<style scoped>
/* Option "Spine": a slim rounded rail that never changes width, plus a library
   flyout that floats over the content card instead of taking layout space. */
.side-nav {
  position: relative;
  width: var(--sidebar-w, 64px);
  color: var(--text-primary);
}

.rail {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: var(--space-3) 0;
  border: 1px solid var(--border-subtle);
  border-radius: calc(var(--sidebar-w, 64px) / 2);
  background: color-mix(in srgb, var(--surface-1) 86%, transparent);
  box-shadow: 0 12px 32px -16px rgba(0, 0, 0, 0.8);
}

/* Sliding pill behind the active icon: a raised chip with a small accent tick */
.active-indicator {
  position: absolute;
  left: 0;
  top: 0;
  border-radius: var(--radius-full);
  background: var(--surface-3);
  box-shadow: var(--shadow-raised);
  pointer-events: none;
  transition: transform var(--dur-base) var(--ease-spring), opacity var(--dur-fast) var(--ease-out);
}

.active-indicator::before {
  content: "";
  position: absolute;
  left: -9px;
  top: 50%;
  width: 3px;
  height: 18px;
  border-radius: 3px;
  background: var(--accent);
  transform: translateY(-50%);
}

.nav-item,
.library-toggle {
  position: relative;
  z-index: 1;
  width: 42px;
  height: 42px;
  flex: none;
  display: grid;
  place-items: center;
  border: none;
  border-radius: var(--radius-full);
  background: none;
  color: var(--text-secondary);
  text-decoration: none;
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.nav-item:hover,
.library-toggle:hover {
  color: var(--text-primary);
  background: var(--surface-3);
}

.nav-item:active,
.library-toggle:active {
  transform: scale(0.93);
}

.nav-item:focus-visible,
.library-toggle:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.nav-item.active {
  color: var(--text-primary);
  background: transparent; /* the pill is the background */
}

.library-toggle.open {
  color: var(--text-primary);
  background: var(--surface-3);
  box-shadow: var(--shadow-raised);
}

/* Tooltip: appears beside the icon on hover/focus */
.tip {
  position: absolute;
  left: calc(100% + 12px);
  top: 50%;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  box-shadow: var(--shadow-float);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: lowercase;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transform: translate(-4px, -50%);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out);
}

.nav-item:hover .tip,
.nav-item:focus-visible .tip,
.library-toggle:hover .tip,
.library-toggle:focus-visible .tip {
  opacity: 1;
  transform: translate(0, -50%);
}

.library-toggle.open .tip {
  display: none; /* the open flyout already names itself */
}

.rail-divider {
  width: 22px;
  height: 1px;
  margin: 4px 0;
  background: var(--border-strong);
}

/* Library flyout */
.library-flyout {
  position: absolute;
  top: 0;
  bottom: 0;
  left: calc(100% + var(--gutter));
  width: 288px;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-2) var(--space-2);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-2) 92%, transparent);
  -webkit-backdrop-filter: blur(20px) saturate(1.2);
  backdrop-filter: blur(20px) saturate(1.2);
  box-shadow: var(--shadow-float);
  z-index: 30;
}

.flyout-enter-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-slow) var(--ease-out);
}

.flyout-leave-active {
  transition: opacity var(--dur-fast) var(--ease-in-out), transform var(--dur-base) var(--ease-in-out);
}

.flyout-enter-from,
.flyout-leave-to {
  opacity: 0;
  transform: translateX(-16px) scale(0.98);
  transform-origin: left center;
}

/* playlist rows cascade in as the flyout opens */
.flyout-enter-active .playlist-item {
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}
.flyout-enter-active .playlist-item:nth-child(2) { animation-delay: 30ms; }
.flyout-enter-active .playlist-item:nth-child(3) { animation-delay: 60ms; }
.flyout-enter-active .playlist-item:nth-child(4) { animation-delay: 90ms; }
.flyout-enter-active .playlist-item:nth-child(n + 5) { animation-delay: 120ms; }

.flyout-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--space-2);
}

.flyout-title {
  margin: 0;
  font-family: var(--font-mono);
  font-weight: 500;
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  text-transform: lowercase;
  color: var(--text-secondary);
}

.browse-all {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  transition: background-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.browse-all:hover {
  background: var(--surface-3);
  color: var(--text-primary);
}

.library-filters {
  display: flex;
  gap: var(--space-2);
  padding: 0 var(--space-2);
}

.playlist-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.playlist-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 8px;
  border-radius: var(--radius-md);
  text-decoration: none;
  color: var(--text-primary);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.playlist-item:hover {
  background: var(--surface-3);
}

.playlist-item.router-link-active {
  background: var(--surface-3);
  box-shadow: inset 2px 0 0 var(--accent);
}

.playlist-thumb {
  flex-shrink: 0;
}

.playlist-thumb-default,
.playlist-thumb-liked {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-sm);
  background: var(--surface-3);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
}

.playlist-thumb-liked {
  background: linear-gradient(135deg, #ff7a93 0%, #b8326f 100%);
  color: #fff;
}

.playlist-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.playlist-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-sm);
  font-weight: 500;
}

.playlist-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

.empty-hint {
  padding: 6px 10px;
  color: var(--text-tertiary);
  font-size: var(--font-size-xs);
  margin: 0;
}

@media (prefers-reduced-motion: reduce) {
  .flyout-enter-active,
  .flyout-leave-active {
    transition: none;
  }
}
</style>
