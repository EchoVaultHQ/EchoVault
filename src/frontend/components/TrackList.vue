<template>
  <div ref="rootEl" class="list-view" @contextmenu.prevent>
    <table
      class="track-table"
      :class="{ 'show-format': showFormat }"
      :role="selectable ? 'grid' : undefined"
      :aria-multiselectable="selectable ? 'true' : undefined"
      :aria-rowcount="tracks.length + 1"
    >
      <thead ref="theadEl">
        <tr>
          <th class="index-col" :title="selectable ? t('trackList.selectHint') : undefined">{{ t("trackList.number") }}</th>
          <th class="title-col" :aria-sort="ariaSort('name')">
            <button v-if="sortable" class="th-sort" type="button" :aria-label="sortLabel(t('trackList.title'))" @click="emit('sort', 'name')">
              {{ t("trackList.title") }}<span class="sort-mark" aria-hidden="true">{{ sortMark("name") }}</span>
            </button>
            <template v-else>{{ t("trackList.title") }}</template>
          </th>
          <th class="artist-col" :aria-sort="ariaSort('artist')">
            <button v-if="sortable" class="th-sort" type="button" :aria-label="sortLabel(t('sort.artist'))" @click="emit('sort', 'artist')">
              {{ t("sort.artist") }}<span class="sort-mark" aria-hidden="true">{{ sortMark("artist") }}</span>
            </button>
            <template v-else>{{ t("sort.artist") }}</template>
          </th>
          <th class="album-col" :aria-sort="ariaSort('album')">
            <button v-if="sortable" class="th-sort" type="button" :aria-label="sortLabel(t('sort.album'))" @click="emit('sort', 'album')">
              {{ t("sort.album") }}<span class="sort-mark" aria-hidden="true">{{ sortMark("album") }}</span>
            </button>
            <template v-else>{{ t("sort.album") }}</template>
          </th>
          <th v-if="showFormat" class="format-col" :aria-sort="ariaSort('format')">
            <button v-if="sortable" class="th-sort" type="button" :aria-label="sortLabel(t('trackList.format'))" @click="emit('sort', 'format')">
              {{ t("trackList.format") }}<span class="sort-mark" aria-hidden="true">{{ sortMark("format") }}</span>
            </button>
            <template v-else>{{ t("trackList.format") }}</template>
          </th>
          <th class="duration-col" :aria-sort="ariaSort('duration')" :aria-label="sortable ? undefined : t('sort.duration')">
            <button v-if="sortable" class="th-sort th-sort-end" type="button" :aria-label="sortLabel(t('sort.duration'))" @click="emit('sort', 'duration')">
              <Clock :size="14" /><span class="sort-mark" aria-hidden="true">{{ sortMark("duration") }}</span>
            </button>
            <Clock v-else :size="14" />
          </th>
        </tr>
      </thead>

      <tbody @keydown="onRowsKeydown">
        <tr v-if="windowStart > 0" class="spacer" aria-hidden="true">
          <td :colspan="columnCount" :style="{ height: windowStart * rowH + 'px' }"></td>
        </tr>
        <tr
          v-for="(track, offset) in renderedTracks"
          :key="track.id"
          class="track-row"
          :class="{
            playing: isPlaying(track),
            selected: isSelected(track),
            unsupported: isUnsupported(track),
            offline: isOffline(track),
          }"
          :data-index="windowStart + offset"
          :aria-rowindex="windowStart + offset + 2"
          :aria-selected="selectable ? isSelected(track) : undefined"
          :tabindex="windowStart + offset === activeIndex ? 0 : -1"
          :draggable="track.id != null"
          @dragstart="onDragStart(track, $event)"
          @dragover="onDragOver($event)"
          @drop="onDrop(track, $event)"
          @click="onRowClick(track, windowStart + offset, $event)"
          @focus="activeIndex = windowStart + offset"
          @contextmenu.prevent="openContextMenu(track, $event)"
        >
          <!-- Index / now-playing indicator -->
          <td class="index-col">
            <AudioLines v-if="isPlaying(track)" :size="16" class="playing-icon" />
            <template v-else>
              <span class="index-number">{{ windowStart + offset + 1 }}</span>
              <Play :size="14" fill="currentColor" class="row-play" />
            </template>
          </td>

          <!-- Title + Cover -->
          <td class="title-col">
            <div class="track-info">
              <div class="cover-wrapper">
                <img
                  :src="coverSrc(track)"
                  class="track-cover"
                  alt=""
                  width="36"
                  height="36"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div class="track-title" :title="displayTitle(track)">{{ displayTitle(track) }}</div>
              <BrandMark
                v-if="isServerPath(track.file_path)"
                :type="serverType(track)"
                :size="12"
                class="server-badge"
                role="img"
                :aria-label="t('sources.onServer')"
              />
              <span v-if="track.isLiked" class="liked-badge" :title="t('miniPlayer.like')">
                <Star :size="12" fill="currentColor" />
              </span>
              <TriangleAlert
                v-if="isUnsupported(track)"
                :size="14"
                class="unsupported-icon"
                :title="t('trackList.unsupported')"
                role="img"
                :aria-label="t('trackList.unsupported')"
              />
            </div>
          </td>

          <!-- Artist -->
          <td class="artist-col" :title="displayArtist(track)">{{ displayArtist(track) }}</td>

          <!-- Album -->
          <td class="album-col" :title="displayAlbum(track)">{{ displayAlbum(track) }}</td>

          <!-- Format -->
          <td v-if="showFormat" class="format-col">
            <FormatBadge :track="track" codec quiet />
          </td>

          <!-- Duration + 3 Dots Button -->
          <td class="duration-col">
            <div class="duration-wrapper">
              <span class="duration-value">
                <span v-if="enhanceStore.isEnhancing(track.id)" class="enhance-progress">
                  <Download v-if="enhanceStore.progress[track.id]?.phase === 'download'" :size="12" />
                  <Sparkles v-else :size="12" />
                  {{ enhancePct(track.id) }}
                </span>
                <span v-else class="duration-text">{{ formatDuration ? formatDuration(track.duration) : track.duration }}</span>
              </span>

              <button
                class="more-btn"
                type="button"
                tabindex="-1"
                aria-haspopup="menu"
                :aria-expanded="openMenuId === track.id"
                :aria-label="t('trackList.moreActions')"
                @click.stop="toggleMenu(track, $event)"
              >
                <Ellipsis :size="18" />
              </button>
            </div>
          </td>
        </tr>
        <tr v-if="windowEnd < tracks.length" class="spacer" aria-hidden="true">
          <td :colspan="columnCount" :style="{ height: (tracks.length - windowEnd) * rowH + 'px' }"></td>
        </tr>
      </tbody>
    </table>

    <!-- DROPDOWN MENU: one per list (rows can be recycled by windowing) -->
    <div
      v-if="menuTrack"
      ref="menuEl"
      class="dropdown-menu"
      role="menu"
      :style="{ top: menuPos.y + 'px', right: menuPos.x + 'px' }"
      @click.stop
      @keydown="onMenuKeydown"
    >
      <button
        v-for="item in buildMenuItems(menuTrack)"
        :key="item.key"
        type="button"
        role="menuitem"
        class="dropdown-item"
        :class="{ danger: item.danger, disabled: item.disabled }"
        :aria-disabled="item.disabled ? 'true' : undefined"
        :title="item.disabledReason || undefined"
        @click.stop="!item.disabled && item.onClick?.()"
      >
        <component :is="item.icon" :size="16" v-bind="item.iconProps" />
        <span class="dropdown-label">{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { TRACKS_MIME, moveIds, setDragChip } from "../utils/dragTracks.js"
import { albumRoute } from "../utils/album.js"
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import { useEnhanceStore } from "../store/enhance.js"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"
import { artistEntries, showArtists } from "../utils/artistLinks.js"
import { isServerPath, parseServerPath } from "../utils/sourcePath.js"
import { useSourcesStore } from "../store/sources.js"
import BrandMark from "./ui/BrandMark.vue"
import { usePlayerStore } from "../store/player.js"
import { useTrackLike } from "../utils/playerUtils.js"
import { describeFormat } from "../utils/audioFormat.js"
import { thumbUrl } from "../utils/thumbUrl.js"
import defaultCover from "../assets/images/default-cover.svg"
import {
  Ellipsis, Heart, Sparkles, ListPlus, ListStart, ListEnd, Trash2, AudioLines, Clock, Play, Star, Download,
  TriangleAlert, Disc3, User, FolderOpen, Pencil,
} from "@lucide/vue"
import FormatBadge from "./ui/FormatBadge.vue"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { useTagEditorStore } from "../store/tagEditor.js"
import { canEditTags } from "../../shared/tagEditing.js"

const { t } = useI18n()
const router = useRouter()
const enhanceStore = useEnhanceStore()
const tagEditor = useTagEditorStore()
const sourcesStore = useSourcesStore()

function serverOf(track) {
  const parsed = parseServerPath(track.file_path)
  return parsed && sourcesStore.servers.find((s) => s.id === parsed.serverId)
}

const serverType = (track) => serverOf(track)?.type || "server"

function isOffline(track) {
  const status = serverOf(track)?.status
  return status === "offline" || status === "signed-out"
}
const enhanceQueue = useEnhanceQueueStore()
const player = usePlayerStore()
const picker = usePlaylistPickerStore()
const { toggleLikedSong } = useTrackLike(player)

const props = defineProps({
  reorderable: { type: Boolean, default: false },
  tracks: { type: Array, default: () => [] },
  currentTrack: Object,
  formatDuration: Function,
  currentPlaylistId: {
    type: [Number, String, null],
    default: null,
  },
  // Column headers become sort buttons (emit "sort" with a SORT_FIELDS key).
  sortable: { type: Boolean, default: false },
  sortField: { type: String, default: "default" },
  sortDirection: { type: String, default: "asc" },
  // Adds the codec / bit-depth / bitrate column.
  showFormat: { type: Boolean, default: false },
  // Ctrl/Shift-click, Space and Ctrl+A select rows; v-model:selected holds track ids.
  selectable: { type: Boolean, default: false },
  selected: { type: Array, default: () => [] },
})

const emit = defineEmits(["reorder", "select", "remove-from-playlist", "sort", "update:selected"])

/* === Windowing: only the rows near the viewport exist in the DOM === */

// Short lists render fully; the library-sized ones are windowed.
const WINDOW_THRESHOLD = 200
const OVERSCAN = 12

const rootEl = ref(null)
const theadEl = ref(null)
const rowH = ref(52) // replaced by the measured height of a real row
const range = ref({ start: 0, end: Infinity })
let scroller = null
let raf = 0
let resizeObserver = null

const windowed = computed(() => props.tracks.length > WINDOW_THRESHOLD)
const windowStart = computed(() => (windowed.value ? Math.min(range.value.start, props.tracks.length) : 0))
const windowEnd = computed(() => (windowed.value ? Math.min(range.value.end, props.tracks.length) : props.tracks.length))
const renderedTracks = computed(() => props.tracks.slice(windowStart.value, windowEnd.value))
const columnCount = computed(() => (props.showFormat ? 6 : 5))

function findScroller(el) {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === "auto" || overflowY === "scroll") return node
  }
  return null
}

