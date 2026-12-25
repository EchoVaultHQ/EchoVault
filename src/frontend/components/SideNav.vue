<template>
  <aside class="side-nav" @keydown.esc="hideTip">
    <nav ref="navEl" class="rail" :aria-label="t('nav.mainNav')">
      <span class="active-indicator" :class="{ settled }" :style="indicatorStyle" aria-hidden="true"></span>

      <ul class="nav-group" data-tour="browse" role="list" :aria-label="t('nav.groupBrowse')">
        <li v-for="item in browseItems" :key="item.to">
          <router-link
            :to="item.to"
            class="nav-item"
            :class="{ active: isActive(item.to) }"
            :aria-label="itemLabel(item)"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            @mouseenter="hoverTip($event, itemTip(item))"
            @mouseleave="hideTip"
            @focus="focusTip($event, itemTip(item))"
            @blur="hideTip"
          >
            <component :is="item.icon" v-bind="item.iconProps" class="nav-icon" :size="20" aria-hidden="true" />
          </router-link>
        </li>
      </ul>

      <span class="rail-divider" aria-hidden="true"></span>

      <ul class="nav-group" role="list" :aria-label="t('nav.groupTools')">
        <li v-for="item in toolItems" :key="item.to">
          <router-link
            :to="item.to"
            class="nav-item"
            :data-tour="item.tour"
            :class="{ active: isActive(item.to) }"
            :aria-label="itemLabel(item)"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            @mouseenter="hoverTip($event, itemTip(item))"
            @mouseleave="hideTip"
            @focus="focusTip($event, itemTip(item))"
            @blur="hideTip"
          >
            <component :is="item.icon" v-bind="item.iconProps" class="nav-icon" :size="20" aria-hidden="true" />
            <span v-if="isBusy(item)" class="status-dot" aria-hidden="true"></span>
          </router-link>
        </li>
      </ul>

      <template v-if="sourceItems.length">
        <span class="rail-divider" aria-hidden="true"></span>

        <ul class="nav-group" data-group="sources" role="list" :aria-label="t('sources.nav')">
          <li v-for="item in sourceItems" :key="item.to">
            <router-link
              :to="item.to"
              class="nav-item"
              :class="{ active: isActive(item.to) }"
              :aria-label="item.label"
              :aria-current="isActive(item.to) ? 'page' : undefined"
              @mouseenter="hoverTip($event, { name: item.label })"
              @mouseleave="hideTip"
              @focus="focusTip($event, { name: item.label })"
              @blur="hideTip"
            >
              <component :is="item.icon" v-bind="item.iconProps" class="nav-icon" :size="20" aria-hidden="true" />
            </router-link>
          </li>
        </ul>
      </template>

      <span class="rail-divider" aria-hidden="true"></span>

      <!-- Playlists: a scrolling stack of covers. One Tab stop; arrow keys move within it. -->
      <ul
        ref="stackEl"
        class="library-stack"
        data-tour="library"
        :class="{ scrolled }"
        role="list"
        :aria-label="t('nav.yourLibrary')"
        @scroll.passive="onScroll"
        @keydown="onStackKey"
      >
        <li class="lib-row">
          <router-link
            to="/playlists/liked"
            class="lib-item"
            data-key="liked"
            :tabindex="stopKey === 'liked' ? 0 : -1"
            :aria-label="t('liked.title')"
            :aria-current="route.path === '/playlists/liked' ? 'page' : undefined"
            @mouseenter="hoverLiked($event)"
            @mouseleave="hideTip"
            @focus="focusLiked($event)"
            @blur="hideTip"
            @contextmenu.prevent="openMenuAt($event, likedEntity)"
          >
            <span class="lib-cover lib-cover-liked"><Heart :size="16" fill="currentColor" aria-hidden="true" /></span>
          </router-link>
        </li>

        <template v-if="playlistsStore.loading && !playlists.length">
          <li v-for="n in 3" :key="`skel-${n}`" class="lib-row" aria-hidden="true">
            <span class="lib-skeleton"></span>
          </li>
          <li class="sr-only" role="status">{{ t("nav.loadingPlaylists") }}</li>
        </template>

        <li v-for="p in playlists" :key="p.id" class="lib-row" :class="{ fresh: fresh.has(p.id) }">
          <router-link
            :to="`/playlists/${p.id}`"
            class="lib-item"
            :data-key="`p-${p.id}`"
            :tabindex="stopKey === `p-${p.id}` ? 0 : -1"
            :aria-label="p.name"
            :aria-current="route.path === `/playlists/${p.id}` ? 'page' : undefined"
            @mouseenter="hoverTip($event, { name: p.name, meta: trackMeta(p) })"
            @mouseleave="hideTip"
            @focus="focusTip($event, { name: p.name, meta: trackMeta(p) }, `p-${p.id}`)"
            @blur="hideTip"
            @contextmenu.prevent="openMenuAt($event, p)"
          >
            <Cover v-if="p.coverUrl" class="lib-cover" :src="p.coverUrl" :size="40" radius="md" :thumb-width="96" />
            <span v-else class="lib-cover lib-cover-default"><Music :size="16" aria-hidden="true" /></span>
            <BrandMark v-if="p.server_id" class="lib-server" :type="serverType(p.server_id)" :size="14" />
          </router-link>
        </li>

        <li v-if="playlistsStore.error" class="lib-row">
          <button
            type="button"
            class="lib-new lib-retry"
            data-key="retry"
            :tabindex="stopKey === 'retry' ? 0 : -1"
            :aria-label="t('nav.playlistsFailed')"
            @mouseenter="hoverTip($event, { name: t('nav.playlistsFailed') })"
            @mouseleave="hideTip"
            @focus="focusTip($event, { name: t('nav.playlistsFailed') }, 'retry')"
            @blur="hideTip"
            @click="playlistsStore.loadPlaylists(true)"
          >
            <RotateCcw :size="16" aria-hidden="true" />
          </button>
        </li>

        <li class="lib-row">
          <button
            type="button"
            class="lib-new"
            data-key="new"
            :tabindex="stopKey === 'new' ? 0 : -1"
            :aria-label="t('nav.newPlaylist')"
            @mouseenter="hoverTip($event, newTip)"
            @mouseleave="hideTip"
            @focus="focusTip($event, newTip, 'new')"
            @blur="hideTip"
            @click="dialog = { mode: 'create' }"
          >
            <Plus :size="16" aria-hidden="true" />
          </button>
        </li>
      </ul>

      <router-link
        to="/playlists"
        class="lib-all"
        :aria-label="t('nav.browseAll')"
        :aria-current="route.path === '/playlists' ? 'page' : undefined"
        @mouseenter="hoverTip($event, allTip)"
        @mouseleave="hideTip"
        @focus="focusTip($event, allTip)"
        @blur="hideTip"
      >
        <ListMusic :size="18" aria-hidden="true" />
      </router-link>
    </nav>

    <Transition name="libtip">
      <div v-if="tip" class="lib-tip" :style="{ top: tip.y + 'px', left: tip.x + 'px' }" aria-hidden="true">
        <span class="lib-tip-name">{{ tip.name }}</span>
        <span v-if="tip.meta" class="lib-tip-meta">{{ tip.meta }}</span>
        <kbd v-if="tip.keys" class="lib-tip-key">{{ tip.keys }}</kbd>
      </div>
    </Transition>

    <!-- Right-click / Shift+F10 menu for the playlist stack -->
    <Teleport to="body">
      <div
        v-if="menu"
        ref="menuEl"
        class="stack-menu"
        role="menu"
        :aria-label="t('nav.menuLabel', { name: menu.entity.name })"
        :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
        @keydown="onMenuKey"
      >
        <button type="button" role="menuitem" class="stack-menu-item" @click="menuAction('open')">{{ t("nav.menuOpen") }}</button>
        <button type="button" role="menuitem" class="stack-menu-item" @click="menuAction('play')">{{ t("playlist.play") }}</button>
        <button v-if="!menu.entity.liked" type="button" role="menuitem" class="stack-menu-item" @click="menuAction('rename')">{{ t("playlist.rename") }}</button>
        <button v-if="!menu.entity.liked" type="button" role="menuitem" class="stack-menu-item danger" @click="menuAction('delete')">{{ t("playlist.delete") }}</button>
      </div>
    </Teleport>

    <PromptDialog
      :open="!!dialog"
      :title="dialogTitle"
      :message="dialog?.mode === 'delete' ? t('nav.deleteBody') : ''"
      :label="dialog?.mode === 'delete' ? '' : t('nav.dialogNameLabel')"
      :initial="dialog?.mode === 'rename' ? dialog.playlist.name : ''"
      :confirm-label="dialogConfirmLabel"
      :cancel-label="t('common.cancel')"
      :danger="dialog?.mode === 'delete'"
      :choices="dialog?.mode === 'create' ? saveChoices : []"
      :choice-label="t('playlistPicker.saveOn')"
      @confirm="onDialogConfirm"
      @cancel="dialog = null"
    />
  </aside>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { storeToRefs } from "pinia"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { Home, Music, User, Library, ListMusic, FolderCog, Heart, Sparkles, Plus, RotateCcw, HardDrive } from "@lucide/vue"
