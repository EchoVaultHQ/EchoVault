<template>
  <div ref="pageEl" class="artists-page">
    <!-- ===== Artist detail (driven by /artists/:id) ===== -->
    <template v-if="artistId != null">
      <section v-if="!loaded && !loadError" class="artist-hero" aria-busy="true">
        <Skeleton class="artist-cover-skeleton" width="168px" height="168px" radius="var(--radius-lg)" />
        <div class="artist-info">
          <Skeleton width="90px" height="12px" />
          <Skeleton width="min(420px, 70%)" height="44px" />
          <Skeleton width="260px" height="12px" />
        </div>
      </section>

      <EmptyState v-else-if="loadError" :title="t('artists.loadFailed')">
        <template #actions>
          <BaseButton variant="primary" @click="reload">{{ t("artists.retry") }}</BaseButton>
        </template>
      </EmptyState>

      <EmptyState
        v-else-if="!selectedArtist"
        :title="t('artists.notFound.title')"
        :description="t('artists.notFound.body')"
      >
        <template #actions>
          <BaseButton variant="primary" @click="router.push('/artists')">{{ t("artists.notFound.back") }}</BaseButton>
        </template>
      </EmptyState>

      <template v-else>
        <section class="artist-hero">
          <Cover
            class="artist-cover"
            :src="selectedArtist.coverDataUrl"
            alt=""
            :size="168"
            radius="lg"
            :thumb-width="384"
          />
          <div class="artist-info">
            <RouterLink to="/artists" custom v-slot="{ href }">
              <a class="artist-kicker" :href="href" @click.prevent="goBack">{{ t("nav.artists") }}</a>
            </RouterLink>
            <h1 ref="titleEl" class="artist-name t-display-lg" tabindex="-1">{{ selectedArtist.name }}</h1>
            <p class="artist-meta">{{ heroMeta }}</p>
            <div class="artist-actions">
              <button
                class="artist-play"
                type="button"
                :disabled="!allTracks.length"
                :title="allTracks.length ? '' : t('artists.noTracks')"
                @click="onHeroPlay"
              >
                <component :is="artistIsPlaying ? Pause : Play" :size="18" fill="currentColor" aria-hidden="true" />
                <span>{{ artistIsPlaying ? t("artists.pause") : t("playlist.play") }}</span>
              </button>
              <button
                class="artist-shuffle"
                type="button"
                :disabled="!allTracks.length"
                :title="allTracks.length ? '' : t('artists.noTracks')"
                @click="shuffleDetail"
              >
                <Shuffle :size="18" aria-hidden="true" />
                <span>{{ t("artists.shuffle") }}</span>
              </button>
            </div>
          </div>
        </section>

        <Shelf v-if="albums.length > 1" :title="t('artists.albumsShelf')" class="albums-shelf">
          <EntityCard
            v-for="(album, i) in albums"
            :key="album.key"
            :cover="album.coverDataUrl || ''"
            :title="album.name"
            :subtitle="t('artists.tracks', album.count)"
            :play-label="t('artists.albumPlay')"
            :animate="false"
            :index="i"
            @contextmenu="openCardMenu($event, () => album.tracks)"
            @open="openAlbum(album)"
            @play="playAlbum(album)"
          />
        </Shelf>

        <p v-if="query && allTracks.length" class="filter-bar" role="status">
          <span>{{ t("artists.filtered", { shown: shownTracks.length, total: allTracks.length, query }) }}</span>
          <button type="button" class="filter-clear" @click="clearSearch">{{ t("artists.clearSearch") }}</button>
        </p>

        <EmptyState v-if="query && allTracks.length && !shownTracks.length" :title="t('artists.noTrackMatch', { query })" />
        <TrackList
          v-else
          selectable
          v-model:selected="selectedIds"
          :tracks="shownTracks"
          :currentTrack="player.currentTrack"
          :formatDuration="formatTime"
          @select="playCurrentTrack"
        />
        <SelectionBar :tracks="selectedTracks" @clear="selectedIds = []" />
      </template>
    </template>

    <!-- ===== Artist grid ===== -->
    <template v-else>
      <PageHeader :title="t('nav.artists')" :meta="loaded && !loadError ? t('artists.count', shownArtists.length) : ''">
        <template #actions>
          <Select
            v-model="sortKey"
            class="sort-select"
            pill
            :options="sortOptions"
            :aria-label="t('artists.sort.label')"
          />
        </template>
      </PageHeader>

      <p class="sr-only" role="status" aria-live="polite">
        {{ loaded && !loadError ? t("artists.resultsShown", shownArtists.length) : "" }}
      </p>

      <EmptyState v-if="loadError" :title="t('artists.loadFailed')">
        <template #actions>
          <BaseButton variant="primary" @click="reload">{{ t("artists.retry") }}</BaseButton>
        </template>
      </EmptyState>

      <EmptyState v-else-if="loaded && !artists.length" :title="t('artists.empty.title')" :description="t('artists.empty.body')">
        <template #actions>
          <BaseButton variant="primary" @click="router.push('/media')">{{ t("artists.empty.add") }}</BaseButton>
        </template>
      </EmptyState>

      <EmptyState v-else-if="loaded && !shownArtists.length" :title="t('artists.noMatch', { query })">
        <template #actions>
          <BaseButton variant="secondary" @click="clearSearch">{{ t("artists.clearSearch") }}</BaseButton>
        </template>
      </EmptyState>

      <template v-else>
        <nav v-if="showRail" class="letter-rail" :aria-label="t('artists.letters')">
          <button
            v-for="l in railLetters"
            :key="l"
            type="button"
            class="letter"
            @click="jumpToLetter(l)"
          >
            {{ l }}
          </button>
        </nav>

        <ul
          ref="gridEl"
          class="artists-grid"
          role="list"
          :aria-busy="loaded ? undefined : 'true'"
          :style="gridStyle"
          @keydown="onGridKeydown"
        >
          <template v-if="!loaded">
            <li v-for="n in 12" :key="n" class="artist-tile placeholder" aria-hidden="true">
              <Skeleton class="tile-art-skeleton" height="auto" radius="var(--radius-md)" />
              <Skeleton width="70%" height="14px" />
            </li>
          </template>
          <template v-else>
          <li
            v-for="(artist, i) in renderedArtists"
            :key="artist.id"
            class="artist-tile"
            :class="{ enter: enterAnimation && win.start + i < 14 }"
            :style="{ '--i': win.start + i }"
            @contextmenu.prevent="openMenu(artist, $event)"
          >
            <div class="tile-art">
              <Cover class="tile-cover" :src="artist.coverDataUrl" alt="" size="100%" radius="md" :thumb-width="384" />
              <button
                class="tile-play"
                type="button"
                :aria-label="t('artists.play', { name: artist.name })"
                @click="playArtist(artist)"
              >
                <Play :size="20" fill="currentColor" aria-hidden="true" />
              </button>
            </div>
            <RouterLink class="tile-link" :to="`/artists/${artist.id}`">
              <span class="tile-name" :title="artist.name">{{ artist.name }}</span>
              <span class="tile-facts">{{ tileFacts(artist) }}</span>
            </RouterLink>
          </li>
          </template>
        </ul>
      </template>
    </template>

    <!-- Right-click menu for a tile -->
    <Teleport to="body">
      <div
        v-if="menu"
        ref="menuEl"
        class="tile-menu"
        role="menu"
        :aria-label="menu.artist.name"
        :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
        @keydown="onMenuKeydown"
      >
        <button type="button" role="menuitem" class="tile-menu-item" @click="menuAction('open')">{{ t("artists.menuOpen") }}</button>
        <button type="button" role="menuitem" class="tile-menu-item" @click="menuAction('play')">{{ t("artists.playNow") }}</button>
        <button type="button" role="menuitem" class="tile-menu-item" @click="menuAction('shuffle')">{{ t("artists.shuffle") }}</button>
        <button type="button" role="menuitem" class="tile-menu-item" @click="menuAction('playlist')">{{ t("artists.addToPlaylist") }}</button>
      </div>
    </Teleport>
  </div>
