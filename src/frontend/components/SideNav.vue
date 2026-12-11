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
  { to: "/media", labelKey: "nav.media", icon: FolderCog },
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
.side-nav {
  width: var(--sidebar-w, 248px);
  min-width: 0;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  color: var(--text-primary);
  border-right: 1px solid var(--border-subtle);
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  overflow: hidden;
}

.primary-nav {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.active-indicator {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  pointer-events: none;
  transition: transform var(--dur-base) var(--ease-spring),
    height var(--dur-base) var(--ease-spring),
    opacity var(--dur-fast) var(--ease-out);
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
  color: var(--accent);
  font-weight: 600;
}

.nav-icon {
  flex-shrink: 0;
}

.rail .nav-item {
  justify-content: center;
  padding: 10px 0;
}

.rail .nav-label {
  display: none;
}

.library-pane {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  flex: 1;
  border-top: 1px solid var(--border-subtle);
  padding-top: var(--space-3);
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
  background: var(--accent-soft);
}

.playlist-item.router-link-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.playlist-thumb {
  width: 32px;
  height: 32px;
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
