<template>
  <div class="apple-tracks" @keydown="onKeydown">
    <div class="grid head" aria-hidden="true">
      <span class="c-index">{{ t("trackList.number") }}</span>
      <span class="c-title">{{ t("trackList.title") }}</span>
      <span v-if="showAlbum" class="c-album">{{ t("sort.album") }}</span>
      <span class="c-quality">{{ t("trackList.format") }}</span>
      <span class="c-end"><Clock :size="14" /></span>
    </div>

    <div
      v-for="(song, idx) in tracks"
      :key="song.apple_id || song.file_path || idx"
      class="grid row"
      :class="{ playing: isPlaying(song) }"
      :style="{ '--i': Math.min(idx, 14) }"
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
          <AudioLines v-if="isPlaying(song)" class="playing-icon" :size="14" aria-hidden="true" />
          <template v-else>
            <span class="index-number">{{ numbered ? idx + 1 : "" }}</span>
            <Play class="row-play" :size="14" fill="currentColor" aria-hidden="true" />
          </template>
        </span>
        <span class="c-title">
          <Cover class="thumb" :src="coverOf(song)" alt="" :size="40" radius="sm" :thumb-width="64" />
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
          <IconButton :label="t('apple.playNext')" @click="queue(song, true)">
            <ListStart :size="16" />
          </IconButton>
          <IconButton :label="t('apple.addToQueue')" @click="queue(song, false)">
            <ListEnd :size="16" />
          </IconButton>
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
  </div>
</template>

<script setup>
import { useI18n } from "vue-i18n"
import { AudioLines, Clock, Heart, ListEnd, ListStart, Play } from "@lucide/vue"
import { useAppleStore } from "../store/apple.js"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"
import Cover from "./ui/Cover.vue"
import IconButton from "./ui/IconButton.vue"

defineProps({
  tracks: { type: Array, required: true },
  numbered: { type: Boolean, default: false },
  showAlbum: { type: Boolean, default: true },
})
const emit = defineEmits(["play"])

const { t } = useI18n()
const appleStore = useAppleStore()
const player = usePlayerStore()

const coverOf = (song) => (song.cover ? `echovault://${song.cover}` : "")
const catalogIdOf = (song) => appleStore.catalogIdOf(song)
const isLoved = (song) => appleStore.lovedIds.includes(catalogIdOf(song))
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
  if (isLoved(song)) return
  try {
    const ok = await appleStore.loveSong(song)
    if (ok) {
      song.isLiked = true
      if (isPlaying(song)) player.currentTrack.isLiked = true
      toast(t("apple.lovedToast", { title: song.title }), "success")
    }
    else toast(t("apple.errors.love"), "error")
  } catch (err) {
    window.api?.warn?.(`apple :: love failed: ${err?.message || err}`)
    toast(t("apple.errors.love"), "error")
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
  --cols: 56px minmax(0, 1fr) minmax(0, 0.7fr) 96px;
  --end: 176px;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  width: 100%;
}

.grid {
  display: grid;
  grid-template-columns: var(--cols) var(--end);
  align-items: center;
}

.head {
  padding: 0 var(--space-2);
  height: 36px;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  text-transform: lowercase;
  border-bottom: 1px solid var(--border-subtle);
}

.head > span {
  padding: 0 var(--space-3);
}

.head .c-index {
  text-align: center;
  padding: 0;
}

.row {
  position: relative;
  padding: 0 var(--space-2);
  min-height: 52px;
  border-radius: var(--radius-md);
  border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 70%, transparent);
  transition: background var(--dur-fast) var(--ease-out);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 30ms);
}

.row:hover,
.row:focus-within {
  background: var(--surface-2);
  border-bottom-color: transparent;
}

.main {
  grid-column: 1 / -2;
  display: grid;
  grid-template-columns: subgrid;
  align-items: center;
  min-height: 52px;
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.main:focus-visible {
  outline-offset: -2px;
  border-radius: var(--radius-md);
}

.c-index {
  position: relative;
  display: grid;
  place-items: center;
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
}

.row-play {
  position: absolute;
  color: var(--text-primary);
  opacity: 0;
  transform: scale(0.7);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.index-number {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.row:hover .row-play,
.main:focus-visible .row-play {
  opacity: 1;
  transform: scale(1);
}

.row:hover .index-number,
.main:focus-visible .index-number {
  opacity: 0;
}

.playing-icon {
  color: var(--accent);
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
  font-size: var(--font-size-sm);
  font-weight: 500;
}

.row.playing .title {
  color: var(--accent);
}

.sub {
  font-size: var(--font-size-xs);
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

/* Plain lossless is the baseline here, so it stays neutral and only hi-res
   carries the meter colour (same rule as FormatBadge's quiet mode). The
   catalog gives no bit depth / sample rate at browse time, so no numbers. */
.quality {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-secondary);
  white-space: nowrap;
}

.quality.tier-hires {
  color: var(--meter-low);
  border-color: color-mix(in srgb, var(--meter-low) 45%, transparent);
}

.c-end {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-1);
  padding-right: var(--space-3);
}

.head .c-end {
  padding-right: var(--space-3);
}

.actions {
  display: flex;
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.row:hover .actions,
.row:focus-within .actions {
  opacity: 1;
}

.duration {
  min-width: 5ch;
  text-align: right;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
}

/* Container width, not the window's, decides which columns survive. */
@container (max-width: 760px) {
  .apple-tracks {
    --cols: 56px minmax(0, 1fr) 96px;
  }

  .c-album {
    display: none !important;
  }
}

@container (max-width: 520px) {
  .apple-tracks {
    --cols: 48px minmax(0, 1fr);
    --end: 64px;
  }

  .c-quality,
  .actions {
    display: none !important;
  }
}
</style>