import { usePlaylistsStore, saveOn } from "../store/playlists.js"
import { usePlayerStore } from "../store/player.js"
import { useShortcutsStore } from "../store/shortcuts.js"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { useLibraryScanStore } from "../store/libraryScan.js"
import { useSourcesStore } from "../store/sources.js"
import { formatCombo } from "../utils/keyCombo.js"
import Cover from "./ui/Cover.vue"
import BrandMark from "./ui/BrandMark.vue"
import PromptDialog from "./ui/PromptDialog.vue"

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const playlistsStore = usePlaylistsStore()
const player = usePlayerStore()
const shortcuts = useShortcutsStore()
const enhanceQueue = useEnhanceQueueStore()
const libraryScan = useLibraryScanStore()
const { playlists } = storeToRefs(playlistsStore)

// ---- destinations ---------------------------------------------------------------
// Browse (daily): Home, All Songs, Albums, Artists. Tools: Enhance and the library folders.
const browseItems = [
  { to: "/", labelKey: "nav.home", icon: Home, action: "goToHome" },
  { to: "/songs", labelKey: "nav.allSongs", icon: Music, action: "goToSongs" },
  { to: "/library", labelKey: "nav.library", icon: Library, action: "goToLibrary" },
  { to: "/artists", labelKey: "nav.artists", icon: User, action: "goToArtists" },
  { to: "/apple", labelKey: "nav.apple", icon: BrandMark, iconProps: { type: "apple" }, action: "goToApple" },
]
const toolItems = [
  { to: "/enhance", tour: "enhance", labelKey: "nav.enhance", icon: Sparkles, statusKey: "nav.enhanceBusy", busy: () => !!enhanceQueue.running },
  { to: "/media", tour: "folders", labelKey: "nav.media", icon: FolderCog, statusKey: "nav.mediaBusy", busy: () => libraryScan.isScanning },
]