// Distance from the scroller's top edge to the first row's top edge.
function firstRowTop() {
  const tbody = rootEl.value?.querySelector("tbody")
  if (!tbody || !scroller) return 0
  return tbody.getBoundingClientRect().top - scroller.getBoundingClientRect().top
}

function updateRange() {
  raf = 0
  if (!windowed.value || !scroller) {
    range.value = { start: 0, end: Infinity }
    return
  }
  const viewport = scroller.clientHeight || window.innerHeight
  const top = firstRowTop()
  const first = Math.floor(-top / rowH.value) - OVERSCAN
  const last = Math.ceil((viewport - top) / rowH.value) + OVERSCAN
  const start = Math.max(0, first)
  const end = Math.min(props.tracks.length, Math.max(last, start + 1))
  if (start !== range.value.start || end !== range.value.end) range.value = { start, end }
}

function scheduleUpdate() {
  if (!raf) raf = requestAnimationFrame(updateRange)
}

function measureRow() {
  const row = rootEl.value?.querySelector("tr.track-row")
  const h = row?.getBoundingClientRect().height
  if (h && h > 20 && Math.abs(h - rowH.value) > 0.5) rowH.value = h
}

onMounted(async () => {
  scroller = findScroller(rootEl.value)
  scroller?.addEventListener("scroll", scheduleUpdate, { passive: true })
  if (typeof ResizeObserver !== "undefined" && scroller) {
    resizeObserver = new ResizeObserver(scheduleUpdate)
    resizeObserver.observe(scroller)
  }
  updateRange()
  await nextTick()
  measureRow()
})

