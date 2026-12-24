<template>
  <div class="apple-page">
    <PageHeader v-if="!detail" :title="t('apple.title')" :meta="metaLine">
      <template v-if="appleStore.signedIn" #actions>
        <span class="stream-chip" :class="`q-${appleStore.quality}`" :title="t('apple.streamingQuality')">
          <span class="stream-dot" aria-hidden="true"></span>
          {{ t(`apple.quality.${appleStore.quality}`) }}
        </span>
      </template>
    </PageHeader>

    <AppleSkeletons v-if="!statusLoaded" kind="grid" :count="6" />

    <EmptyState
      v-else-if="!appleStore.signedIn"
      :title="notReady ? notReady.title : t('apple.notConnectedTitle')"
      :description="notReady ? notReady.description : t('apple.notConnectedDescription')"
    >
      <template #icon><Cable :size="28" aria-hidden="true" /></template>
      <template v-if="!notReady || notReady.settings" #actions>
        <BaseButton variant="primary" @click="goToSettings">
          {{ t("apple.openSettings") }}
        </BaseButton>
      </template>
    </EmptyState>

    <template v-else>
      <div v-if="errorMessage" class="error-bar" role="alert">
        <CircleAlert :size="16" aria-hidden="true" />
        <span class="error-text">{{ errorMessage }}</span>
        <BaseButton v-if="authError" size="sm" variant="ghost" @click="goToSettings">{{ t("apple.openSettings") }}</BaseButton>
        <BaseButton v-else size="sm" variant="ghost" @click="retry">{{ t("apple.retry") }}</BaseButton>
      </div>
      <p v-if="busy" class="sr-only" role="status">{{ t("apple.loading") }}</p>

      <Transition name="swap" mode="out-in">
      <div :key="detail ? 'detail' : 'browse'" class="stage">
      <!-- Detail: album / playlist / artist -->
      <template v-if="detail">
        <AppleHero
          :detail="detail"
          :tracks="sortedTracks"
          :kind="detail.kind"
          @back="backFromDetail"
          @play="playCollection(sortedTracks, 0, detail.loadId)"
          @shuffle="shuffleCollection(sortedTracks, detail.loadId)"
        />

        <AppleSkeletons v-if="detail.pending" kind="tracks" :count="7" />

        <section v-if="detailTracks.length" class="block">
          <div class="block-head">
            <h2 v-if="detail.kind === 'artist'" class="section-title">{{ t("apple.topSongs") }}</h2>
            <!-- Sorting waits for the whole list, so queued order stays right. -->
            <span v-if="detail.loadingMore" class="loading-more" role="status">
              {{ t("apple.loadingMore", { count: detailTracks.length }) }}
            </span>
            <div v-else-if="detailTracks.length > 1" class="sort-controls">
              <Select
                v-model="sortKey"
                pill
                :options="sortOptions"
                :aria-label="t('apple.sortBy')"
              />
              <IconButton
                :label="sortDir === 'asc' ? t('sort.ascending') : t('sort.descending')"
                @click="sortDir = sortDir === 'asc' ? 'desc' : 'asc'"
              >
                <ArrowUpNarrowWide v-if="sortDir === 'asc'" :size="16" />
                <ArrowDownWideNarrow v-else :size="16" />
              </IconButton>
            </div>
          </div>
          <AppleTrackList
            @open-card="openCard"
            :tracks="sortedTracks"
            :numbered="detail.kind !== 'artist'"
            :show-album="detail.kind !== 'album'"
            :show-art="detail.kind !== 'album'"
            @play="(idx) => playCollection(sortedTracks, idx, detail.loadId)"
          />
        </section>

        <Shelf v-if="detail.albums?.length" :title="t('apple.albums')">
          <EntityCard
                :animate="false"
            v-for="(alb, i) in detail.albums"
            :key="alb.id"
            :index="i"
            :title="alb.name"
            :subtitle="alb.subtitle"
            :cover="alb.cover ? coverSrc(alb.cover) : ''"
            @open="openCard(alb)"
            @play="playCard(alb)"
          />
        </Shelf>
      </template>

      <template v-else>
        <div class="toolbar">
          <Tabs :model-value="activeTab" :items="tabItems" @update:model-value="selectTab" />
          <AppleSearchBox
            v-if="activeTab === 'search'"
            ref="searchBox"
            @submit="doSearch"
            @clear="clearSearch"
          />
          <Tabs
            v-else-if="activeTab === 'library'"
            :model-value="librarySection"
            :items="sectionItems"
            @update:model-value="selectLibrarySection"
          />
        </div>

        <div class="progress" :class="{ on: busy }" aria-hidden="true"><span></span></div>

        <Transition name="swap" mode="out-in">
        <div :key="contentKey" class="content" :aria-busy="busy ? 'true' : 'false'">
          <!-- Home -->
          <div v-if="activeTab === 'home'" class="shelves">
            <AppleSkeletons v-if="busy && !appleStore.homeShelves.length" kind="shelf" :count="3" />
            <EmptyState
              v-else-if="!appleStore.homeShelves.length && !errorMessage"
              :title="t('apple.emptyHome')"
            />
            <Shelf v-for="shelf in appleStore.homeShelves" :key="shelf.id" :title="shelf.title">
              <EntityCard
                :animate="false"
                v-for="(item, i) in shelf.items"
                :key="item.id"
                :index="i"
                :title="item.name"
                :subtitle="item.subtitle"
                :cover="item.cover ? coverSrc(item.cover) : ''"
                @open="openCard(item)"
                @play="playCard(item)"
              />
            </Shelf>
          </div>

          <!-- Search -->
          <div v-else-if="activeTab === 'search'" class="results">
            <EmptyState
              v-if="!searched"
              :title="t('apple.searchPromptTitle')"
              :description="t('apple.searchPromptDescription')"
            >
              <template #icon><Search :size="28" aria-hidden="true" /></template>
            </EmptyState>
            <AppleSkeletons v-else-if="busy && !hasResults" kind="tracks" :count="5" />
            <EmptyState
              v-else-if="!busy && !hasResults && !errorMessage"
              :title="t('apple.noResultsTitle', { query: searchedQuery })"
              :description="t('apple.noResultsDescription')"
            />

            <section v-if="results.songs.length" class="block">
              <h2 class="section-title">{{ t("apple.songs") }}</h2>
              <AppleTrackList
            @open-card="openCard"
                :tracks="results.songs"
                @play="(idx) => playCollection(results.songs, idx)"
              />
            </section>

            <Shelf v-if="results.albums.length" :title="t('apple.albums')">
              <EntityCard
                :animate="false"
                v-for="(alb, i) in results.albums"
                :key="alb.id"
                :index="i"
                :title="alb.name"
                :subtitle="alb.subtitle"
                :cover="alb.cover ? coverSrc(alb.cover) : ''"
                @open="openCard(alb)"
                @play="playCard(alb)"
              />
            </Shelf>

            <Shelf v-if="results.playlists.length" :title="t('apple.playlists')">
              <EntityCard
                :animate="false"
                v-for="(pl, i) in results.playlists"
                :key="pl.id"
                :index="i"
                :title="pl.name"
                :subtitle="pl.subtitle"
                :cover="pl.cover ? coverSrc(pl.cover) : ''"
                @open="openCard(pl)"
                @play="playCard(pl)"
              />
            </Shelf>

            <Shelf v-if="results.artists.length" :title="t('apple.artists')">
              <EntityCard
                :animate="false"
                v-for="(ar, i) in results.artists"
                :key="ar.id"
                :index="i"
                :title="ar.name"
                :subtitle="ar.subtitle"
                :cover="ar.cover ? coverSrc(ar.cover) : ''"
                :round="true"
                :playable="false"
                @open="openCard(ar)"
              />
            </Shelf>
          </div>

          <!-- Library -->
          <div v-else-if="activeTab === 'library'" class="results">
            <EmptyState
              v-if="!busy && !appleStore.libraryItems.length && !errorMessage"
              :title="t('apple.emptyLibrary')"
            />
            <AppleSkeletons
              v-else-if="busy && !appleStore.libraryItems.length"
              :kind="librarySection === 'songs' ? 'tracks' : 'grid'"
              :count="librarySection === 'songs' ? 8 : 10"
            />
            <AppleTrackList
            @open-card="openCard"
              v-else-if="librarySection === 'songs'"
              :tracks="libraryRows"
              @play="(idx) => playCollection(libraryRows, idx)"
            />
            <div v-else class="card-grid">
              <EntityCard
                :animate="false"
                v-for="(item, i) in appleStore.libraryItems"
                :key="item.id"
                :index="i"
                :title="item.name"
                :subtitle="item.subtitle"
                :cover="item.cover ? coverSrc(item.cover) : ''"
                :round="librarySection === 'artists'"
                :playable="librarySection !== 'artists'"
                @open="openCard(item)"
                @play="playCard(item)"
              />
            </div>
            <nav v-if="appleStore.libraryPageCount > 1 && appleStore.libraryItems.length" class="pager" :aria-label="t('apple.pagination')">
              <IconButton :label="t('apple.prevPage')" :disabled="appleStore.libraryPage === 0 || busy" @click="goToPage(appleStore.libraryPage - 1)">
                <ChevronLeft :size="18" />
              </IconButton>
              <span class="pager-status" aria-live="polite">
                {{ t("apple.pageOf", { page: appleStore.libraryPage + 1, total: appleStore.libraryPageCount }) }}
              </span>
              <IconButton :label="t('apple.nextPage')" :disabled="!pagerHasNext || busy" @click="goToPage(appleStore.libraryPage + 1)">
                <ChevronRight :size="18" />
              </IconButton>
            </nav>
          </div>
        </div>
        </Transition>
      </template>
      </div>
      </Transition>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onActivated, onMounted, ref, watch } from "vue"
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Cable, CircleAlert, ChevronLeft, ChevronRight, Search } from "@lucide/vue"
import { onBeforeRouteLeave, useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { useAppleStore } from "../store/apple.js"
import { usePlayerStore } from "../store/player.js"
import PageHeader from "./ui/PageHeader.vue"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"
import EmptyState from "./ui/EmptyState.vue"
import BaseButton from "./ui/BaseButton.vue"
import Tabs from "./ui/Tabs.vue"
import Select from "./ui/Select.vue"
import IconButton from "./ui/IconButton.vue"
import AppleHero from "./AppleHero.vue"
import AppleSearchBox from "./AppleSearchBox.vue"
import AppleSkeletons from "./AppleSkeletons.vue"
import AppleTrackList from "./AppleTrackList.vue"

const { t } = useI18n()
const router = useRouter()
const appleStore = useAppleStore()
const playerStore = usePlayerStore()

const activeTab = ref("home")
const librarySection = ref("songs")
const searched = ref(false)
const searchedQuery = ref("")
const searchBox = ref(null)
const detail = ref(null)
const detailLoading = ref(false)
const localErrorKey = ref(null)
const localErrorRaw = ref("")
const statusLoaded = ref(false)

// Why Apple Music can't be used on this machine yet, or null when it can.
// (The settings card owns the actions; the page just explains and points there.)
const notReady = computed(() => {
  if (!appleStore.supported) {
    const wsl = appleStore.reason === "wsl2-missing" || appleStore.reason === "no-distro"
    return {
      title: t(wsl ? "apple.setup.wslTitle" : "apple.setup.unsupportedTitle"),
      description: t(wsl ? "settings.connectors.apple.wslMissing" : "settings.connectors.apple.unsupported"),
      settings: wsl,
    }
  }
  if (!appleStore.helperPresent) {
    return { title: t("apple.setup.helperTitle"), description: t("apple.setup.helperBody"), settings: false }
  }
  if (!appleStore.runtimeReady) {
    return { title: t("apple.setup.runtimeTitle"), description: t("apple.setup.runtimeBody"), settings: true }
  }
  return null
})

// Errors cross the IPC boundary as plain messages, so auth failures are spotted by text.
const AUTH_ERROR = /unauthori[sz]ed|not signed in|media-user-token|HTTP 40[13]\b/i
const authError = computed(() => AUTH_ERROR.test(String(localErrorRaw.value || appleStore.error || "")))
let retryAction = null

// Radio is hidden until station playback exists; the store still has loadRadio().
const TAB_IDS = ["home", "search", "library"]
const SECTION_IDS = ["songs", "playlists", "albums", "artists"]

const tabItems = computed(() => TAB_IDS.map((id) => ({ id, label: t(`apple.tabs.${id}`) })))
const sectionItems = computed(() => SECTION_IDS.map((id) => ({ id, label: t(`apple.${id}`) })))

const results = computed(() => appleStore.searchResults)
const hasResults = computed(() =>
  Object.values(results.value).some((list) => Array.isArray(list) && list.length)
)
const libraryRows = computed(() =>
  appleStore.libraryItems.map((item) => ({
    ...item,
    title: item.title || item.name,
    artist: item.artist || item.subtitle,
  }))
)

const detailTracks = computed(() => detail.value?.tracks || detail.value?.topSongs || [])

// Sorting is client-side, offered once every page has arrived. "default"
// keeps Apple's own order (or its reverse), which is the only order that means anything for an
// album, so Play All and the row numbers follow whatever is on screen.
const sortKey = ref("default")
const sortDir = ref("asc")
const sortOptions = computed(() => [
  { value: "default", label: t("apple.sortDefault") },
  { value: "title", label: t("sort.name") },
  { value: "artist", label: t("sort.artist") },
  { value: "album", label: t("sort.album") },
  { value: "duration", label: t("sort.duration") },
])
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })
const sortedTracks = computed(() => {
  const list = detailTracks.value
  if (sortKey.value === "default") return sortDir.value === "asc" ? list : [...list].reverse()
  const key = sortKey.value
  const sign = sortDir.value === "asc" ? 1 : -1
  const val = (x) => (key === "duration" ? Number(x.duration) || 0 : String(x[key] || ""))
  return [...list].sort((a, b) => {
    const A = val(a)
    const B = val(b)
    const r = key === "duration" ? A - B : collator.compare(A, B)
    return sign * (r || collator.compare(String(a.title || ""), String(b.title || "")))
  })
})
const busy = computed(() => appleStore.loading || detailLoading.value)
// Keys the content wrapper so switching tab or library section crossfades.
const contentKey = computed(() =>
  activeTab.value === "library" ? `library-${librarySection.value}` : activeTab.value
)