// One icon per source once something besides local files is connected. A source
// with a screen already on the rail (Apple Music) is not listed twice.
const sourcesStore = useSourcesStore()
sourcesStore.load().catch((err) => window.api?.warn?.(`side nav :: sources failed: ${err?.message || err}`))
const sourceItems = computed(() =>
  sourcesStore.servers.length
    ? sourcesStore.sources
        .filter((s) => !browseItems.some((item) => item.to === s.view))
        .map((s) => ({ to: s.view || `/source/${s.id}`, label: s.name || t("sources.local"), ...(s.id === "local" ? { icon: HardDrive } : { icon: BrandMark, iconProps: { type: s.type } }) }))
    : [],
)

const saveChoices = computed(() => saveOn(sourcesStore.servers, t("playlistPicker.thisComputer")))
// a sync may have changed the server's playlists
let stopLibrary = null
onMounted(() => (stopLibrary = window.api.onLibraryChanged?.(() => playlistsStore.loadPlaylists(true))))
onBeforeUnmount(() => stopLibrary?.())
const serverType = (id) => sourcesStore.servers.find((s) => s.id === id)?.type || "server"

function isActive(to) {
  return to === "/" ? route.path === "/" : route.path === to || route.path.startsWith(`${to}/`)
}
const isBusy = (item) => !!item.busy?.()
const itemLabel = (item) => (isBusy(item) ? `${t(item.labelKey)}, ${t(item.statusKey)}` : t(item.labelKey))
const keysFor = (action) => (action && shortcuts.keymap[action] ? formatCombo(shortcuts.keymap[action]) : "")
const itemTip = (item) => ({
  name: t(item.labelKey),
  meta: isBusy(item) ? t(item.statusKey) : "",
  keys: keysFor(item.action),
})
const allTip = computed(() => ({ name: t("nav.browseAll"), keys: keysFor("goToPlaylists") }))
const newTip = computed(() => ({ name: playlists.value.length ? t("nav.newPlaylist") : t("nav.createFirst") }))

