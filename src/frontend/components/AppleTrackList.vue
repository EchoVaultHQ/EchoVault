<template>
  <div class="apple-tracks" :class="{ 'no-art': !showArt }" @keydown="onKeydown">
    <div class="grid head" aria-hidden="true">
      <span class="c-index">{{ t("trackList.number") }}</span>
      <span class="c-title">{{ t("trackList.title") }}</span>
      <span v-if="showAlbum" class="c-album">{{ t("sort.album") }}</span>
      <span class="c-quality">{{ t("trackList.format") }}</span>
      <span class="c-end"><Clock :size="14" /></span>
    </div>

    <div
      v-for="(song, idx) in tracks"
      :key="rowKey(song)"
      class="grid row"
      :class="{ playing: isPlaying(song), paused: isPlaying(song) && !player.isPlaying }"
      @contextmenu.prevent="openMenuAt(song, $event.clientX, $event.clientY)"
    >
      <button
        type="button"
        class="main"
        :data-row="idx"
        :aria-label="t('apple.playTrack', { title: song.title })"
        :aria-current="isPlaying(song) ? 'true' : undefined"
        @click="emit('play', idx)"
      >
        <span class="c-index">
          <span v-if="isPlaying(song)" class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
          <span v-else class="index-number">{{ numbered ? idx + 1 : "" }}</span>
          <Play class="row-play" :size="16" fill="currentColor" aria-hidden="true" />
        </span>
        <span class="c-title">
          <Cover v-if="showArt" class="thumb" :src="coverOf(song)" alt="" :size="44" radius="sm" :thumb-width="96" />
          <span class="meta">
            <span class="title">{{ song.title }}</span>
            <span class="sub">{{ song.artist }}</span>
          </span>
        </span>
        <span v-if="showAlbum" class="c-album">{{ song.album }}</span>
        <span class="c-quality">
          <span v-if="tierOf(song)" class="quality" :class="`tier-${tierOf(song)}`">
            {{ t(`apple.badge.${tierOf(song)}`) }}
          </span>
        </span>
      </button>

      <span class="c-end">
        <span class="actions">
          <IconButton
            :label="t('apple.moreActions')"
            :aria-expanded="menu?.song === song ? 'true' : undefined"
            @click="openMenuFrom(song, $event)"
          >
            <Ellipsis :size="16" />
          </IconButton>
        </span>
        <span class="love" :class="{ on: isLoved(song) }">
          <IconButton
            v-if="catalogIdOf(song)"
            :label="isLoved(song) ? t('apple.loved') : t('apple.love')"
            :active="isLoved(song)"
            @click="love(song)"
          >
            <Heart :size="16" :fill="isLoved(song) ? 'currentColor' : 'none'" />
          </IconButton>
        </span>
        <span class="duration">{{ song.duration ? formatTime(song.duration) : "" }}</span>
      </span>
    </div>

    <AppleTrackMenu
      v-if="menu"
      :key="menuKey"
      :song="menu.song"
      :x="menu.x"
      :y="menu.y"
      :loved="isLoved(menu.song)"
      @close="menu = null"
      @queue="(next) => queue(menu.song, next)"
      @love="love(menu.song)"
      @open-card="(card) => emit('open-card', card)"
    />
  </div>
</template>

<script setup>
import { ref } from "vue"
import { useI18n } from "vue-i18n"
import { Clock, Ellipsis, Heart, Play } from "@lucide/vue"
import { useAppleStore } from "../store/apple.js"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"
import Cover from "./ui/Cover.vue"
import IconButton from "./ui/IconButton.vue"
import AppleTrackMenu from "./AppleTrackMenu.vue"

defineProps({
  tracks: { type: Array, required: true },
  numbered: { type: Boolean, default: false },
  showAlbum: { type: Boolean, default: true },
  // Album pages already show the cover in the hero; repeating it per row is noise.
  showArt: { type: Boolean, default: true },
})
const emit = defineEmits(["play", "open-card"])

// One menu for the whole list: opened from the row's "..." button or a right-click.
const menu = ref(null)
let menuKey = 0
function openMenuAt(song, x, y) {
  menuKey++
  menu.value = { song, x, y }
}
function openMenuFrom(song, event) {
  const rect = event.currentTarget.getBoundingClientRect()
  openMenuAt(song, rect.right - 288, rect.bottom + 6)
}

const { t } = useI18n()
const appleStore = useAppleStore()
const player = usePlayerStore()

// A playlist can hold the same song twice, so ids are not unique row keys
// (duplicates leave stale rows behind on re-sort). Key on the entry itself.
const keys = new WeakMap()
let lastKey = 0
function rowKey(song) {
  if (!keys.has(song)) keys.set(song, ++lastKey)
  return keys.get(song)
}

const coverOf = (song) => (song.cover ? `echovault://${song.cover}` : "")
const catalogIdOf = (song) => appleStore.catalogIdOf(song)
const isLoved = (song) => appleStore.isLoved(song)
const isPlaying = (song) => Boolean(song.file_path) && player.currentTrack?.file_path === song.file_path

function tierOf(song) {
  const traits = song.audioTraits || []
  if (traits.includes("hi-res-lossless")) return "hires"
  if (traits.includes("lossless")) return "lossless"
  return ""
}

function toast(message, type = "info") {
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type } }))
}

async function queue(song, next) {
  await player.enqueueTrack(song, { next })
  toast(next ? t("apple.queuedNext", { title: song.title }) : t("apple.queuedEnd", { title: song.title }), "success")
}

