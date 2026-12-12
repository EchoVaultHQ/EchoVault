<template>
  <div class="list-view" @contextmenu.prevent>
    <table class="track-table">
      <thead>
        <tr>
          <th class="index-col">{{ t("trackList.number") }}</th>
          <th class="title-col">{{ t("trackList.title") }}</th>
          <th class="artist-col">{{ t("sort.artist") }}</th>
          <th class="album-col">{{ t("sort.album") }}</th>
          <th class="duration-col" :aria-label="t('sort.duration')"><Clock :size="14" /></th>
        </tr>
      </thead>

      <tbody>
        <tr v-for="(track, index) in tracks" :key="track.id" class="track-row"
          :class="{ playing: currentTrack?.file_path === track.file_path }" @click="$emit('select', track)"
          @contextmenu.prevent="openContextMenu(track, $event)">
          <!-- Index / now-playing indicator -->
          <td class="index-col">
            <AudioLines v-if="currentTrack?.file_path === track.file_path" :size="16" class="playing-icon" />
            <template v-else>
              <span class="index-number">{{ index + 1 }}</span>
              <Play :size="14" fill="currentColor" class="row-play" />
            </template>
          </td>

          <!-- Title + Cover -->
          <td class="title-col">
            <div class="track-info">
              <div class="cover-wrapper">
                <img v-if="track.coverDataUrl" :src="track.coverDataUrl" class="track-cover" :alt="track.title" />
                <img v-else src="../assets/images/default-cover.svg" class="track-cover" :alt="track.title" />
              </div>
              <div class="track-title">{{ track.title }}</div>
            </div>
          </td>

          <!-- Artist -->
          <td class="artist-col">{{ track.artist }}</td>

          <!-- Album -->
          <td class="album-col">{{ track.album }}</td>

          <!-- Duration + 3 Dots Button -->
          <td class="duration-col">
            <div class="duration-wrapper">
              <span class="duration-value">
                <span class="liked-badge-slot">
                  <span v-if="track.isLiked" class="liked-badge" :title="t('miniPlayer.like')">
                    <i class="fa-solid fa-star"></i>
                  </span>
                </span>
                <span v-if="enhanceStore.isEnhancing(track.id)" class="enhance-progress">
                  {{ enhanceLabel(track.id) }}
                </span>
                <span v-else class="duration-text">{{ formatDuration(track.duration) }}</span>
              </span>

              <button class="more-btn" @click.stop="toggleMenu(track.id, $event)">
                <Ellipsis :size="18" />
              </button>
            </div>

            <!-- DROPDOWN MENU -->
            <div v-if="openMenuId === track.id" class="dropdown-menu"
              :style="{ top: menuPos.y + 'px', right: menuPos.x + 'px' }">
              <div v-for="item in buildMenuItems(track)" :key="item.key" class="dropdown-item"
                :class="{ danger: item.danger, disabled: item.disabled }"
                :title="item.disabledReason || undefined"
                @click.stop="!item.disabled && item.onClick?.()">
                <component :is="item.icon" :size="16" v-bind="item.iconProps" />
                <span class="dropdown-label">{{ item.label }}</span>
              </div>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from "vue"
import { useI18n } from "vue-i18n"
import { useEnhanceStore } from "../store/enhance.js"
import { useEnhanceQueueStore } from "../store/enhanceQueue.js"
import { getEnhanceEligibility } from "../../shared/enhanceEligibility.js"
import { usePlayerStore } from "../store/player.js"
import { useTrackLike } from "../utils/playerUtils.js"
import { Ellipsis, Heart, Sparkles, ListPlus, Trash2, AudioLines, Clock, Play } from "@lucide/vue"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"

const { t } = useI18n()
const enhanceStore = useEnhanceStore()
const enhanceQueue = useEnhanceQueueStore()
const player = usePlayerStore()
const picker = usePlaylistPickerStore()
const { toggleLikedSong } = useTrackLike(player)

const props = defineProps({
  tracks: Array,
  currentTrack: Object,
  formatDuration: Function,
  currentPlaylistId: {
    type: [Number, String, null],
    default: null,
  },
})

const emit = defineEmits(["select", "remove-from-playlist"])

/* === 3 DOTS MENU STATE === */

const openMenuId = ref(null)
const menuPos = ref({ x: 0, y: 0 })

function toggleMenu(id, event) {
  if (openMenuId.value === id) {
    openMenuId.value = null
    return
  }
  openMenuId.value = id

  const rect = event.target.getBoundingClientRect()
  menuPos.value = {
    x: window.innerWidth - rect.right,
    y: rect.bottom + 6,
  }
}

// Right-click anywhere on a row opens the same menu at the cursor.
function openContextMenu(track, event) {
  openMenuId.value = track.id
  menuPos.value = {
    // menu is positioned by its right edge: put its left edge (~210px wide) at the cursor
    x: Math.max(8, window.innerWidth - event.clientX - 210),
    y: Math.min(event.clientY, window.innerHeight - 190),
  }
}