// ---- sliding active chip ---------------------------------------------------------
// Measured from the active link and moved with transform. It keeps its last position when
// no destination is active (Playlists, Search, Settings) and just fades.
const navEl = ref(null)
const settled = ref(false)
const metrics = ref({ x: 0, y: 0, w: 0, h: 0, visible: false })
let resizeObserver = null

function measure() {
  const el = navEl.value?.querySelector(".nav-item.active")
  if (!el) {
    metrics.value = { ...metrics.value, visible: false }
    return
  }
  metrics.value = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, visible: true }
}

const indicatorStyle = computed(() => ({
  width: `${metrics.value.w}px`,
  height: `${metrics.value.h}px`,
  transform: `translate(${metrics.value.x}px, ${metrics.value.y}px)`,
  opacity: metrics.value.visible ? 1 : 0,
}))

// ---- one shared tooltip ----------------------------------------------------------
// Pointer: short delay so labels don't flicker as the mouse crosses the rail. Keyboard focus:
// immediate. Escape dismisses it. Clamped to the window; kept (and moved) if focus scrolls the stack.
const TIP_DELAY = 350
const tip = ref(null)
let tipTimer = null
let tipEl = null
let tipContent = null
let lastFocusAt = 0

function placeTip() {
  if (!tipEl || !tipContent) return
  const r = tipEl.getBoundingClientRect()
  const y = Math.min(Math.max(r.top + r.height / 2, 28), window.innerHeight - 28)
  tip.value = { ...tipContent, x: r.right + 12, y }
}

function hoverTip(e, content) {
  clearTimeout(tipTimer)
  tipEl = e.currentTarget
  tipContent = content
  tipTimer = setTimeout(placeTip, TIP_DELAY)
}

function focusTip(e, content, key) {
  if (key) rovingKey.value = key
  let visible = true
  try {
    visible = e.currentTarget.matches(":focus-visible")
  } catch {
    visible = true
  }
  if (!visible) return
  clearTimeout(tipTimer)
  tipEl = e.currentTarget
  tipContent = content
  lastFocusAt = performance.now()
  placeTip()
}

function hideTip() {
  clearTimeout(tipTimer)
  tip.value = null
  tipEl = null
  tipContent = null
}

const likedTip = () => ({
  name: t("liked.title"),
  meta: playlistsStore.likedCount != null ? t("tracks.count", playlistsStore.likedCount) : "",
})
function hoverLiked(e) {
  playlistsStore.loadLikedCount()
  hoverTip(e, likedTip())
}
function focusLiked(e) {
  playlistsStore.loadLikedCount()
  focusTip(e, likedTip(), "liked")
}

// The count arrives after the first show: refresh the visible tooltip.
watch(
  () => playlistsStore.likedCount,
  () => {
    if (tipContent && tipContent.name === t("liked.title")) {
      tipContent = likedTip()
      if (tip.value) placeTip()
    }
  },
)

function trackMeta(p) {
  return p.track_count != null ? t("tracks.count", p.track_count) : ""
}

// ---- stack: scroll state, roving focus ------------------------------------------
const stackEl = ref(null)
const scrolled = ref(false)
const rovingKey = ref(null)

function onScroll() {
  scrolled.value = (stackEl.value?.scrollTop ?? 0) > 0
  // focusing a half-hidden tile scrolls it into view: keep its tooltip, just move it
  if (tipEl && performance.now() - lastFocusAt < 250) placeTip()
  else hideTip()
}

