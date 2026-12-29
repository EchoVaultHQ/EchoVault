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

      <span class="rail-divider" aria-hidden="true"></span>

      <ul class="nav-group" role="list">
        <li v-for="item in panelItems" :key="item.id">
          <button
            type="button"
            class="nav-item"
            :class="{ active: activePanel === item.id }"
            :data-panel="item.id"
            :data-tour="item.tour"
            :aria-label="item.label"
            :aria-expanded="panel === item.id"
            aria-haspopup="dialog"
            @mouseenter="hoverTip($event, item.tip)"
            @mouseleave="hideTip"
            @focus="focusTip($event, item.tip)"
            @blur="hideTip"
            @click="togglePanel(item.id, $event)"
          >
            <component :is="item.icon" class="nav-icon" :size="20" aria-hidden="true" />
            <span v-if="item.busy" class="status-dot" aria-hidden="true"></span>
          </button>
        </li>
      </ul>
    </nav>

    <Transition name="libtip">
      <div
        v-if="panel"
        ref="panelEl"
        class="rail-panel"
        role="dialog"
        :aria-label="panel === 'sources' ? t('sources.nav') : t('nav.playlists')"
        :style="{ top: panelTop + 'px' }"
        @keydown="onPanelKey"
      >
        <template v-if="panel === 'sources'">
          <header class="panel-head"><h2>{{ t("sources.nav") }}</h2></header>
          <ul class="panel-list" role="list">
            <li v-for="row in sourceRows" :key="row.to" class="panel-row">
              <router-link :to="row.to" class="source-row panel-link" @click="closePanel()">
                <span class="panel-art">
                  <component :is="row.icon" v-bind="row.iconProps" :size="20" aria-hidden="true" />
                </span>
                <span class="panel-text">
                  <span class="panel-name">{{ row.label }}</span>
                  <span class="panel-meta">{{ row.meta }}</span>
                </span>
              </router-link>
              <router-link v-if="row.id === 'local'" to="/media" class="panel-action" :aria-label="t('nav.media')" :title="t('nav.media')" @click="closePanel()">
                <FolderCog :size="18" aria-hidden="true" />
              </router-link>
            </li>
          </ul>
          <router-link class="panel-foot" :to="{ path: '/settings', query: { tab: 'connectors' } }" @click="closePanel()">
            <Plus :size="16" aria-hidden="true" />{{ t("sources.connect") }}
          </router-link>
        </template>

        <template v-else>
          <header class="panel-head">
            <h2>{{ t("nav.playlists") }}</h2>
            <router-link to="/playlists" @click="closePanel()">{{ t("sources.seeAll") }}</router-link>
          </header>
          <input v-model="filter" type="search" class="panel-search" :placeholder="t('sources.findPlaylist')" :aria-label="t('sources.findPlaylist')" />
          <ul ref="stackEl" class="panel-list" role="list" :aria-label="t('nav.yourLibrary')" @keydown="onStackKey">
            <li v-if="!filter" class="panel-row">
              <router-link
                to="/playlists/liked"
                class="lib-item panel-link"
                data-key="liked"
                :tabindex="stopKey === 'liked' ? 0 : -1"
                :aria-current="route.path === '/playlists/liked' ? 'page' : undefined"
                @focus="rovingKey = 'liked'"
                @click="closePanel()"
                @contextmenu.prevent="openMenuAt($event, likedEntity)"
              >
                <span class="panel-art lib-cover-liked"><Heart :size="16" fill="currentColor" aria-hidden="true" /></span>
                <span class="panel-text">
                  <span class="panel-name">{{ t("liked.title") }}</span>
                  <span v-if="playlistsStore.likedCount != null" class="panel-meta">{{ t("tracks.count", playlistsStore.likedCount) }}</span>
                </span>
              </router-link>
            </li>

            <template v-if="playlistsStore.loading && !playlists.length">
              <li v-for="n in 3" :key="`skel-${n}`" class="panel-row" aria-hidden="true">
                <span class="lib-skeleton"></span>
              </li>
              <li class="sr-only" role="status">{{ t("nav.loadingPlaylists") }}</li>
            </template>

            <li v-for="p in shownPlaylists" :key="p.id" class="panel-row">
              <router-link
                :to="`/playlists/${p.id}`"
                class="lib-item panel-link"
                :data-key="`p-${p.id}`"
                :tabindex="stopKey === `p-${p.id}` ? 0 : -1"
                :aria-current="route.path === `/playlists/${p.id}` ? 'page' : undefined"
                @focus="rovingKey = `p-${p.id}`"
                @click="closePanel()"
                @contextmenu.prevent="openMenuAt($event, p)"
              >
                <span class="panel-art">
                  <Cover v-if="p.coverUrl" class="lib-cover" :src="p.coverUrl" :size="40" radius="md" :thumb-width="96" />
                  <span v-else class="lib-cover lib-cover-default"><Music :size="16" aria-hidden="true" /></span>
                </span>
                <span class="panel-text">
                  <span class="panel-name">{{ p.name }}</span>
                  <span class="panel-meta">{{ trackMeta(p) }}</span>
                </span>
                <BrandMark v-if="p.server_id" class="lib-server" :type="serverType(p.server_id)" :size="14" />
              </router-link>
            </li>

            <li v-if="playlistsStore.error" class="panel-row">
              <button type="button" class="panel-foot lib-retry" data-key="retry" :tabindex="stopKey === 'retry' ? 0 : -1" @click="playlistsStore.loadPlaylists(true)">
                <RotateCcw :size="16" aria-hidden="true" />{{ t("nav.playlistsFailed") }}
              </button>
            </li>
          </ul>
          <button type="button" class="panel-foot lib-new" data-key="new" @click="startCreate">
            <Plus :size="16" aria-hidden="true" />{{ playlists.length ? t("nav.newPlaylist") : t("nav.createFirst") }}
          </button>
        </template>
      </div>
    </Transition>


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
import { Home, Music, User, Library, ListMusic, FolderCog, Heart, Sparkles, Plus, RotateCcw, HardDrive, Cable, Globe, ChartPie } from "@lucide/vue"
import { usePlaylistsStore, saveOn } from "../store/playlists.js"
import { usePlayerStore } from "../store/player.js"
import { useShortcutsStore } from "../store/shortcuts.js"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { useLibraryScanStore } from "../store/libraryScan.js"
import { useSourcesStore } from "../store/sources.js"
import { useAppleStore } from "../store/apple.js"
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
// The rail keeps one size however many sources and playlists there are: those two
// open as panels beside it.
const browseItems = [
  { to: "/", labelKey: "nav.home", icon: Home, action: "goToHome" },
  { to: "/songs", labelKey: "nav.allSongs", icon: Music, action: "goToSongs" },
  { to: "/library", labelKey: "nav.library", icon: Library, action: "goToLibrary" },
  { to: "/artists", labelKey: "nav.artists", icon: User, action: "goToArtists" },
  { to: "/insights", labelKey: "nav.map", icon: Globe },
  { to: "/stats", labelKey: "nav.stats", icon: ChartPie },
]
const toolItems = [
  { to: "/enhance", tour: "enhance", labelKey: "nav.enhance", icon: Sparkles, statusKey: "nav.enhanceBusy", busy: () => !!enhanceQueue.running },
]