async function love(song) {
  const removing = isLoved(song)
  try {
    const ok = removing ? await appleStore.unloveSong(song) : await appleStore.loveSong(song)
    if (ok) {
      song.isLiked = !removing
      if (isPlaying(song)) player.currentTrack.isLiked = !removing
      toast(t(removing ? "apple.unlovedToast" : "apple.lovedToast", { title: song.title }), "success")
    }
    else toast(t(removing ? "apple.errors.unlove" : "apple.errors.love"), "error")
  } catch (err) {
    window.api?.warn?.(`apple :: ${removing ? "unlove" : "love"} failed: ${err?.message || err}`)
    toast(t(removing ? "apple.errors.unlove" : "apple.errors.love"), "error")
  }
}

function onKeydown(e) {
  const btn = e.target.closest?.(".main")
  if (!btn) return
  const dir = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const i = Number(btn.dataset.row) + dir
  e.currentTarget.querySelector(`.main[data-row="${i}"]`)?.focus()
}
</script>

<style scoped>
.apple-tracks {
  --cols: 52px minmax(0, 1.2fr) minmax(0, 0.8fr) 88px;
  --end: 152px;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
}

.grid {
  display: grid;
  grid-template-columns: var(--cols) var(--end);
  align-items: center;
}

.head {
  padding: 0 var(--space-2);
  height: 32px;
  margin-bottom: var(--space-1);
  color: var(--text-tertiary);
  font-size: var(--font-size-xs);
  font-weight: 500;
  border-bottom: 1px solid var(--border-subtle);
}

.head > span {
  padding: 0 var(--space-3);
}

.head .c-index {
  text-align: center;
  padding: 0;
}

.head .c-end {
  padding-right: var(--space-4);
}

.row {
  position: relative;
  padding: 0 var(--space-2);
  min-height: 60px;
  /* Skip drawing offscreen rows; playlists can hold thousands. */
  content-visibility: auto;
  contain-intrinsic-size: auto 60px;
  border-radius: var(--radius-lg);
  transition: background var(--dur-fast) var(--ease-out);
}

.no-art .row {
  min-height: 52px;
}

.row:hover,
.row:focus-within {
  background: var(--surface-2);
}

.row.playing {
  background: color-mix(in srgb, var(--accent) 11%, var(--surface-1));
}

.main {
  grid-column: 1 / -2;
  display: grid;
  grid-template-columns: subgrid;
  align-items: center;
  align-self: stretch;
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.main:focus-visible {
  outline-offset: -2px;
  border-radius: var(--radius-lg);
}

/* Index cell: number at rest, play glyph on hover, equaliser while playing. */
.c-index {
  position: relative;
  display: grid;
  place-items: center;
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.row-play {
  position: absolute;
  color: var(--text-primary);
  opacity: 0;
  transform: scale(0.7);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.index-number,
.eq {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.row:hover .row-play,
.main:focus-visible .row-play {
  opacity: 1;
  transform: scale(1);
}

.row:hover .index-number,
.row:hover .eq,
.main:focus-visible .index-number,
.main:focus-visible .eq {
  opacity: 0;
}

.eq {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  width: 14px;
  height: 14px;
}

.eq i {
  flex: 1;
  height: 100%;
  border-radius: 1px;
  background: var(--accent);
  transform-origin: bottom;
  animation: eq-bar 900ms var(--ease-in-out) infinite alternate;
}

.eq i:nth-child(1) { animation-duration: 760ms; }
.eq i:nth-child(2) { animation-duration: 540ms; animation-delay: -200ms; }
.eq i:nth-child(3) { animation-duration: 920ms; animation-delay: -420ms; }

.row.paused .eq i {
  animation-play-state: paused;
  transform: scaleY(0.3);
}

@keyframes eq-bar {
  from { transform: scaleY(0.25); }
  to { transform: scaleY(1); }
}

:root[data-motion="reduced"] .eq i {
  animation: none;
  transform: scaleY(0.7);
}

@media (prefers-reduced-motion: reduce) {
  .eq i {
    animation: none;
    transform: scaleY(0.7);
  }
}

.c-title {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  padding: 0 var(--space-3);
}

.thumb {
  flex: none;
}

.meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.title,
.sub,
.main .c-album {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title {
  font-size: var(--font-size-md, 0.9375rem);
  font-weight: 500;
  letter-spacing: -0.005em;
}

.row.playing .title {
  color: var(--accent);
}

.sub {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.main .c-album {
  padding: 0 var(--space-3);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.c-quality {
  padding: 0 var(--space-3);
}

/* Plain lossless is the baseline, so it is a quiet word, not a box. Only
   hi-res earns the meter colour. The catalog gives no bit depth or sample
   rate at browse time, so no numbers. */
.quality {
  font-size: var(--font-size-xs);
  font-weight: 500;
  color: var(--text-tertiary);
  white-space: nowrap;
}

.quality.tier-hires {
  color: var(--meter-low);
}

.c-end {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-right: var(--space-3);
}

/* Queue actions appear on hover; the heart keeps its own slot so a loved
   track stays visible, and the duration never moves. */
.actions {
  display: flex;
  opacity: 0;
  transform: translateX(6px);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.row:hover .actions,
.row:focus-within .actions {
  opacity: 1;
  transform: none;
}

.love {
  width: 36px;
  display: grid;
  place-items: center;
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.row:hover .love,
.row:focus-within .love,
.love.on {
  opacity: 1;
}

.duration {
  width: 56px;
  text-align: right;
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
}

/* Container width, not the window's, decides which columns survive. */
@container (max-width: 760px) {
  .apple-tracks {
    --cols: 52px minmax(0, 1fr) 88px;
  }

  .c-album {
    display: none !important;
  }
}

@container (max-width: 520px) {
  .apple-tracks {
    --cols: 44px minmax(0, 1fr);
    --end: 100px;
  }

  .c-quality {
    display: none !important;
  }
}
</style>