</template>

<script>
// Module scope: survives the component being recreated, so coming back to the
// grid shows the last list straight away (and refreshes behind it) and the
// entry animation only plays on the first visit.
let cachedArtists = []
let gridScroll = 0
let animatedOnce = false
</script>

<script setup>
import SelectionBar from "./SelectionBar.vue"
import { useSelection } from "../utils/useSelection.js"
import { useCollectionMenu } from "../utils/collectionMenu.js"
import { albumRoute } from "../utils/album.js"
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from "vue"
import { useI18n } from "vue-i18n"
import { useRoute, useRouter } from "vue-router"
import { Pause, Play, Shuffle } from "@lucide/vue"
import { useSearchStore } from "../store/search.js"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { formatTime, formatTotalDuration } from "../utils/playerUtils.js"
import {
  SORT_KEYS,
  artistFacts,
  sortArtists,
  letterIndex,
  albumsFromTracks,
  gridWindow,
  columnsFor,
} from "../utils/artistFacts.js"
import TrackList from "./TrackList.vue"
import BaseButton from "./ui/BaseButton.vue"
import Cover from "./ui/Cover.vue"
import EmptyState from "./ui/EmptyState.vue"
import EntityCard from "./ui/EntityCard.vue"
import PageHeader from "./ui/PageHeader.vue"
import Select from "./ui/Select.vue"
import Shelf from "./ui/Shelf.vue"
import Skeleton from "./ui/Skeleton.vue"