const sourcesStore = useSourcesStore()
sourcesStore.load().catch((err) => window.api?.warn?.(`side nav :: sources failed: ${err?.message || err}`))
const appleStore = useAppleStore()

const STATE_KEYS = { offline: "sources.offline", "signed-out": "sources.signedOut", syncing: "sources.syncing" }
function sourceMeta(source) {
  if (source.id === "local") return t("sources.onThisComputer")
  if (source.id === "youtube") return t("youtube.meta")
  if (STATE_KEYS[source.status]) return t(STATE_KEYS[source.status])
  const count = sourcesStore.servers.find((s) => String(s.id) === source.id)?.songCount
  return t("sources.count", { count: count ?? 0 })
}
// Apple Music is listed signed in or not: this is the way to its screen.
const sourceRows = computed(() => [
  ...sourcesStore.sources
    .filter((s) => s.id !== "apple")
    .map((s) => ({
      id: s.id,
      to: s.view ?? `/source/${s.id}`,
      label: s.name || t("sources.local"),
      meta: sourceMeta(s),
      ...(s.id === "local" ? { icon: HardDrive } : { icon: BrandMark, iconProps: { type: s.type } }),
    })),
  {
    id: "apple",
    to: "/apple",
    label: t("nav.apple"),
    meta: t(appleStore.signedIn ? "sources.connected" : "settings.connectors.notConnected"),
    icon: BrandMark,
    iconProps: { type: "apple" },
  },
])

const panelItems = computed(() => [
  {
    id: "sources",
    tour: "folders",
    icon: Cable,
    busy: libraryScan.isScanning || sourcesStore.servers.some((s) => s.status === "syncing"),
    label: libraryScan.isScanning ? `${t("sources.nav")}, ${t("nav.mediaBusy")}` : t("sources.nav"),
    tip: { name: t("sources.nav"), meta: libraryScan.isScanning ? t("nav.mediaBusy") : "" },
  },
  { id: "playlists", tour: "library", icon: ListMusic, label: t("nav.playlists"), tip: { name: t("nav.playlists"), keys: keysFor("goToPlaylists") } },
])