watch(
  () => props.tracks,
  async () => {
    await nextTick()
    updateRange()
    measureRow()
  }
)

/* === Row identity / display helpers === */

function isPlaying(track) {
  return props.currentTrack?.file_path === track.file_path
}

function baseName(path) {
  const file = String(path || "").split(/[\\/]/).pop() || ""
  return file.replace(/\.[a-z0-9]+$/i, "")
}

const displayTitle = (track) => track.title || baseName(track.file_path) || t("labels.noTrackSelected")
const displayArtist = (track) => showArtists(track.artist) || t("labels.unknownArtist")
const displayAlbum = (track) => track.album || t("labels.unknownAlbum")
const coverSrc = (track) => thumbUrl(track.coverDataUrl, 64) || defaultCover

// ALAC imports but cannot be played yet: say so instead of failing silently.
const isUnsupported = (track) => describeFormat(track).codec === "ALAC"

/* === Sorting (header buttons) === */

const sortMark = (field) => (props.sortField === field ? (props.sortDirection === "desc" ? "↓" : "↑") : "")
const ariaSort = (field) =>
  props.sortable
    ? props.sortField === field
      ? props.sortDirection === "desc" ? "descending" : "ascending"
      : "none"
    : undefined
const sortLabel = (column) => t("trackList.sortBy", { column })