const openCardMenu = useCollectionMenu()

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const search = useSearchStore()
const player = usePlayerStore()
const picker = usePlaylistPickerStore()

const artists = ref(cachedArtists)
const matchIds = ref(null) // null = no search; otherwise a Set of matching artist ids
const allTracks = ref([]) // every track by the open artist
const searchedTracks = ref(null) // null = no search; otherwise the matching tracks
const loaded = ref(cachedArtists.length > 0)
const loadError = ref(false)
const titleEl = ref(null)
const pageEl = ref(null)

const SORT_STORE_KEY = "artistsSort"
const savedSort = typeof localStorage !== "undefined" ? localStorage.getItem(SORT_STORE_KEY) : null
const sortKey = ref(SORT_KEYS.includes(savedSort) ? savedSort : "name")
watch(sortKey, (k) => {
  try {
    localStorage.setItem(SORT_STORE_KEY, k)
  } catch {
    // storage unavailable: the choice just doesn't persist
  }
})

const sortOptions = computed(() => SORT_KEYS.map((k) => ({ value: k, label: t(`artists.sort.${k}`) })))

const artistId = computed(() => route.params.id ?? null)
// Route params are strings; artist ids are numbers.
const selectedArtist = computed(
  () => artists.value.find((a) => String(a.id) === String(artistId.value)) || null
)
const query = computed(() => (search.query || "").trim())

// ---------- grid data ----------
const filteredArtists = computed(() =>
  matchIds.value ? artists.value.filter((a) => matchIds.value.has(a.id)) : artists.value
)
const shownArtists = computed(() => sortArtists(filteredArtists.value, sortKey.value))

function tileFacts(artist) {
  const f = artistFacts(artist)
  const parts = [t("artists.tracks", f.tracks)]
  if (f.albums) parts.push(t("artists.albums", f.albums))
  if (f.tier === "lossy" || f.tier === "mixed") parts.push(t(`artists.tier.${f.tier}`))
  return parts.join(" · ")
}

// ---------- loading ----------
let loadToken = 0
async function loadArtists() {
  const mine = ++loadToken
  try {
    const rows = ((await window.api.getArtists()) || []).map(attachCoverUrl)
    if (mine !== loadToken) return
    cachedArtists = rows
    artists.value = rows
    loadError.value = false
  } catch (err) {
    window.api.error?.(`artists :: load failed | ${err?.message || err}`)
    if (!artists.value.length) loadError.value = true
  } finally {
    if (mine === loadToken) loaded.value = true
  }
}