// Friendly copy only; the raw message goes to the log, not the user.
const errorMessage = computed(() => {
  if (authError.value) return t("apple.errors.signedOut")
  if (localErrorKey.value) return t(`apple.errors.${localErrorKey.value}`)
  return appleStore.error ? t("apple.errors.load") : ""
})

const metaLine = computed(() => {
  if (!appleStore.signedIn) return t("apple.disconnected")
  return (appleStore.storefront || "us").toUpperCase()
})

function coverSrc(filePath, width = null) {
  if (!filePath) return ""
  const base = `echovault://${filePath}`
  return width ? `${base}?w=${width}` : base
}

function fail(key, err, retry) {
  localErrorKey.value = key
  localErrorRaw.value = String(err?.message || err || "")
  retryAction = retry || null
  window.api?.warn?.(`apple :: ${key} failed: ${err?.message || err}`)
}

function clearError() {
  localErrorKey.value = null
  localErrorRaw.value = ""
  retryAction = null
}

async function refreshStatus() {
  await appleStore.fetchStatus()
  statusLoaded.value = true
  if (appleStore.signedIn && activeTab.value === "home" && !appleStore.homeShelves.length) {
    appleStore.loadHome()
  }
}

onMounted(() => {
  refreshStatus()
  consumePending()
})