/* === Selection === */

const selectedSet = computed(() => new Set(props.selected))
const isSelected = (track) => props.selectable && selectedSet.value.has(track.id)
let anchorIndex = 0

function setSelection(ids) {
  emit("update:selected", ids)
}

function toggleSelected(track, index) {
  const next = new Set(selectedSet.value)
  if (next.has(track.id)) next.delete(track.id)
  else next.add(track.id)
  anchorIndex = index
  setSelection([...next])
}

function selectRange(toIndex) {
  const [a, b] = anchorIndex <= toIndex ? [anchorIndex, toIndex] : [toIndex, anchorIndex]
  setSelection(props.tracks.slice(a, b + 1).map((x) => x.id))
}

function onRowClick(track, index, event) {
  activeIndex.value = index
  if (props.selectable && (event.ctrlKey || event.metaKey)) return toggleSelected(track, index)
  if (props.selectable && event.shiftKey) return selectRange(index)
  if (props.selectable && props.selected.length) setSelection([])
  anchorIndex = index
  emit("select", track)
}

/* === Keyboard: roving tabindex over rows === */

const activeIndex = ref(0)

function ensureVisible(index) {
  if (!scroller) return
  const headerH = theadEl.value?.offsetHeight || 0
  const rowTop = firstRowTop() + index * rowH.value
  if (rowTop < headerH) scroller.scrollTop += rowTop - headerH
  else if (rowTop + rowH.value > scroller.clientHeight) scroller.scrollTop += rowTop + rowH.value - scroller.clientHeight
  updateRange()
}

