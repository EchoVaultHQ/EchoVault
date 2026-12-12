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

      <!-- Library: a scrolling stack of playlist covers (tooltips are fixed-position so the scroller can't clip them) -->
      <div class="library-stack" role="list" :aria-label="t('nav.yourLibrary')" @scroll.passive="hideTip">
        <router-link
          to="/playlists/liked"
          class="lib-item"
          role="listitem"
          :aria-label="t('liked.title')"
          @mouseenter="showTip($event, t('liked.title'))"
          @focus="showTip($event, t('liked.title'))"
          @mouseleave="hideTip"
          @blur="hideTip"
        >
          <span class="lib-cover lib-cover-liked"><Heart :size="16" fill="currentColor" /></span>
        </router-link>

        <router-link
          v-for="p in playlists"
          :key="p.id"
          :to="`/playlists/${p.id}`"
          class="lib-item"
          role="listitem"
          :aria-label="p.name"
          @mouseenter="showTip($event, p.name, trackMeta(p))"
          @focus="showTip($event, p.name, trackMeta(p))"
          @mouseleave="hideTip"
          @blur="hideTip"
        >
          <Cover v-if="p.coverUrl" class="lib-cover" :src="p.coverUrl" :size="40" radius="md" :thumb-width="96" />
          <span v-else class="lib-cover lib-cover-default"><Music :size="16" /></span>
        </router-link>
      </div>

      <router-link
        to="/playlists"
        class="lib-all"
        :aria-label="t('nav.browseAll')"
        @mouseenter="showTip($event, t('nav.browseAll'))"
        @focus="showTip($event, t('nav.browseAll'))"
        @mouseleave="hideTip"
        @blur="hideTip"
      >
        <ListMusic :size="18" />
      </router-link>
    </nav>

    <Transition name="libtip">
      <div v-if="tip" class="lib-tip" :style="{ top: tip.y + 'px', left: tip.x + 'px' }" aria-hidden="true">
        <span class="lib-tip-name">{{ tip.name }}</span>
        <span v-if="tip.meta" class="lib-tip-meta">{{ tip.meta }}</span>
      </div>
    </Transition>
  </aside>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue"
import { storeToRefs } from "pinia"
import { useI18n } from "vue-i18n"
import { useRoute } from "vue-router"
import { Home, Music, User, Library, ListMusic, FolderCog, Heart, Sparkles } from "@lucide/vue"
import { usePlaylistsStore } from "../store/playlists.js"
import Cover from "./ui/Cover.vue"

const { t } = useI18n()
const route = useRoute()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)

const items = [
  { to: "/", labelKey: "nav.home", icon: Home },
  { to: "/songs", labelKey: "nav.allSongs", icon: Music },
  { to: "/artists", labelKey: "nav.artists", icon: User },
  { to: "/library", labelKey: "nav.library", icon: Library },
  { to: "/enhance", labelKey: "nav.enhance", icon: Sparkles },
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

// One shared tooltip for the cover stack, positioned from the hovered item's rect.
const tip = ref(null)

function trackMeta(p) {
  return p.track_count != null ? `${p.track_count} ${t("playlist.tracks")}` : ""
}

function showTip(e, name, meta = "") {
  const r = e.currentTarget.getBoundingClientRect()
  tip.value = { name, meta, x: r.right + 12, y: r.top + r.height / 2 }
}

function hideTip() {
  tip.value = null
}

onMounted(() => {
  playlistsStore.loadPlaylists()
  measure()
})
watch(
  () => route.path,
  () => {
    hideTip()
    nextTick(measure)
  }
)
</script>

<style scoped>
/* A slim rounded rail that never changes width. Top: page links. Below the divider:
   a scrolling stack of playlist covers (Discord style) with a pinned "all playlists" link. */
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

/* Sliding chip behind the active icon, with a small accent tick */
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

.nav-item {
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

.nav-item:hover {
  color: var(--text-primary);
  background: var(--surface-3);
}

.nav-item:active {
  transform: scale(0.93);
}

.nav-item:focus-visible,
.lib-item:focus-visible,
.lib-all:focus-visible {
  outline: 1px solid var(--text-secondary);
  outline-offset: 2px;
}

.nav-item.active {
  color: var(--text-primary);
  background: transparent; /* the chip is the background */
}

/* Page-link tooltip: beside the icon on hover/focus */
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
  z-index: 40;
}

.nav-item:hover .tip,
.nav-item:focus-visible .tip {
  opacity: 1;
  transform: translate(0, -50%);
}

.rail-divider {
  flex: none;
  width: 22px;
  height: 1px;
  margin: 4px 0 2px;
  background: var(--border-strong);
}

/* Cover stack: scrolls when long, scrollbar hidden, soft fade at the bottom edge */
.library-stack {
  flex: 1;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 14px), transparent 100%);
}

.library-stack::-webkit-scrollbar {
  display: none;
}

.lib-item {
  position: relative;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  text-decoration: none;
  transition: transform var(--dur-base) var(--ease-spring);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.lib-item:nth-child(2) { animation-delay: 30ms; }
.lib-item:nth-child(3) { animation-delay: 60ms; }
.lib-item:nth-child(4) { animation-delay: 90ms; }
.lib-item:nth-child(n + 5) { animation-delay: 120ms; }

.lib-item:hover {
  transform: scale(1.08);
}

.lib-item:active {
  transform: scale(0.94);
}

/* the playing-from / current playlist gets a ring; no glow */
.lib-item.router-link-active {
  box-shadow: 0 0 0 2px var(--surface-1), 0 0 0 3px var(--accent);
}

.lib-cover {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  overflow: hidden;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

.lib-cover-default {
  background: var(--surface-3);
  color: var(--text-secondary);
}

.lib-cover-liked {
  background: linear-gradient(135deg, #ff7a93 0%, #b8326f 100%);
  color: #fff;
}

.lib-all {
  flex: none;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  margin-top: 2px;
  border-radius: var(--radius-full);
  color: var(--text-tertiary);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  transition: color var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.lib-all:hover {
  color: var(--text-primary);
  background: var(--surface-3);
}

.lib-all:active {
  transform: scale(0.92);
}

.lib-all.router-link-exact-active {
  color: var(--text-primary);
  background: var(--surface-3);
}

/* Shared tooltip for the cover stack */
.lib-tip {
  position: fixed;
  z-index: 60;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 12px;
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-float);
  pointer-events: none;
  white-space: nowrap;
  transform: translateY(-50%);
}

.lib-tip-name {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.lib-tip-meta {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-tertiary);
}

.libtip-enter-active {
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.libtip-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.libtip-enter-from {
  opacity: 0;
  transform: translate(-6px, -50%);
}

.libtip-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .lib-item {
    animation: none;
  }
}
</style>