// The page is kept alive (see App.vue), so tab, search, detail and scroll survive
// a trip to Settings. Coming back re-reads the status: the user may have just
// signed in, finished setup, or signed out.
const scroller = () => document.querySelector(".content-area")
let savedScroll = 0
let firstActivation = true

// A card handed over by another page (search): Back returns there.
let cameFromOutside = false

function consumePending() {
  const card = appleStore.pendingCard
  if (!card) return
  appleStore.pendingCard = null
  openCard(card)
  cameFromOutside = true
  savedScroll = 0
  const el = scroller()
  if (el) el.scrollTop = 0
}

function backFromDetail() {
  const goBack = cameFromOutside
  cameFromOutside = false
  closeDetail()
  if (goBack) router.back()
}

onBeforeRouteLeave(() => {
  savedScroll = scroller()?.scrollTop || 0
  cameFromOutside = false // left some other way; Back now means "close"
})

onActivated(() => {
  consumePending()
  if (firstActivation) {
    firstActivation = false
    return
  }
  refreshStatus()
  nextTick(() => requestAnimationFrame(() => {
    const el = scroller()
    if (el) el.scrollTop = savedScroll
  }))
})

// Signing out elsewhere must not leave the old account's pages on screen.
watch(
  () => appleStore.signedIn,
  (signedIn) => {
    if (signedIn) return
    closeDetail()
    clearSearch()
    activeTab.value = "home"
  }
)