async function focusRow(index) {
  const i = Math.max(0, Math.min(props.tracks.length - 1, index))
  activeIndex.value = i
  ensureVisible(i)
  await nextTick()
  rootEl.value?.querySelector(`tr.track-row[data-index="${i}"]`)?.focus({ preventScroll: true })
}

/* === Dragging rows: onto a playlist, or within one to reorder === */

function onDragStart(track, event) {
  const ids = selectedSet.value.has(track.id) ? props.selected : [track.id]
  event.dataTransfer.setData(TRACKS_MIME, JSON.stringify(ids))
  event.dataTransfer.effectAllowed = "copyMove"
  setDragChip(event.dataTransfer, ids.length > 1 ? t("songs.selected", { count: ids.length }) : displayTitle(track))
}

function onDragOver(event) {
  if (props.reorderable && event.dataTransfer.types.includes(TRACKS_MIME)) event.preventDefault()
}

function reorder(moving, target) {
  const ids = props.tracks.map((x) => x.id)
  const next = moveIds(ids, moving, target)
  if (next.some((id, i) => id !== ids[i])) emit("reorder", next)
}

function onDrop(track, event) {
  const data = props.reorderable && event.dataTransfer.getData(TRACKS_MIME)
  if (!data) return
  event.preventDefault()
  reorder(JSON.parse(data), track.id)
}

function onRowsKeydown(event) {
  const rowEl = event.target.closest?.("tr.track-row")
  if (!rowEl || event.target.closest(".more-btn")) return
  const index = Number(rowEl.dataset.index)
  const track = props.tracks[index]
  if (!track) return
  const key = event.key
  const move = (to) => {
    event.preventDefault()
    if (props.selectable && event.shiftKey) {
      focusRow(to).then(() => selectRange(activeIndex.value))
    } else focusRow(to)
  }
  // Alt+arrows: the keyboard's version of dragging
  if (props.reorderable && event.altKey && (key === "ArrowUp" || key === "ArrowDown")) {
    event.preventDefault()
    const to = index + (key === "ArrowUp" ? -1 : 1)
    const other = props.tracks[to]
    if (other) {
      reorder([track.id], other.id)
      focusRow(to)
    }
    return
  }
  if (key === "ArrowDown") move(index + 1)
  else if (key === "ArrowUp") move(index - 1)
  else if (key === "PageDown") move(index + 10)
  else if (key === "PageUp") move(index - 10)
  else if (key === "Home") move(0)
  else if (key === "End") move(props.tracks.length - 1)
  else if (key === "Enter") {
    event.preventDefault()
    emit("select", track)
  } else if (key === " ") {
    event.preventDefault()
    if (props.selectable) toggleSelected(track, index)
    else emit("select", track)
  } else if ((key === "a" || key === "A") && (event.ctrlKey || event.metaKey) && props.selectable) {
    event.preventDefault()
    setSelection(props.tracks.map((x) => x.id))
  } else if (key === "Escape") {
    if (openMenuId.value !== null) closeMenu()
    else if (props.selectable && props.selected.length) setSelection([])
  } else if (key === "ContextMenu" || (key === "F10" && event.shiftKey)) {
    event.preventDefault()
    const rect = rowEl.getBoundingClientRect()
    openMenuFor(track, {
      x: Math.max(8, window.innerWidth - rect.left - 240),
      y: rect.bottom,
    })
  }
}

/* === 3 DOTS MENU STATE === */

const openMenuId = ref(null)
const menuPos = ref({ x: 0, y: 0 })
const menuEl = ref(null)
let menuReturnIndex = null

const menuTrack = computed(() => props.tracks.find((x) => x.id === openMenuId.value) ?? null)

async function openMenuFor(track, pos) {
  openMenuId.value = track.id
  menuPos.value = pos
  menuReturnIndex = props.tracks.indexOf(track)
  await nextTick()
  menuPos.value = { ...pos, y: Math.max(8, Math.min(pos.y, window.innerHeight - (menuEl.value?.offsetHeight ?? 0) - 8)) }
  menuEl.value?.querySelector("[role='menuitem']:not([aria-disabled='true'])")?.focus()
}

