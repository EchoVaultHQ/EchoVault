<template>
  <section ref="view" class="stats-view" :aria-label="t('nav.stats')">
    <div v-if="failed" class="message" role="alert">
      <p>{{ t("insights.loadFailed") }}</p>
      <p>{{ t("insights.failHint") }}</p>
      <BaseButton variant="primary" @click="load">{{ t("insights.retry") }}</BaseButton>
    </div>
    <div v-else-if="!loaded" class="loading" role="status" :aria-label="t('insights.loading')">
      <Skeleton v-for="height in [40, 64, 220, 320]" :key="height" :height="`${height}px`" />
    </div>
    <EmptyState v-else-if="!tracks.length" :title="t('insights.emptyTitle')" :description="t('insights.emptyText')">
      <template #icon><Music :size="40" /></template>
      <template #actions>
        <BaseButton variant="primary" @click="router.push('/media')">{{ t("home.import.addFolder") }}</BaseButton>
      </template>
    </EmptyState>

    <div v-show="loaded && tracks.length && !opened && !failed" class="page">
      <PageHeader :title="t('nav.stats')" :meta="streamed ? t('insights.includesStreamed', { n: num(streamed) }, streamed) : ''" />
      <p v-if="gone" class="note" role="status">{{ t("insights.gone") }}</p>

      <dl class="summary">
        <div v-for="row in summary" :key="row.key">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </div>
        <div v-if="totals.longest" class="longest">
          <dt>{{ t("insights.summary.longest") }}</dt>
          <dd>
            <button type="button" :title="totals.longest.title" @click="play([totals.longest], 0)">
              <span>{{ totals.longest.title }}</span> {{ formatDuration(totals.longest.duration) }}
            </button>
          </dd>
        </div>
      </dl>

      <section class="years">
        <h2 v-if="dated.length">{{ yearsTitle }}</h2>
        <h2 v-else>{{ t("insights.timeline") }}</h2>
        <p class="note">
          {{ t("insights.datedAlbums", { dated: num(dated.length), total: num(albums.length) }) }}
          <span v-if="status.tagsLeft" role="status"> · {{ t("insights.readingTags", status.tagsLeft) }}</span>
        </p>
        <AlbumTimeline v-if="dated.length" :albums="dated" :playing="playingAlbum" @open="openAlbum" @range="openRange" />
        <p v-else class="note">{{ status.tagsLeft ? t("insights.oneSec") : t("insights.noYears") }}</p>
      </section>

      <div class="lower">
        <section class="genres">
          <h2>{{ t("insights.genres") }}</h2>
          <p class="note">
            {{ t("insights.taggedSongs", { tagged: num(tagged), total: num(tracks.length) }) }}
            <template v-if="genres.length"> · {{ t("insights.pickGenre") }}</template>
          </p>
          <template v-if="genres.length">
            <GenreWords :genres="genres.slice(0, BUBBLES)" :playing="playingGenres" @open="openGenre" />
            <details v-if="genres.length > BUBBLES">
              <summary>{{ t("insights.moreGenres") }} ({{ num(genres.length - BUBBLES) }})</summary>
              <ul class="chips">
                <li v-for="genre in genres.slice(BUBBLES)" :key="genre.name">
                  <button type="button" @click="openGenre(genre)">{{ genre.name }} · {{ num(genre.count) }}</button>
                </li>
              </ul>
            </details>
          </template>
          <p v-else class="note">{{ status.tagsLeft ? t("insights.readingGenres") : t("insights.noGenres") }}</p>
        </section>

        <div class="side">
          <section>
            <h2>{{ t("insights.mostPlayed") }}</h2>
            <ol v-if="top.length" class="top">
              <li v-for="(track, i) in top" :key="track.file_path">
                <button type="button" :title="track.title" @click="play(top, i)">
                  <span class="title">{{ track.title }}</span>
                  <span class="by">{{ creditOf(track.artist, track.file_path) }}</span>
                  <span class="plays">{{ t("insights.plays", { n: num(track.noOfPlays) }, track.noOfPlays) }}</span>
                </button>
              </li>
            </ol>
            <p v-else class="note">{{ t("insights.noPlays") }}</p>
          </section>
          <section>
            <h2>{{ t("insights.formats") }}</h2>
            <ul class="formats">
              <li v-for="format in formats" :key="format.name">
                <span>{{ formatLabel(format.name) }}</span>
                <span class="bar" aria-hidden="true"><i :style="{ transform: `scaleX(${format.count / tracks.length})` }" /></span>
                <span class="count">{{ num(format.count) }}</span>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>

    <SongList
      v-if="opened"
      :title="opened.title"
      :subtitle="opened.subtitle"
      :cover="opened.cover"
      :tracks="opened.tracks"
      :source="`stats:${opened.title}`"
      :back-label="t('insights.back')"
      @close="close"
    />
  </section>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { Music } from "@lucide/vue"