const activeKey = computed(() => {
  if (route.path === "/playlists/liked") return "liked"
  const hit = playlists.value.find((p) => route.path === `/playlists/${p.id}`)
  return hit ? `p-${hit.id}` : null
})
const stopKey = computed(() => rovingKey.value || activeKey.value || "liked")

function stackItems() {
  return [...(stackEl.value?.querySelectorAll("[data-key]") ?? [])]
}

function onStackKey(e) {
  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
    const key = e.target.closest?.("[data-key]")?.dataset.key
    const entity = entityFor(key)
    if (entity) {
      e.preventDefault()
      const r = e.target.getBoundingClientRect()
      openMenuAt({ clientX: r.right + 8, clientY: r.top, currentTarget: e.target }, entity)
    }
    return
  }
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"]
  if (!keys.includes(e.key)) return
  const items = stackItems()
  if (!items.length) return
  const at = items.indexOf(e.target.closest("[data-key]"))
  let next = at
  if (e.key === "Home") next = 0
  else if (e.key === "End") next = items.length - 1
  else if (e.key === "ArrowDown") next = Math.min(items.length - 1, at + 1)
  else next = Math.max(0, at - 1)
  e.preventDefault()
  items[next]?.focus()
}

// New playlists get a short entrance; the initial list does not replay it.
const fresh = ref(new Set())
watch(playlists, (next, prev) => {
  if (!prev?.length) return
  const known = new Set(prev.map((p) => p.id))
  const added = next.filter((p) => !known.has(p.id)).map((p) => p.id)
  if (added.length) fresh.value = new Set([...fresh.value, ...added])
})

// ---- context menu, dialogs, actions --------------------------------------------
const likedEntity = computed(() => ({ liked: true, id: "liked", name: t("liked.title") }))
function entityFor(key) {
  if (key === "liked") return likedEntity.value
  if (key?.startsWith("p-")) return playlists.value.find((p) => `p-${p.id}` === key) ?? null
  return null
}

const menu = ref(null)
const menuEl = ref(null)
let menuReturn = null

async function openMenuAt(event, entity) {
  hideTip()
  menuReturn = event.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement
  menu.value = {
    entity,
    x: Math.min(event.clientX || 0, window.innerWidth - 220),
    y: Math.min(event.clientY || 0, window.innerHeight - 190),
  }
  await nextTick()
  menuEl.value?.querySelector("button")?.focus()
}

function closeMenu(restoreFocus = false) {
  menu.value = null
  if (restoreFocus) menuReturn?.focus?.()
  menuReturn = null
}

function onMenuKey(e) {
  const items = [...menuEl.value.querySelectorAll("button")]
  const at = items.indexOf(document.activeElement)
  if (e.key === "Escape") {
    e.preventDefault()
    closeMenu(true)
  } else if (e.key === "ArrowDown") {
    e.preventDefault()
    items[(at + 1) % items.length].focus()
  } else if (e.key === "ArrowUp") {
    e.preventDefault()
    items[(at - 1 + items.length) % items.length].focus()
  } else if (e.key === "Tab") {
    closeMenu()
  }
}

function onOutside(e) {
  if (menu.value && !menuEl.value?.contains(e.target)) closeMenu()
}

const toast = (msg, kind = "success") => window.api.showToast?.(msg, kind)

async function menuAction(action) {
  const entity = menu.value?.entity
  closeMenu(action === "open" || action === "play")
  if (!entity) return
  if (action === "open") router.push(entity.liked ? "/playlists/liked" : `/playlists/${entity.id}`)
  else if (action === "play") await playEntity(entity)
  else if (action === "rename") dialog.value = { mode: "rename", playlist: entity }
  else if (action === "delete") dialog.value = { mode: "delete", playlist: entity }
}