function reloadActiveTab() {
  if (activeTab.value === "home") return appleStore.loadHome()
  if (activeTab.value === "library") return appleStore.loadLibrary(librarySection.value, appleStore.libraryPage)
  if (activeTab.value === "search" && searchedQuery.value) return appleStore.runSearch(searchedQuery.value)
  return null
}

function retry() {
  const action = retryAction
  clearError()
  if (action) action()
  else reloadActiveTab()
}

function selectTab(id) {
  closeDetail()
  clearError()
  activeTab.value = id
  if (id === "home" && !appleStore.homeShelves.length) appleStore.loadHome()
  if (id === "library") appleStore.loadLibrary(librarySection.value)
  if (id === "search") nextTick(() => searchBox.value?.focus())
}

const pagerHasNext = computed(() => appleStore.libraryPage + 1 < appleStore.libraryPageCount)

// Page changes land at the top of the list, not wherever the pager was.
async function goToPage(page) {
  if (page < 0 || busy.value) return
  clearError()
  await appleStore.loadLibrary(librarySection.value, page)
  scroller()?.scrollTo({ top: 0 })
}

function selectLibrarySection(sec) {
  librarySection.value = sec
  clearError()
  appleStore.loadLibrary(sec)
}

async function doSearch(q) {
  clearError()
  if (!q) return
  searchedQuery.value = q
  searched.value = true
  await appleStore.runSearch(q)
}