function toggleMenu(track, event) {
  if (openMenuId.value === track.id) {
    openMenuId.value = null
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  openMenuFor(track, { x: window.innerWidth - rect.right, y: rect.bottom + 6 })
}

// Right-click anywhere on a row opens the same menu at the cursor.
function openContextMenu(track, event) {
  openMenuFor(track, {
    // menu is positioned by its right edge: put its left edge (~210px wide) at the cursor
    x: Math.max(8, window.innerWidth - event.clientX - 210),
    y: event.clientY,
  })
}

function closeMenu({ restoreFocus = false } = {}) {
  openMenuId.value = null
  if (restoreFocus && menuReturnIndex !== null) focusRow(menuReturnIndex)
}

function onMenuKeydown(event) {
  const items = [...menuEl.value.querySelectorAll("[role='menuitem']:not([aria-disabled='true'])")]
  const i = items.indexOf(document.activeElement)
  if (event.key === "ArrowDown") items[(i + 1) % items.length]?.focus()
  else if (event.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus()
  else if (event.key === "Home") items[0]?.focus()
  else if (event.key === "End") items[items.length - 1]?.focus()
  else if (event.key === "Escape") {
    // the menu used this Esc: the page behind it must not also act on it
    event.stopPropagation()
    closeMenu({ restoreFocus: true })
  } else if (event.key === "Tab") closeMenu()
  else return
  event.preventDefault()
}

function openPicker(track) {
  closeMenu()
  picker.show(track)
}

const ENHANCE_REASON_KEYS = {
  lossless: "lossless",
  "unsupported-format": "unsupportedFormat",
  "already-enhanced": "alreadyEnhanced",
  busy: "busy",
  platform: "platform",
}

function enhanceTrack(track) {
  closeMenu()
  enhanceStore.enhance(track)
}

function enhancePct(id) {
  const p = enhanceStore.progress[id]
  if (!p) return ""
  return p.pct == null ? "" : `${p.pct}%`
}

function removeFromPlaylist(track) {
  emit("remove-from-playlist", {
    track,
    playlistId: props.currentPlaylistId,
  })
  // send remove track notif
  window.api.showToast?.(t("trackList.trackRemoved", { title: track.title || "Track" }), "success")
  closeMenu()
}

function goTo(path) {
  closeMenu()
  router.push(path)
}

function enqueue(track, next) {
  closeMenu()
  player.enqueueTrack(track, { next })
}

// Declarative menu-item list: adding a future operation means pushing one
// object here, not writing a new template block.
function buildMenuItems(track) {
  const elig = getEnhanceEligibility(track, {
    platformSupported: enhanceQueue.engine?.supported !== false,
    busy: enhanceStore.isEnhancing(track.id),
  })
  const items = [
    {
      key: "like",
      label: track.isLiked ? t("miniPlayer.unlike") : t("miniPlayer.like"),
      icon: Heart,
      iconProps: { fill: track.isLiked ? "currentColor" : "none" },
      onClick: () => {
        toggleLikedSong(track)
        closeMenu()
      },
    },
    // a server song has no file to enhance, so the entry is not offered at all
    ...(isServerPath(track.file_path)
      ? []
      : [
          {
            key: "enhance",
            label: t("enhance.enhanceToFlac"),
            icon: Sparkles,
            disabled: !elig.ok,
            disabledReason: elig.ok ? undefined : t(`enhance.disabled.${ENHANCE_REASON_KEYS[elig.reason]}`),
            onClick: () => enhanceTrack(track),
          },
        ]),
    ...(isUnsupported(track)
      ? []
      : [
          { key: "play-next", label: t("trackList.playNext"), icon: ListStart, onClick: () => enqueue(track, true) },
          { key: "add-to-queue", label: t("trackList.addToQueue"), icon: ListEnd, onClick: () => enqueue(track, false) },
        ]),
    {
      key: "add-to-playlist",
      label: t("playlistPicker.title"),
      icon: ListPlus,
      onClick: () => openPicker(track),
    },
  ]

  if (canEditTags(track)) {
    items.push({
      key: "edit-info",
      label: t("tagEditor.heading"),
      icon: Pencil,
      onClick: () => {
        closeMenu()
        tagEditor.show(track)
      },
    })
  }

  if (track.album) {
    items.push({
      key: "go-album",
      label: t("trackList.goToAlbum"),
      icon: Disc3,
      onClick: () => goTo(albumRoute(track)),
    })
  }
  if (track.artist_id) {
    for (const { key, label, run } of artistEntries(t, router, track)) {
      items.push({ key, label, icon: User, onClick: () => (closeMenu(), run()) })
    }
  }
  if (track.file_path && !isServerPath(track.file_path) && window.api.revealInFolder) {
    items.push({
      key: "reveal",
      label: t("trackList.showInFolder"),
      icon: FolderOpen,
      onClick: () => {
        closeMenu()
        window.api.revealInFolder(track.file_path)
      },
    })
  }

  if (props.currentPlaylistId) {
    items.push({
      key: "remove-from-playlist",
      label: t("trackList.removeFromPlaylist"),
      icon: Trash2,
      danger: true,
      onClick: () => removeFromPlaylist(track),
    })
  }

  return items
}

function onDocumentClick() {
  closeMenu()
}

onMounted(() => {
  document.addEventListener("click", onDocumentClick)
})

onUnmounted(() => {
  document.removeEventListener("click", onDocumentClick)
  scroller?.removeEventListener("scroll", scheduleUpdate)
  resizeObserver?.disconnect()
  if (raf) cancelAnimationFrame(raf)
})
</script>

<style scoped>
/* Container: its width (not the window's) decides which columns survive */
.list-view {
  width: 100%;
  position: relative;
  container-type: inline-size;
}

/* Table */
.track-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
}

.track-table th {
  position: sticky;
  top: calc(var(--space-5) * -1);
  z-index: 2;
  background: var(--surface-1);
  text-align: left;
  padding: 8px 12px;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  text-transform: lowercase;
  letter-spacing: 0.04em;
  border-bottom: 1px solid var(--border-subtle);
}

.th-sort {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  cursor: pointer;
  transition: color var(--dur-fast) var(--ease-out);
}

.th-sort:hover,
th[aria-sort="ascending"] .th-sort,
th[aria-sort="descending"] .th-sort {
  color: var(--text-primary);
}

.th-sort:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  border-radius: var(--radius-sm);
}