import BaseButton from "../ui/BaseButton.vue"
import EmptyState from "../ui/EmptyState.vue"
import PageHeader from "../ui/PageHeader.vue"
import Skeleton from "../ui/Skeleton.vue"
import GenreWords from "./GenreWords.vue"
import AlbumTimeline from "./AlbumTimeline.vue"
import SongList from "./SongList.vue"
import { albumKey, albumsOf, byGenre, formatsOf, playable, summarise, topPlayed, totalSeconds } from "./library.js"
import { useLibrary } from "./useLibrary.js"
import { creditOf } from "../../utils/sourcePath.js"

const BUBBLES = 16

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const { player, tracks, status, loaded, failed, load } = useLibrary()

const num = (n) => n.toLocaleString(locale.value)
const genres = computed(() => byGenre(tracks.value))
// a streamed single with no album stands for itself, and is not an album here
const albums = computed(() => albumsOf(tracks.value.filter((s) => !s.single)))
const dated = computed(() =>
  albums.value
    .filter((album) => album.year)
    .sort((a, b) => a.year - b.year || a.title.localeCompare(b.title))
)
const totals = computed(() => ({ ...summarise(tracks.value), albums: albums.value.length }))
const tagged = computed(() => tracks.value.filter((s) => s.genres.length).length)
const streamed = computed(() => tracks.value.filter((s) => s.source).length)
const top = computed(() => topPlayed(tracks.value))
const formats = computed(() => formatsOf(tracks.value))

const playing = computed(() => tracks.value.find((s) => s.file_path === player.currentTrack?.file_path))
const playingGenres = computed(() => playing.value?.genres ?? [])
const playingAlbum = computed(() => (playing.value ? albumKey(playing.value) : null))

const yearsTitle = computed(() => {
  const from = dated.value[0].year
  const to = dated.value.at(-1).year
  return from === to ? t("insights.oneYear", { year: from }) : t("insights.yearRange", { from, to })
})

const formatDuration = (seconds) => {
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}
const playingTime = computed(() => {
  const minutes = Math.round(totalSeconds(tracks.value) / 60)
  if (minutes < 60) return t("songs.totalMinutes", { minutes })
  return t("insights.hours", { h: num(Math.floor(minutes / 60)), m: minutes % 60 })
})
const summary = computed(() =>
  ["tracks", "albums", "artists", "genres", "time"].map((key) => ({
    key,
    label: t(`insights.summary.${key}`),
    value: key === "time" ? playingTime.value : num(totals.value[key]),
  }))
)
const FORMAT_KEYS = { server: "formatServer", streamed: "formatStreamed", other: "formatOther" }
const formatLabel = (name) => (FORMAT_KEYS[name] ? t(`insights.${FORMAT_KEYS[name]}`) : name)

async function play(list, index) {
  player.clearQueue()
  player.queueSource = "stats:top"
  await player.playQueue(playable(list), index)
}