let tracksToken = 0
async function loadTracks() {
  const artist = selectedArtist.value
  const mine = ++tracksToken
  if (!artist) {
    allTracks.value = []
    searchedTracks.value = null
    return
  }
  try {
    const rows = ((await window.api.getTracksByArtist(artist.id)) || []).map(attachCoverUrl)
    if (mine !== tracksToken) return
    allTracks.value = rows
  } catch (err) {
    window.api.error?.(`artists :: tracks failed | ${err?.message || err}`)
    if (mine === tracksToken) allTracks.value = []
  }
  await applySearch()
}

let searchToken = 0
async function applySearch() {
  const mine = ++searchToken
  const q = query.value
  if (!q) {
    matchIds.value = null
    searchedTracks.value = null
    return
  }
  try {
    if (artistId.value != null) {
      const artist = selectedArtist.value
      if (!artist) return
      const rows = ((await window.api.searchTracks({ query: q, artistId: artist.id })) || []).map(attachCoverUrl)
      if (mine === searchToken) searchedTracks.value = rows
    } else {
      const rows = (await window.api.searchArtists(q)) || []
      if (mine === searchToken) matchIds.value = new Set(rows.map((a) => a.id))
    }
  } catch (err) {
    window.api.error?.(`artists :: search failed | ${err?.message || err}`)
  }
}

let debounce = null
watch(query, () => {
  clearTimeout(debounce)
  if (!query.value) {
    applySearch()
    return
  }
  debounce = setTimeout(applySearch, 150)
})

// Opening or leaving an artist: keep the grid's scroll position, load the tracks.
watch(artistId, async (now, before) => {
  if (before == null && now != null) gridScroll = scroller?.scrollTop || 0
  searchedTracks.value = null
  allTracks.value = []
  if (now != null) {
    await loadTracks()
    await nextTick()
    if (scroller) scroller.scrollTop = 0
  } else {
    await applySearch()
    await nextTick()
    measure()
    if (scroller) scroller.scrollTop = gridScroll
    updateWindow()
  }
})

// A cover/name that arrives with a late artists refresh must not blank the open page.
watch(selectedArtist, (a, b) => {
  if (artistId.value != null && a && !b) loadTracks()
})

async function reload() {
  loadError.value = false
  loaded.value = false
  await loadArtists()
  if (artistId.value != null) await loadTracks()
}

// Keep the liked icon in sync without refetching.
watch(
  () => player.likedUpdated,
  () => {
    const current = player.currentTrack
    if (!current?.id) return
    for (const list of [allTracks.value, searchedTracks.value || []]) {
      const row = list.find((x) => x.id === current.id)
      if (row) row.isLiked = current.isLiked
    }
  }
)

// ---------- detail ----------
const shownTracks = computed(() => (query.value && searchedTracks.value ? searchedTracks.value : allTracks.value))
const albums = computed(() => albumsFromTracks(allTracks.value))
const { selectedIds, selected: selectedTracks } = useSelection(shownTracks)

const heroMeta = computed(() => {
  const a = selectedArtist.value
  if (!a) return ""
  const f = artistFacts(a)
  const parts = []
  if (f.albums) parts.push(t("artists.albums", f.albums))
  parts.push(t("artists.tracks", f.tracks))
  if (f.duration > 0) parts.push(formatTotalDuration(f.duration))
  if (f.tier) parts.push(t(`artists.tier.${f.tier}`))
  return parts.join(" · ")
})

function clearSearch() {
  search.setQuery("")
}

function goBack() {
  if (router.options.history.state?.back === "/artists") router.back()
  else router.push("/artists")
}

function openAlbum(album) {
  router.push(albumRoute(album.tracks[0]))
}