async function shuffleCollection(tracks, loadId) {
  if (!tracks?.length) return
  const start = Math.floor(Math.random() * tracks.length)
  await playerStore.playQueue(tracks, start, loadId)
  if (!playerStore.shuffleEnabled) playerStore.toggleShuffle()
}

function clearSearch() {
  searched.value = false
  searchedQuery.value = ""
  clearError()
}

function playCollection(tracks, startIndex = 0, loadId = null) {
  if (!tracks?.length) return
  playerStore.playQueue(tracks, startIndex, loadId)
}

function kindOf(item) {
  const type = String(item?.type || "")
  const id = String(item?.id || "")
  if (type.includes("album") || id.startsWith("l.")) return "album"
  if (type.includes("playlist") || id.startsWith("p.")) return "playlist"
  if (type.includes("artist") || id.startsWith("r.")) return "artist"
  return null
}

async function fetchCardDetail(item) {
  const id = String(item?.id || "")
  const kind = kindOf(item)
  if (!id || !kind || !window.api?.apple) return null
  const load = { album: "getAlbum", playlist: "getPlaylist", artist: "getArtist" }[kind]
  const data = await window.api.apple[load](id)
  return { ...data, kind, loadId: ++loadCount, loadingMore: Boolean(data?.next) }
}

let loadCount = 0

// Fetch a long playlist's remaining pages. Runs to the end even if the user
// leaves the page, because the queue may be playing from it.
async function loadRest(loaded) {
  let next = loaded?.next
  if (!next) return
  // The page on screen is the reactive copy of `loaded`; write through it.
  const shown = () => (detail.value?.loadId === loaded.loadId ? detail.value : null)
  try {
    while (next) {
      const page = await window.api.apple.getPlaylistPage(next, loaded.coverUrl)
      const target = shown()?.tracks || loaded.tracks
      target.push(...page.tracks)
      playerStore.extendQueue(loaded.loadId, page.tracks)
      next = page.next
    }
  } catch (err) {
    fail("partial", err)
  }
  const view = shown()
  if (view) view.loadingMore = false
}

let openToken = 0