async function playEntity(entity) {
  try {
    const tracks = entity.liked ? await window.api.getLikedTracks() : await window.api.getPlaylistTracks(entity.id)
    if (!tracks?.length) {
      toast(t("nav.emptyPlaylist", { name: entity.name }), "info")
      return
    }
    player.clearQueue()
    player.queue = tracks.map((track) => ({ ...track }))
    player.queueSource = entity.liked ? "liked" : `playlist-${entity.id}`
    player.currentIndex = 0
    player.setTrack(player.queue[0])
  } catch (err) {
    window.api.error?.(`SideNav :: play playlist failed: ${err?.message ?? err}`)
    toast(t("nav.playlistFailed"), "error")
  }
}

const dialog = ref(null)
const dialogTitle = computed(() => {
  if (dialog.value?.mode === "rename") return t("playlist.renameTitle")
  if (dialog.value?.mode === "delete") return t("nav.deleteTitle", { name: dialog.value.playlist.name })
  return t("playlist.createNew")
})
const dialogConfirmLabel = computed(() => {
  if (dialog.value?.mode === "rename") return t("nav.dialogRename")
  if (dialog.value?.mode === "delete") return t("nav.dialogDelete")
  return t("nav.dialogCreate")
})

async function onDialogConfirm(value, serverId) {
  const d = dialog.value
  dialog.value = null
  if (!d) return
  try {
    if (d.mode === "create") {
      const created = await playlistsStore.createPlaylist(value, serverId)
      toast(t("nav.created", { name: value }))
      if (created?.id != null) router.push(`/playlists/${created.id}`)
    } else if (d.mode === "rename") {
      await playlistsStore.renamePlaylist(d.playlist.id, value)
    } else if (d.mode === "delete") {
      await playlistsStore.deletePlaylist(d.playlist.id)
      toast(t("nav.deleted", { name: d.playlist.name }))
      if (route.path === `/playlists/${d.playlist.id}`) router.push("/playlists")
    }
  } catch (err) {
    window.api.error?.(`SideNav :: playlist ${d.mode} failed: ${err?.message ?? err}`)
    toast(t("nav.playlistFailed"), "error")
  }
}

// ---- lifecycle -------------------------------------------------------------------
onMounted(() => {
  playlistsStore.loadPlaylists()
  libraryScan.wire?.()
  measure()
  // no slide-in from the corner on first paint: enable the transition one frame later
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => (settled.value = true))
  else settled.value = true
  if (typeof ResizeObserver !== "undefined" && navEl.value) {
    resizeObserver = new ResizeObserver(() => measure())
    resizeObserver.observe(navEl.value)
  }
  document.addEventListener("mousedown", onOutside)
})

onBeforeUnmount(() => {
  clearTimeout(tipTimer)
  resizeObserver?.disconnect()
  document.removeEventListener("mousedown", onOutside)
})

watch(
  () => route.path,
  () => {
    hideTip()
    nextTick(measure)
  },
)
// Labels and the playlist count can change layout (locale switch, new tile): re-measure.
watch(() => [playlists.value.length, sourceItems.value.length, t("nav.home")], () => nextTick(measure))
</script>

<style scoped>
/* A slim rounded rail that never changes width. Top: browse links, then tools. Below the
   second divider: a scrolling stack of playlist covers with a pinned "all playlists" link.
   Every label is the one shared fixed-position tooltip, so the rail itself can scroll on a short window. */
.side-nav {
  min-height: 0;
  position: relative;
  width: var(--sidebar-w, 64px);
  color: var(--text-primary);
}

.rail {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  height: 100%;
  padding: var(--space-3) 0;
  border: 1px solid var(--border-subtle);
  border-radius: calc(var(--sidebar-w, 64px) / 2);
  background: color-mix(in srgb, var(--surface-1) 86%, transparent);
  box-shadow: var(--shadow-raised);
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: none;
}

.rail::-webkit-scrollbar {
  display: none;
}

.nav-group {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  flex: none;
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
  transition: none;
}

.active-indicator.settled {
  transition: transform var(--dur-base) var(--ease-spring), opacity var(--dur-fast) var(--ease-out);
}

.active-indicator::before {
  content: "";
  position: absolute;
  left: calc(var(--space-2) * -1);
  top: 50%;
  width: 3px;
  height: 18px;
  border-radius: var(--radius-full);
  background: var(--accent);
  transform: translateY(-50%);
}