.sort-mark {
  display: inline-block;
  min-width: 1ch;
}

.track-table td {
  height: 52px;
  padding: 7px 12px;
  font-size: var(--font-size-sm);
  vertical-align: middle;
  border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 70%, transparent);
}

.track-table td[colspan] {
  padding: 0;
  border: none;
}

.track-table tbody tr:last-child td {
  border-bottom-color: transparent;
}

.track-table tbody td:first-child {
  border-radius: var(--radius-md) 0 0 var(--radius-md);
}

.track-table tbody td:last-child {
  border-radius: 0 var(--radius-md) var(--radius-md) 0;
}

/* Columns */
.index-col {
  width: 56px;
  text-align: center !important;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  position: relative;
}

/* number swaps for a play glyph on hover or keyboard focus */
.row-play {
  position: absolute;
  inset: 0;
  margin: auto;
  color: var(--text-primary);
  opacity: 0;
  transform: scale(0.7);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.index-number {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.track-row:hover .row-play,
.track-row:focus-visible .row-play {
  opacity: 1;
  transform: scale(1);
}

.track-row:hover .index-number,
.track-row:focus-visible .index-number {
  opacity: 0;
}

.playing-icon {
  color: var(--accent);
}

.title-col {
  width: 30%;
}

.artist-col {
  width: 20%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.album-col {
  width: 22%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

/* the clock header right-aligns over the durations (the row's ... button sits past them) */
th.duration-col {
  text-align: right;
  padding-right: calc(12px + 30px);
}

.format-col {
  width: 216px;
  overflow: hidden;
  white-space: nowrap;
}

.duration-col {
  width: 124px;
  position: relative;
  white-space: nowrap;
}

/* Narrow containers drop the least important columns first: album, then artist and format */
@container (max-width: 1000px) {
  .format-col {
    width: 96px;
  }

  .format-col :deep(.detail) {
    display: none;
  }
}

@container (max-width: 820px) {
  .album-col {
    display: none;
  }
}

@container (max-width: 620px) {
  .artist-col,
  .format-col {
    display: none;
  }
}

.duration-wrapper {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  width: 100%;
}

.enhance-progress {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--accent);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.duration-value {
  display: flex;
  align-items: center;
  gap: 8px;
}

.liked-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--radius-full);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  flex-shrink: 0;
}

.duration-text {
  min-width: 38px;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

/* Track Row */
.track-row {
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}

.track-row:focus-visible {
  outline: none;
}

.track-row:focus-visible td {
  background-color: var(--surface-2);
}

.track-row:focus-visible td:first-child {
  box-shadow: inset 0 0 0 2px var(--focus-ring);
  border-radius: var(--radius-md) 0 0 var(--radius-md);
}

.track-row.unsupported .track-title,
.track-row.unsupported .artist-col,
.track-row.unsupported .album-col {
  opacity: 0.6;
}

.unsupported-icon {
  flex: none;
  color: var(--meter-mid);
}

/* Track Info */
.track-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.cover-wrapper {
  position: relative;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
}

.track-cover {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: var(--radius-sm);
  box-shadow: 0 0 0 1px var(--border-subtle);
}

.track-title {
  flex: 1;
  min-width: 0;

  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  font-size: var(--font-size-sm);
  font-weight: 500;
  letter-spacing: -0.005em;
  color: var(--text-primary);
}

/* === 3 DOTS BUTTON === */
.more-btn {
  width: 28px;
  height: 28px;

  display: flex;
  align-items: center;
  justify-content: center;

  background: transparent;
  border: none;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);

  margin-left: 2px;
  cursor: pointer;
  flex-shrink: 0;

  transition:
    color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out);
}

.more-btn:hover {
  color: var(--text-primary);
  background-color: var(--surface-3);
}

.more-btn:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

/* === DROPDOWN MENU === */

.dropdown-menu {
  position: fixed;
  min-width: 200px;
  background: var(--surface-glass);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border-radius: var(--radius-md);
  padding: 6px;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  box-shadow: var(--shadow-float);
  z-index: 9999;
  animation: rise-in var(--dur-fast) var(--ease-out);
}

.dropdown-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: none;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.dropdown-item:hover,
.dropdown-item:focus-visible {
  background: var(--hover-bg);
  outline: none;
}

.dropdown-item:focus-visible {
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.dropdown-item.danger {
  color: var(--danger);
}

.dropdown-item.disabled {
  color: var(--text-tertiary);
  cursor: not-allowed;
}

.dropdown-label {
  flex: 1;
  white-space: nowrap;
}

/* Hover, selected and playing states (neutral fills; the playing row is marked by its icon and accent title) */
.track-table tbody tr td {
  background-color: transparent;
}

.track-table tbody tr.track-row:hover td {
  background-color: var(--surface-2);
}

.track-row:active td {
  background-color: var(--surface-3);
}

.track-row.selected td {
  background-color: var(--surface-3);
}

.track-row.playing td {
  background-color: color-mix(in srgb, var(--accent) 16%, var(--surface-1));
  transition: background-color var(--dur-slow) var(--ease-out);
}

.track-row.playing.selected td {
  background-color: color-mix(in srgb, var(--accent) 18%, var(--surface-3));
}

.track-row.playing .track-title {
  color: var(--accent);
  font-weight: 700;
}

.track-row:hover .track-cover {
  transform: scale(1.06);
}

.track-cover {
  transition: transform var(--dur-base) var(--ease-out);
}
.server-badge {
  flex: none;
  color: var(--text-tertiary);
}

.track-row.offline {
  opacity: 0.45;
}
</style>