// Show the page the moment a card is clicked, using what the card already has
// (name, cover, subtitle), and fill in tracks when the API answers.
async function openCard(item) {
  clearError()
  const kind = kindOf(item)
  if (!kind) return
  const mine = ++openToken
  if (!detail.value) cameFromOutside = false
  sortKey.value = "default"
  sortDir.value = "asc"
  detail.value = {
    id: item.id,
    name: item.name,
    subtitle: item.subtitle,
    cover: item.cover,
    kind,
    pending: true,
  }
  detailLoading.value = true
  try {
    const loaded = await fetchCardDetail(item)
    if (mine !== openToken) return // user went back or opened something else
    detail.value = loaded || null
    loadRest(loaded)
  } catch (err) {
    if (mine !== openToken) return
    detail.value = null
    fail("open", err, () => openCard(item))
  } finally {
    if (mine === openToken) detailLoading.value = false
  }
}

async function playCard(item) {
  clearError()
  try {
    const loaded = await fetchCardDetail(item)
    const tracks = loaded?.tracks || loaded?.topSongs || []
    if (tracks.length) {
      await playerStore.playQueue(tracks, 0, loaded.loadId)
      loadRest(loaded)
    } else {
      fail("noTracks", "no playable tracks")
    }
  } catch (err) {
    fail("play", err, () => playCard(item))
  }
}

function closeDetail() {
  sortKey.value = "default"
  sortDir.value = "asc"
  openToken++
  detailLoading.value = false
  detail.value = null
}

function goToSettings() {
  router.push({ path: "/settings", query: { tab: "connectors" } })
}
</script>

<style scoped>
.loading-more {
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
}

.apple-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* Streaming-quality readout: same mono + meter language as the signal chip. */
.stream-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 4px 12px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.04em;
  color: var(--text-secondary);
  white-space: nowrap;
}

.stream-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-tertiary);
}

.stream-chip.q-hires {
  color: var(--text-primary);
  border-color: color-mix(in srgb, var(--meter-low) 45%, transparent);
}

.stream-chip.q-hires .stream-dot {
  background: var(--meter-low);
}

.error-bar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
  background: color-mix(in srgb, var(--danger) 10%, var(--surface-1));
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.error-bar svg {
  flex: none;
  color: var(--danger);
}

.error-text {
  flex: 1;
}

.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-4);
}

.toolbar > :deep(.apple-search) {
  flex: 1;
  min-width: 240px;
}

.stage {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

/* Content swaps (tab, library section, browse <-> detail): a plain crossfade. */
.swap-enter-active {
  transition: opacity var(--dur-base) var(--ease-out);
}

.swap-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.swap-enter-from {
  opacity: 0;
}

.swap-leave-to {
  opacity: 0;
}

/* Thin indeterminate bar: proof of life while the API answers. */
.progress {
  position: relative;
  height: 2px;
  margin-top: calc(var(--space-2) * -1);
  overflow: hidden;
  border-radius: 2px;
  opacity: 0;
  transition: opacity var(--dur-base) var(--ease-out);
}

.progress.on {
  opacity: 1;
  transition-delay: 120ms; /* skip it for instant loads */
}

.progress span {
  position: absolute;
  inset: 0;
  width: 40%;
  border-radius: 2px;
  background: var(--accent);
  animation: apple-progress 1.2s var(--ease-in-out) infinite;
}

@keyframes apple-progress {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(250%);
  }
}

:root[data-motion="reduced"] .progress span {
  animation: none;
  width: 100%;
  opacity: 0.5;
}

@media (prefers-reduced-motion: reduce) {
  .progress span {
    animation: none;
    width: 100%;
    opacity: 0.5;
  }
}

.shelves,
.results,
.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.block {
  gap: var(--space-3);
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-3);
}

.block-head .section-title {
  margin-right: auto;
}

.sort-controls {
  display: flex;
  align-items: center;
  gap: var(--space-1);
}

.section-title {
  margin: 0;
  font-weight: 600;
  font-size: var(--font-size-lg);
  letter-spacing: -0.01em;
  color: var(--text-primary);
}

.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: var(--space-4);
}

.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  padding: var(--space-4) 0 var(--space-2);
}

.pager-status {
  min-width: 9ch;
  text-align: center;
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}
</style>