.nav-item {
  position: relative;
  z-index: 1;
  width: 44px;
  height: 44px;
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

.nav-item.active {
  color: var(--text-primary);
  background: transparent; /* the chip is the background */
}

/* A 2px accent ring that sits clear of the active ring on playlist tiles */
.nav-item:focus-visible,
.lib-item:focus-visible,
.lib-new:focus-visible,
.lib-all:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.lib-item:focus-visible {
  outline-offset: 4px;
}

/* A dot for work happening in the background (enhancing, scanning) */
.status-dot {
  position: absolute;
  top: var(--space-2);
  right: var(--space-2);
  width: 8px;
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--accent);
  box-shadow: 0 0 0 2px var(--surface-1);
}

.rail-divider {
  flex: none;
  width: 22px;
  height: 1px;
  margin: var(--space-1) 0;
  background: var(--border-strong);
}

/* Cover stack: scrolls when long, scrollbar hidden. The top fade only appears once scrolled. */
.library-stack {
  --fade: var(--space-3);
  flex: 1 1 auto;
  min-height: 96px;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-1) 0 var(--fade);
  list-style: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
  -webkit-mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - var(--fade)), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - var(--fade)), transparent 100%);
}

.library-stack.scrolled {
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 var(--fade), #000 calc(100% - var(--fade)), transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 var(--fade), #000 calc(100% - var(--fade)), transparent 100%);
}

.library-stack::-webkit-scrollbar {
  display: none;
}

.lib-row {
  flex: none;
  list-style: none;
}

.lib-row.fresh {
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}

.lib-item,
.lib-new {
  position: relative;
  display: block;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  text-decoration: none;
  transition: transform var(--dur-base) var(--ease-spring);
}

/* 44px hit area around the 40px tile */
.lib-item::after,
.lib-new::after,
.lib-all::after {
  content: "";
  position: absolute;
  inset: -2px;
}

.lib-item:hover {
  transform: scale(1.08);
}

.lib-item:active {
  transform: scale(0.94);
}

/* the current playlist gets a ring; no glow */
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
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.lib-cover-default {
  background: var(--surface-3);
  color: var(--text-secondary);
}

/* Liked Songs: an accent-tinted tile, so it follows the theme instead of bringing its own pink */
.lib-cover-liked {
  background: color-mix(in srgb, var(--accent) 80%, var(--surface-3));
  color: var(--accent-contrast);
}

.lib-skeleton {
  display: block;
  width: 40px;
  height: 40px;
  border-radius: var(--radius-md);
  background: var(--surface-3);
  opacity: 0.6;
}

.lib-new {
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px dashed var(--border-strong);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.lib-new:hover {
  color: var(--text-primary);
  background: var(--surface-3);
}

.lib-retry {
  border-style: solid;
  color: var(--danger);
}

.lib-all {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  margin-top: var(--space-1);
  border-radius: var(--radius-full);
  color: var(--text-secondary);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  transition: color var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-spring);
}

.lib-all::after {
  inset: -4px;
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

/* The one tooltip for every item: name, optional detail, optional shortcut */
.lib-tip {
  position: fixed;
  z-index: 60;
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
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
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.lib-tip-key {
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--surface-1);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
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

/* Right-click menu */
.stack-menu {
  position: fixed;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  padding: var(--space-1);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-float), inset 0 0 0 1px var(--border-strong);
}

.stack-menu-item {
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 0 var(--space-3);
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.stack-menu-item:hover,
.stack-menu-item:focus-visible {
  background: var(--surface-2);
  outline: none;
}

.stack-menu-item.danger {
  color: var(--danger);
}

/* Short windows (the app allows 634px): tighten the rail, and never let "all playlists" drop out of it */
.lib-all {
  position: sticky;
  bottom: 0;
  flex: none;
}

@media (max-height: 800px) {
  .nav-item {
    width: 36px;
    height: 36px;
  }

  .library-stack {
    min-height: 44px;
  }
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .lib-row.fresh {
    animation: none;
  }
}
:root[data-motion="reduced"] .lib-row.fresh {
  animation: none;
}
.lib-server {
  position: absolute;
  right: -2px;
  bottom: -2px;
}
</style>