function closeMenu() {
  openMenuId.value = null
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

function enhanceLabel(id) {
  const p = enhanceStore.progress[id]
  if (!p) return ""
  const icon = p.phase === "download" ? "⬇" : "✨"
  return p.pct == null ? icon : `${icon} ${p.pct}%`
}

function removeFromPlaylist(track) {
  emit("remove-from-playlist", {
    track,
    playlistId: props.currentPlaylistId,
  })
  // send remove track notif
  window.api.showToast?.(
    `"${track.title || "Track"}" has been removed from the playlist.`,
    "success"
  )
  closeMenu()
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
    {
      key: "enhance",
      label: t("enhance.enhanceToFlac"),
      icon: Sparkles,
      disabled: !elig.ok,
      disabledReason: elig.ok ? undefined : t(`enhance.disabled.${ENHANCE_REASON_KEYS[elig.reason]}`),
      onClick: () => enhanceTrack(track),
    },
    {
      key: "add-to-playlist",
      label: t("playlistPicker.title"),
      icon: ListPlus,
      onClick: () => openPicker(track),
    },
  ]

  if (props.currentPlaylistId) {
    items.push({
      key: "remove-from-playlist",
      label: "Remove from this playlist",
      icon: Trash2,
      danger: true,
      onClick: () => removeFromPlaylist(track),
    })
  }

  return items
}

onMounted(() => {
  document.addEventListener("click", closeMenu)
})

onUnmounted(() => {
  document.removeEventListener("click", closeMenu)
})
</script>

<style scoped>
/* Container */
.list-view {
  width: 100%;
  position: relative;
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
  background: color-mix(in srgb, var(--surface-1) 88%, transparent);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  text-align: left;
  padding: 8px 12px;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  text-transform: lowercase;
  letter-spacing: 0.04em;
  border-bottom: 1px solid var(--border-subtle);
}

.track-table td {
  padding: 8px 12px;
  font-size: var(--font-size-sm);
  vertical-align: middle;
  border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 70%, transparent);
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

/* number swaps for a play glyph on hover */
.row-play {
  position: absolute;
  inset: 0;
  margin: auto;
  color: var(--text-primary);
  opacity: 0;
  transform: scale(0.7);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-spring);
}

.index-number {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.track-row:hover .row-play {
  opacity: 1;
  transform: scale(1);
}

.track-row:hover .index-number {
  opacity: 0;
}

.playing-icon {
  color: var(--accent);
}

.title-col {
  width: 38%;
}

.artist-col {
  width: 21%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}

.album-col {
  width: 17%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
}

.duration-col {
  width: 90px;
  position: relative;
  white-space: nowrap;
}

.duration-wrapper {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}

.enhance-progress {
  color: var(--accent);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.duration-value {
  display: flex;
  align-items: center;
  gap: 8px;
}

.liked-badge-slot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  flex-shrink: 0;
}

.liked-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--radius-full);
  /* gold star on a soft tinted chip: readable on every theme, whatever the accent */
  --star: #f2c14e;
  background: color-mix(in srgb, var(--star) 14%, var(--surface-1));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--star) 35%, transparent);
  color: var(--star);
  font-size: 10px;
  flex-shrink: 0;
  animation: rise-in var(--dur-base) var(--ease-spring);
}

.duration-text {
  min-width: 38px;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

/* Track Row */
.track-row {
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
  animation: fade-in var(--dur-slow) var(--ease-out) backwards;
}

.track-row:nth-child(2) { animation-delay: 30ms; }
.track-row:nth-child(3) { animation-delay: 60ms; }
.track-row:nth-child(4) { animation-delay: 90ms; }
.track-row:nth-child(5) { animation-delay: 120ms; }
.track-row:nth-child(6) { animation-delay: 150ms; }
.track-row:nth-child(7) { animation-delay: 180ms; }
.track-row:nth-child(8) { animation-delay: 210ms; }
.track-row:nth-child(n + 9) { animation-delay: 240ms; }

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
  color: var(--muted-text);

  margin-left: 2px;

  cursor: pointer;

  opacity: .75;

  flex-shrink: 0;

  transition: .2s;
}

.more-btn:hover {
  opacity: 1;
  color: var(--accent);
  background-color: var(--hover-bg);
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
  box-shadow: var(--shadow-float);
  z-index: 9999;
  animation: rise-in var(--dur-fast) var(--ease-out);
}

.dropdown-item {
  padding: 9px 10px;
  border-radius: var(--radius-sm);
  font-size: 14px;
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
}

.dropdown-item:hover {
  background: var(--hover-bg);
}

.dropdown-item.danger {
  color: #ff4a4a;
}

.dropdown-item.disabled {
  color: var(--muted-text);
  cursor: not-allowed;
}

.dropdown-label {
  flex: 1;
  white-space: nowrap;
}

/* Alternating row backgrounds */
.track-table tbody tr td {
  background-color: transparent;
}

/* Hover and active states */
.track-table tbody tr.track-row:hover td {
  background-color: var(--surface-2);
}

.track-row:active td {
  background-color: var(--surface-3);
}

.track-row.playing td {
  background-color: color-mix(in srgb, var(--accent) 16%, var(--surface-1));
  color: var(--text-color);
  transition: background-color 0.3s;
}

.track-row.playing .artist-col,
.track-row.playing .duration-text {
  color: var(--text-primary);
  opacity: 0.85;
}

.track-row.playing .track-title {
  color: var(--accent);
}

.track-row.playing td:first-child {
  box-shadow: inset 2px 0 0 var(--accent);
}

.track-cover {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.07);
  transition: transform var(--dur-base) var(--ease-out);
}

.track-row:hover .track-cover {
  transform: scale(1.06);
}

.track-card.playing {
  outline: 2px solid var(--accent);
  background: var(--hover-bg);
  transition: background 0.3s;
}
</style>