// ---------- playback ----------
// One queue per artist (and per active filter): switching artist rebuilds it,
// so Play on a second artist never leaves the first artist's queue behind.
function playList(list, track, key) {
  if (player.queueSource !== key || player.queue.length !== list.length) {
    player.clearQueue()
    player.queue = list.map((x) => ({ ...x }))
    player.queueSource = key
  }
  const index = player.queue.findIndex((x) => x.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

const detailKey = () => `artist:${selectedArtist.value.id}:${query.value}`

function playCurrentTrack(track) {
  playList(shownTracks.value, track, detailKey())
}

const artistIsPlaying = computed(
  () =>
    player.isPlaying &&
    selectedArtist.value != null &&
    String(player.currentTrack?.artist_id) === String(selectedArtist.value.id)
)

function onHeroPlay() {
  if (artistIsPlaying.value) {
    player.togglePlay()
    return
  }
  const list = shownTracks.value.length ? shownTracks.value : allTracks.value
  if (list.length) playList(list, list[0], shownTracks.value.length ? detailKey() : `artist:${selectedArtist.value.id}:`)
}

function turnShuffleOn() {
  if (player.shuffleEnabled) return
  player.toggleShuffle()
  window.api.showToast?.(t("artists.shuffleOn"), "info")
}

function shuffleDetail() {
  const list = shownTracks.value.length ? shownTracks.value : allTracks.value
  if (!list.length) return
  turnShuffleOn()
  playList(list, list[Math.floor(Math.random() * list.length)], shownTracks.value.length ? detailKey() : `artist:${selectedArtist.value.id}:`)
}

async function tracksFor(artist) {
  try {
    return ((await window.api.getTracksByArtist(artist.id)) || []).map(attachCoverUrl)
  } catch (err) {
    window.api.error?.(`artists :: tracks failed | ${err?.message || err}`)
    return []
  }
}

async function playArtist(artist, { shuffle = false } = {}) {
  const list = await tracksFor(artist)
  if (!list.length) {
    window.api.showToast?.(t("artists.noTracks"), "info")
    return
  }
  if (shuffle) turnShuffleOn()
  const start = shuffle ? list[Math.floor(Math.random() * list.length)] : list[0]
  playList(list, start, `artist:${artist.id}:`)
}

function playAlbum(album) {
  if (!album.tracks.length) return
  playList(album.tracks, album.tracks[0], `artist-album:${selectedArtist.value.id}:${album.key}`)
}

// ---------- context menu ----------
const menu = ref(null)
const menuEl = ref(null)

async function openMenu(artist, event) {
  const x = event.clientX || 0
  const y = event.clientY || 0
  menu.value = { artist, x: Math.min(x, window.innerWidth - 220), y }
  await nextTick()
  if (menu.value) menu.value.y = Math.max(8, Math.min(y, window.innerHeight - (menuEl.value?.offsetHeight ?? 0) - 8))
  menuEl.value?.querySelector("button")?.focus()
}

function closeMenu() {
  menu.value = null
}

async function menuAction(action) {
  const artist = menu.value?.artist
  closeMenu()
  if (!artist) return
  if (action === "open") router.push(`/artists/${artist.id}`)
  else if (action === "play") await playArtist(artist)
  else if (action === "shuffle") await playArtist(artist, { shuffle: true })
  else if (action === "playlist") {
    const list = await tracksFor(artist)
    if (list.length) picker.show(list)
    else window.api.showToast?.(t("artists.noTracks"), "info")
  }
}

function onMenuKeydown(event) {
  const items = [...menuEl.value.querySelectorAll("button")]
  const at = items.indexOf(document.activeElement)
  if (event.key === "Escape") {
    event.preventDefault()
    closeMenu()
  } else if (event.key === "ArrowDown") {
    event.preventDefault()
    items[(at + 1) % items.length].focus()
  } else if (event.key === "ArrowUp") {
    event.preventDefault()
    items[(at - 1 + items.length) % items.length].focus()
  } else if (event.key === "Tab") {
    closeMenu()
  }
}

function onOutside(event) {
  if (menu.value && !menuEl.value?.contains(event.target)) closeMenu()
}

// ---------- windowed grid ----------
const WINDOW_AFTER = 150 // below this many tiles, just render them all
const MIN_TILE = 176
const TEXT_H = 88 // fixed height of the name + facts block under each cover

const gridEl = ref(null)
const cols = ref(4)
const rowH = ref(260)
const gap = ref(16)
const win = ref({ start: 0, end: Infinity, padTop: 0, padBottom: 0 })
let scroller = null
let resizeObserver = null
let raf = 0

function findScroller(el) {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === "auto" || overflowY === "scroll") return node
  }
  return null
}