// the list behind a chart lives in the URL, so Back closes it
const opened = computed(() => {
  const { genre, album, years } = route.query
  if (genre) {
    const list = tracks.value.filter((s) => s.genres.includes(genre))
    return list.length ? { title: genre, tracks: list } : null
  }
  if (album) {
    const found = albums.value.find((a) => a.key === album)
    if (!found) return null
    const subtitle = [found.artist, found.year].filter(Boolean).join(" · ")
    return { title: found.title, subtitle, cover: found.cover, tracks: found.tracks }
  }
  if (years) {
    const [from, to] = years.split("-").map(Number)
    const list = dated.value.filter((a) => a.year >= from && a.year <= to).flatMap((a) => a.tracks)
    return list.length ? { title: from === to ? String(from) : `${from}–${to}`, tracks: list } : null
  }
  return null
})

// where the overview was, so that closing a list lands back on the same control
const view = ref(null)
let left = null
function open(query) {
  left = { top: view.value.scrollTop, focus: document.activeElement }
  gone.value = false
  router.push({ query })
}
const openGenre = (genre) => open({ genre: genre.name })
const openAlbum = (album) => open({ album: album.key })
const openRange = (column) => open({ years: `${column.from}-${column.to}` })
const close = () => (window.history.state?.back ? router.back() : router.replace({ query: {} }))

watch(
  () => Boolean(opened.value),
  async (isOpen) => {
    await nextTick()
    if (!view.value) return
    if (isOpen) view.value.scrollTop = 0
    else if (left) {
      view.value.scrollTop = left.top
      left.focus?.focus({ preventScroll: true })
    }
  }
)

// a list whose genre or album has since gone: say so rather than silently ignore it
const gone = ref(false)
watch(
  [loaded, opened, () => route.query],
  () => {
    const { genre, album, years } = route.query
    if (!loaded.value || opened.value || status.value.tagsLeft || !(genre || album || years)) return
    gone.value = true
    router.replace({ query: {} })
  },
  { immediate: true }
)
</script>

<style scoped>
.stats-view {
  /* out to the card's edges: the content card's padding is repeated inside */
  height: calc(100% + 2 * var(--space-5));
  margin: calc(-1 * var(--space-5));
  overflow-y: auto;
  padding: var(--space-5);
  container-type: inline-size;
}
.loading,
.page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}
.message {
  text-align: center;
  color: var(--text-secondary);
}
h2 {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}
.note {
  margin: var(--space-1) 0 var(--space-2);
  color: var(--text-secondary);
  font-size: 0.8125rem;
}
.summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-6);
  margin: 0;
}
.summary dt {
  color: var(--text-secondary);
  font-size: 0.75rem;
}
.summary dd {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.longest {
  flex: 1;
  min-width: 200px;
}
button {
  font: inherit;
  color: inherit;
}
.longest button {
  display: flex;
  gap: var(--space-2);
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.longest span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lower {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: var(--space-6);
}
.genres,
.side {
  display: flex;
  flex-direction: column;
}
.side {
  gap: var(--space-5);
}
@container (max-width: 720px) {
  .lower {
    grid-template-columns: minmax(0, 1fr);
  }
}
ol,
ul {
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.chips button {
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--surface-3);
  border-radius: var(--radius-full);
  background: none;
  cursor: pointer;
}
summary {
  margin-top: var(--space-2);
  color: var(--text-secondary);
  cursor: pointer;
}
.top button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: var(--space-3);
  /* the hover wash hangs outside, so the text lines up with the headings */
  width: calc(100% + 2 * var(--space-2));
  margin-inline: calc(-1 * var(--space-2));
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  text-align: left;
  cursor: pointer;
}
.top button:hover {
  background: var(--surface-2);
}
.title,
.by {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.by,
.plays {
  color: var(--text-secondary);
  font-size: 0.75rem;
}
.plays {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
}
.formats li {
  display: grid;
  grid-template-columns: 7em 1fr auto;
  align-items: center;
  gap: var(--space-3);
  padding-block: var(--space-1);
  font-size: 0.8125rem;
}
.bar {
  overflow: hidden;
  height: 6px;
  border-radius: var(--radius-full);
  background: var(--surface-2);
}
.bar i {
  display: block;
  height: 100%;
  background: var(--text-secondary);
  transform-origin: left;
}
.count {
  font-variant-numeric: tabular-nums;
}
button:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