// ---- panels ----------------------------------------------------------------------
const panel = ref(null)
const panelEl = ref(null)
const panelTop = ref(0)
const filter = ref("")
let panelButton = null

const shownPlaylists = computed(() => {
  const wanted = filter.value.trim().toLowerCase()
  return wanted ? playlists.value.filter((p) => p.name.toLowerCase().includes(wanted)) : playlists.value
})

// The sliding chip follows the page; an open panel only tints its button.
const activePanel = computed(() => {
  if (["/source", "/youtube", "/apple", "/media"].some(isActive)) return "sources"
  return isActive("/playlists") ? "playlists" : null
})

async function togglePanel(id, event) {
  if (panel.value === id) return closePanel()
  hideTip()
  panelButton = event.currentTarget
  filter.value = ""
  rovingKey.value = null
  panel.value = id
  if (id === "playlists") playlistsStore.loadLikedCount()
  await nextTick()
  // beside its button, pulled up as far as needed to stay on the rail's height
  const room = (navEl.value?.offsetHeight ?? 0) - (panelEl.value?.offsetHeight ?? 0)
  panelTop.value = Math.max(0, Math.min(panelButton.offsetTop - 48, room))
  panelEl.value?.querySelector("input, a, button")?.focus()
}

function closePanel(restoreFocus = false) {
  panel.value = null
  if (restoreFocus) panelButton?.focus()
}

function onPanelKey(e) {
  if (e.key === "Escape") {
    e.preventDefault()
    closePanel(true)
  }
}

function startCreate() {
  closePanel()
  dialog.value = { mode: "create" }
}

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

function trackMeta(p) {
  return p.track_count != null ? t("tracks.count", p.track_count) : ""
}

// ---- playlist list: roving focus ------------------------------------------------
const stackEl = ref(null)
const rovingKey = ref(null)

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
  if (menu.value) {
    if (!menuEl.value?.contains(e.target)) closeMenu()
    return
  }
  if (panel.value && !panelEl.value?.contains(e.target) && !e.target.closest?.("[data-panel]")) closePanel()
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
    closePanel()
    nextTick(measure)
  },
)
// Labels and the playlist count can change layout (locale switch, new tile): re-measure.
watch(() => [activePanel.value, t("nav.home")], () => nextTick(measure))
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

/* Sources and playlists open beside the rail */
.rail-panel {
  position: absolute;
  left: calc(100% + var(--space-2));
  z-index: 50;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  width: 290px;
  max-height: min(100%, 460px);
  padding: var(--space-3);
  background: var(--surface-2);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-raised);
}

.panel-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 0 var(--space-2);
}

.panel-head h2 {
  margin: 0;
  font-size: var(--font-size-sm);
  font-weight: 600;
}

.panel-head a {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.panel-search {
  flex: none;
  width: 100%;
  padding: var(--space-2) var(--space-3);
  background: var(--surface-0);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}

.panel-list {
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.panel-row {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

.panel-link {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-2);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  text-decoration: none;
}

.panel-link:hover,
.panel-link.router-link-active {
  background: var(--surface-3);
}

.panel-art {
  display: grid;
  flex: none;
  place-items: center;
  width: 40px;
  height: 40px;
  overflow: hidden;
  background: var(--surface-0);
  border-radius: var(--radius-md);
}

.panel-art.lib-cover-liked {
  background: color-mix(in srgb, var(--accent) 80%, var(--surface-3));
  color: var(--accent-contrast);
}

.panel-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.panel-name,
.panel-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel-name {
  font-size: var(--font-size-sm);
  font-weight: 600;
}

.panel-meta {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.panel-action {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
}

.panel-action:hover {
  background: var(--surface-3);
  color: var(--text-primary);
}

.panel-foot {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-2) var(--space-1);
  background: none;
  border: 0;
  border-top: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}

.panel-foot:hover {
  color: var(--text-primary);
}

.lib-retry {
  color: var(--danger);
}

.rail-panel :focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

button.nav-item[aria-expanded="true"] {
  background: var(--surface-3);
  color: var(--text-primary);
}

button.nav-item {
  padding: 0;
  background: none;
  border: 0;
  cursor: pointer;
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
@media (max-height: 800px) {
  .nav-item {
    width: 36px;
    height: 36px;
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

</style>