function measure() {
  const el = gridEl.value
  if (!el) return
  const style = getComputedStyle(el)
  gap.value = parseFloat(style.columnGap) || 16
  const width = el.clientWidth
  if (!width) return
  cols.value = columnsFor(width, MIN_TILE, gap.value)
  const tileW = (width - gap.value * (cols.value - 1)) / cols.value
  rowH.value = tileW + TEXT_H
}

function updateWindow() {
  raf = 0
  const total = shownArtists.value.length
  if (!scroller || !gridEl.value || total <= WINDOW_AFTER) {
    win.value = { start: 0, end: Infinity, padTop: 0, padBottom: 0 }
    return
  }
  const top = gridEl.value.getBoundingClientRect().top - scroller.getBoundingClientRect().top
  const w = gridWindow({
    count: total,
    columns: cols.value,
    rowHeight: rowH.value,
    gap: gap.value,
    top,
    viewport: scroller.clientHeight || window.innerHeight,
  })
  const cur = win.value
  if (w.start !== cur.start || w.end !== cur.end || w.padTop !== cur.padTop || w.padBottom !== cur.padBottom) win.value = w
}

function scheduleUpdate() {
  if (!raf) raf = requestAnimationFrame(updateWindow)
}

const renderedArtists = computed(() => shownArtists.value.slice(win.value.start, win.value.end))
const gridStyle = computed(() => ({
  "--cols": cols.value,
  "--text-h": `${TEXT_H}px`,
  paddingTop: `${win.value.padTop}px`,
  paddingBottom: `${win.value.padBottom}px`,
}))

watch(
  () => [shownArtists.value.length, loaded.value],
  async () => {
    await nextTick()
    measure()
    updateWindow()
  }
)

// ---------- A-Z rail ----------
const showRail = computed(
  () => sortKey.value === "name" && !query.value && shownArtists.value.length > 40
)
const railIndex = computed(() => letterIndex(shownArtists.value))
const railLetters = computed(() => Object.keys(railIndex.value))

function jumpToLetter(letter) {
  const index = railIndex.value[letter]
  if (index == null || !scroller || !gridEl.value) return
  const row = Math.floor(index / cols.value)
  const gridTop = gridEl.value.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
  scroller.scrollTop = gridTop + row * (rowH.value + gap.value) - 8
  updateWindow()
  nextTick(() => {
    const target = gridEl.value?.querySelectorAll(".tile-link")[index - win.value.start]
    target?.focus({ preventScroll: true })
  })
}

// ---------- keyboard: arrows move between tiles ----------
function onGridKeydown(event) {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols.value, ArrowUp: -cols.value }[event.key]
  if (!step) return
  const links = [...gridEl.value.querySelectorAll(".tile-link")]
  const at = links.indexOf(document.activeElement)
  if (at === -1) return
  const next = links[at + step]
  if (!next) return
  event.preventDefault()
  next.focus()
}

// ---------- lifecycle ----------
const enterAnimation = ref(!animatedOnce)

function ensureScroller() {
  if (scroller) return
  scroller = findScroller(pageEl.value)
  scroller?.addEventListener("scroll", scheduleUpdate, { passive: true })
}

watch(gridEl, (el) => {
  if (!el) return
  ensureScroller()
  resizeObserver?.observe(el)
})

onMounted(async () => {
  ensureScroller()
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      measure()
      scheduleUpdate()
    })
    if (gridEl.value) resizeObserver.observe(gridEl.value)
  }
  document.addEventListener("mousedown", onOutside)

  await loadArtists()
  if (artistId.value != null) await loadTracks()
  else await applySearch()
  await nextTick()
  ensureScroller()
  measure()
  updateWindow()
  animatedOnce = true
})

onBeforeUnmount(() => {
  if (artistId.value == null) gridScroll = scroller?.scrollTop || 0
  scroller?.removeEventListener("scroll", scheduleUpdate)
  resizeObserver?.disconnect()
  document.removeEventListener("mousedown", onOutside)
  clearTimeout(debounce)
  if (raf) cancelAnimationFrame(raf)
})
</script>

