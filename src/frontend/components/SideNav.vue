<template>
  <aside class="side-nav" :class="expanded ? 'expanded' : 'rail'">
    <nav ref="navEl" class="primary-nav">
      <span class="active-indicator" :style="indicatorStyle" aria-hidden="true"></span>
      <router-link
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="nav-item"
        :class="{ active: isActive(item.to) }"
        :title="t(item.labelKey)"
        :aria-label="t(item.labelKey)"
      >
        <component :is="item.icon" class="nav-icon" :size="20" />
        <span class="nav-label">{{ t(item.labelKey) }}</span>
        <span class="nav-label-short" aria-hidden="true">{{ t(item.shortKey || item.labelKey) }}</span>
      </router-link>
    </nav>

    <div class="library-pane">
      <div class="library-head">
        <span v-if="expanded" class="library-title t-caption">{{ t("nav.yourLibrary") }}</span>
        <button
          class="collapse-toggle"
          :title="expanded ? t('nav.collapse') : t('nav.expand')"
          :aria-label="expanded ? t('nav.collapse') : t('nav.expand')"
          @click="layout.toggleSidebar()"
        >
          <component :is="expanded ? PanelLeftClose : PanelLeftOpen" :size="18" />
        </button>
      </div>

      <div v-if="expanded" class="library-filters">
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
          <div class="playlist-thumb playlist-thumb-liked"><Heart :size="12" fill="currentColor" /></div>
          <span class="playlist-name">{{ t("liked.title") }}</span>
        </router-link>

        <router-link
          v-for="p in playlists"
          :key="p.id"
          :to="`/playlists/${p.id}`"
          class="playlist-item"
          :title="p.name"
        >
          <img v-if="p.coverUrl" :src="thumbUrl(p.coverUrl, 96)" class="playlist-thumb" draggable="false" @error="onThumbError" />
          <div v-else class="playlist-thumb playlist-thumb-default">
            <Music :size="12" />
          </div>
          <span class="playlist-name">{{ p.name }}</span>
        </router-link>

        <p v-if="expanded && !playlists.length" class="empty-hint">{{ t("labels.noPlaylists") }}</p>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue"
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
  PanelLeftClose,
  PanelLeftOpen,
} from "@lucide/vue"
import { usePlaylistsStore } from "../store/playlists.js"
import { useLayoutStore } from "../store/layout.js"
import Chip from "./ui/Chip.vue"
import { thumbUrl, onThumbError } from "../utils/thumbUrl.js"

const { t } = useI18n()
const route = useRoute()
const layout = useLayoutStore()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)

const expanded = computed(() => layout.sidebarExpanded)
const filter = ref("all") // "all" | "playlists"

const items = [
  { to: "/", labelKey: "nav.home", icon: Home },
  { to: "/songs", labelKey: "nav.allSongs", icon: Music },
  { to: "/artists", labelKey: "nav.artists", icon: User },
  { to: "/library", labelKey: "nav.library", icon: Library },
  { to: "/media", labelKey: "nav.media", shortKey: "nav.mediaShort", icon: FolderCog },
  { to: "/playlists", labelKey: "nav.playlists", icon: ListMusic },
]

function isActive(to) {
  return to === "/" ? route.path === "/" : route.path === to || route.path.startsWith(`${to}/`)
}

// Sliding active indicator: measured from the active link, moved with transform.
const navEl = ref(null)
const metrics = ref({ y: 0, h: 0, visible: false })

function measure() {
  const el = navEl.value?.querySelector(".nav-item.active")
  metrics.value = el
    ? { y: el.offsetTop, h: el.offsetHeight, visible: true }
    : { y: 0, h: 0, visible: false }
}

const indicatorStyle = computed(() => ({
  height: `${metrics.value.h}px`,
  transform: `translateY(${metrics.value.y}px)`,
  opacity: metrics.value.visible ? 1 : 0,
}))

onMounted(() => {
  playlistsStore.loadPlaylists()
  measure()
})
watch(
  () => [route.path, expanded.value],
  () => nextTick(measure)
)
</script>

<style scoped>
/* Two floating cards (navigation, library) stacked on the canvas. */
.side-nav {
  width: var(--sidebar-w, 248px);
  min-width: 0;
  color: var(--text-primary);
  display: flex;
  flex-direction: column;
  gap: var(--gutter);
  overflow: hidden;
}

.primary-nav,
.library-pane {
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-1) 86%, transparent);
}

.primary-nav {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--space-2);
  flex: none;
}

/* Sliding highlight: soft accent wash with a bright bar on its leading edge */
.active-indicator {
  position: absolute;
  left: var(--space-2);
  top: 0; /* item.offsetTop already includes the nav padding */
  width: calc(100% - var(--space-4));
  border-radius: var(--radius-md);
  background: linear-gradient(90deg, var(--accent-soft), transparent 90%);
  pointer-events: none;
  transition: transform var(--dur-base) var(--ease-spring),
    height var(--dur-base) var(--ease-spring),
    opacity var(--dur-fast) var(--ease-out);
}

.active-indicator::before {
  content: "";
  position: absolute;
  left: 0;
  top: 22%;
  bottom: 22%;
  width: 3px;
  border-radius: 0 3px 3px 0;
  background: var(--accent);
  box-shadow: 0 0 12px var(--accent);
}

.nav-item {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  text-decoration: none;
  color: var(--text-secondary);
  font-weight: 500;
  white-space: nowrap;
  transition: color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.nav-item:hover {
  color: var(--text-primary);
}

.nav-item:active {
  transform: scale(0.97);
}

.nav-item.active {
  color: var(--text-primary);
  font-weight: 600;
}

.nav-item.active .nav-icon {
  color: var(--accent);
}

.nav-icon {
  flex-shrink: 0;
}

.nav-label-short {
  display: none;
}

/* Rail: icon with a tiny caption underneath */
.rail .nav-item {
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 10px 0 8px;
}

.rail .nav-label {
  display: none;
}

.rail .nav-label-short {
  display: block;
  max-width: 100%;
  font-size: 10px;
  letter-spacing: 0.02em;
  overflow: hidden;
  text-overflow: ellipsis;
}

.library-pane {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  flex: 1;
  padding: var(--space-3) var(--space-2);
}

.library-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--space-2);
}

.rail .library-head {
  justify-content: center;
  padding: 0;
}

.library-title {
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.collapse-toggle {
  display: flex;
  padding: 6px;
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}

.collapse-toggle:hover {
  background: var(--accent-soft);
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
  overflow-y: auto;
  overscroll-behavior: contain;
  min-height: 0;
}

.playlist-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: var(--radius-md);
  text-decoration: none;
  color: var(--text-primary);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.rail .playlist-item {
  justify-content: center;
  padding: 6px 0;
}

.playlist-item:hover {
  background: var(--surface-2);
}

.playlist-item.router-link-active {
  background: var(--accent-soft);
  font-weight: 600;
}

.playlist-thumb {
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm);
  object-fit: cover;
  flex-shrink: 0;
}

.playlist-thumb-default,
.playlist-thumb-liked {
  background: var(--surface-3);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
}

.playlist-thumb-liked {
  background: linear-gradient(135deg, var(--accent), var(--accent-hover));
  color: var(--accent-contrast);
}

.playlist-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-sm);
}

.rail .playlist-name {
  display: none;
}

.empty-hint {
  padding: 6px 10px;
  color: var(--text-tertiary);
  font-size: var(--font-size-xs);
  margin: 0;
}
</style>