<style scoped>
.artists-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 100%;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

/* ---- sort + letter rail ---- */
.sort-select {
  min-width: 170px;
}

.letter:focus-visible,
.filter-clear:focus-visible,
.tile-link:focus-visible,
.tile-play:focus-visible,
.artist-kicker:focus-visible,
.artist-play:focus-visible,
.artist-shuffle:focus-visible,
.tile-menu-item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.letter-rail {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}

.letter {
  min-width: 28px;
  height: 28px;
  padding: 0 var(--space-1);
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  cursor: pointer;
}

.letter:hover {
  background: var(--surface-2);
  color: var(--text-primary);
}

/* ---- tile grid ---- */
.artists-grid {
  display: grid;
  grid-template-columns: repeat(var(--cols, 4), minmax(0, 1fr));
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.artist-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: var(--radius-md);
}

.artist-tile.enter {
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 35ms);
}

.tile-art {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  box-shadow: var(--shadow-raised);
  overflow: hidden;
  transition: transform var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
}

.artist-tile:hover .tile-art {
  transform: translateY(-3px);
  box-shadow: var(--shadow-float);
}

.tile-play {
  position: absolute;
  right: var(--space-2);
  bottom: var(--space-2);
  z-index: 2;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-contrast);
  cursor: pointer;
  opacity: 0;
  transform: translateY(6px);
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur-base) var(--ease-out);
}

.artist-tile:hover .tile-play,
.artist-tile:focus-within .tile-play,
.tile-play:focus-visible {
  opacity: 1;
  transform: none;
}

/* The whole tile is the link: its ::after stretches over the artwork. */
.tile-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  height: var(--text-h, 88px);
  padding: var(--space-2) 2px 0;
  color: var(--text-primary);
  text-decoration: none;
  overflow: hidden;
}

.tile-link::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: var(--radius-md);
}

.tile-name {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-family: var(--font-display);
  font-size: var(--font-size-lg);
  line-height: 1.15;
  letter-spacing: -0.01em;
  overflow-wrap: break-word;
  hyphens: auto;
}

.tile-facts {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.02em;
  color: var(--text-tertiary);
}

.artist-tile.placeholder {
  gap: var(--space-2);
}

.tile-art-skeleton {
  aspect-ratio: 1 / 1;
}

/* ---- detail hero: a flat card, colour comes only from the cover ---- */
.artist-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-5);
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
}

.artist-cover {
  flex: none;
  box-shadow: var(--shadow-raised);
}

.artist-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  flex: 1 1 280px;
  min-width: 0;
}

.artist-kicker {
  align-self: flex-start;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary);
  text-decoration: none;
}

.artist-kicker:hover {
  color: var(--text-primary);
  text-decoration: underline;
}

.artist-name {
  margin: 0;
  overflow-wrap: break-word;
  outline: none;
}

.artist-meta {
  margin: 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-secondary);
}

.artist-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.artist-play,
.artist-shuffle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 44px;
  padding: 0 var(--space-4);
  border: none;
  border-radius: var(--radius-full);
  font-weight: 700;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out);
}

.artist-play {
  background: var(--accent);
  color: var(--accent-contrast);
}

.artist-shuffle {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
}

.artist-play:hover:not(:disabled),
.artist-shuffle:hover:not(:disabled) {
  transform: scale(1.04);
}

.artist-play:disabled,
.artist-shuffle:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ---- filter bar ---- */
.filter-bar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.filter-clear {
  padding: 2px var(--space-2);
  border: none;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--text-primary);
  font: inherit;
  cursor: pointer;
}

/* ---- right-click menu ---- */
.tile-menu {
  position: fixed;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  padding: var(--space-1);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-float);
}

.tile-menu-item {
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

.tile-menu-item:hover {
  background: var(--surface-2);
}

@media (prefers-reduced-motion: reduce) {
  .artist-tile.enter { animation: none; }
}
:root[data-motion="reduced"] .artist-tile.enter { animation: none; }
</style>
