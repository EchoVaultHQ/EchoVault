<template>
  <div class="playlists-wrapper">
    <!-- Playlists grid -->
    <div v-if="!selectedPlaylist" class="playlists-page">
      <PageHeader :title="t('nav.playlists')" :meta="gridMeta">
        <template #actions>
          <input
            v-model="filterText"
            class="grid-filter"
            type="search"
            :placeholder="t('playlist.filter')"
            :aria-label="t('playlist.filter')"
          />
          <Select v-model="gridSort" pill :options="gridSortOptions" :aria-label="t('playlist.sortBy')" />
          <BaseButton variant="secondary" data-action="create-smart" @click="smartDialog = {}">
            <Wand2 :size="16" aria-hidden="true" />
            {{ t("smart.new") }}
          </BaseButton>
          <BaseButton variant="primary" data-action="create" @click="dialog = { mode: 'create' }">
            <Plus :size="16" aria-hidden="true" />
            {{ t("playlist.create") }}
          </BaseButton>
        </template>
      </PageHeader>

      <div v-if="playlistsStore.loading && !playlists.length" class="grid-skeleton" role="status" :aria-label="t('nav.loadingPlaylists')">
        <Skeleton v-for="n in 6" :key="n" class="skeleton-card" />
      </div>

      <div v-else-if="playlistsStore.error && !playlists.length" class="grid-state" role="alert">
        <p>{{ t("playlist.loadFailed") }}</p>
        <BaseButton variant="secondary" @click="playlistsStore.loadPlaylists(true)">{{ t("playlist.retry") }}</BaseButton>
      </div>

      <template v-else>
        <section v-if="showSmartLists" class="grid-section" :aria-label="t('playlist.smartLists')">
          <h2 class="section-title">{{ t("playlist.smartLists") }}</h2>
          <div class="playlists-container">
            <EntityCard
              v-if="smartMatches('liked')"
              :title="t('liked.title')"
              :subtitle="countLabel(playlistsStore.likedCount)"
              :play-label="t('playlist.play')"
              :animate="!seen"
              :index="0"
              @open="selectPlaylist('liked')"
              @play="playPlaylist({ liked: true, id: 'liked', name: t('liked.title') })"
            >
              <template #art>
                <span class="smart-tile smart-liked"><Heart :size="44" fill="currentColor" aria-hidden="true" /></span>
              </template>
            </EntityCard>
            <EntityCard
              v-if="smartMatches('enhanced') && enhancedCount > 0"
              :title="t('enhancedPlaylist.title')"
              :subtitle="countLabel(enhancedCount)"
              :play-label="t('playlist.play')"
              :animate="!seen"
              :index="1"
              @open="selectPlaylist('enhanced')"
              @play="playPlaylist({ enhanced: true, id: 'enhanced', name: t('enhancedPlaylist.title') })"
            >
              <template #art>
                <span class="smart-tile smart-enhanced"><Sparkles :size="44" aria-hidden="true" /></span>
              </template>
            </EntityCard>
          </div>
        </section>

        <section class="grid-section" :aria-label="t('playlist.yourPlaylists')">
          <h2 class="section-title">{{ t("playlist.yourPlaylists") }}</h2>
          <div v-if="visiblePlaylists.length" class="playlists-container">
            <EntityCard
              v-for="(p, i) in visiblePlaylists"
              :key="p.id"
              :cover="p.coverUrl || ''"
              :title="p.name"
              :subtitle="p.server_id ? `${countLabel(p.track_count)} · ${serverName(p.server_id)}` : countLabel(p.track_count)"
              :play-label="t('playlist.play')"
              :animate="!seen"
              :index="i + 2"
              @open="selectPlaylist(p.id)"
              @play="playPlaylist(p)"
            />
          </div>
          <div v-else-if="playlists.length" class="grid-state">
            <p>{{ t("playlist.noMatch", { q: filterText }) }}</p>
            <BaseButton variant="ghost" @click="filterText = ''">{{ t("playlist.clearFilter") }}</BaseButton>
          </div>
          <div v-else class="grid-state">
            <ListMusic :size="40" class="empty-icon" aria-hidden="true" />
            <h3>{{ t("playlist.noPlaylistsTitle") }}</h3>
            <p>{{ t("playlist.noPlaylistsBody") }}</p>
            <BaseButton variant="primary" @click="dialog = { mode: 'create' }">
              <Plus :size="16" aria-hidden="true" />{{ t("playlist.create") }}
            </BaseButton>
          </div>
        </section>
      </template>
    </div>

    <!-- Playlist detail -->
    <div v-else class="playlist-view">
      <div class="playlist-hero">
        <div class="hero-cover">
          <span v-if="selectedPlaylist === 'liked'" class="smart-tile smart-liked"><Heart :size="72" fill="currentColor" aria-hidden="true" /></span>
          <span v-else-if="selectedPlaylist === 'enhanced'" class="smart-tile smart-enhanced"><Sparkles :size="72" aria-hidden="true" /></span>
          <span v-else-if="isMix || smartRules" class="smart-tile smart-default"><Wand2 :size="64" aria-hidden="true" /></span>
          <Cover v-else-if="currentPlaylistCover" :src="currentPlaylistCover" alt="" :size="232" radius="lg" :thumb-width="512" />
          <span v-else class="smart-tile smart-default"><Music :size="64" aria-hidden="true" /></span>
        </div>
        <div class="hero-info">
          <p class="playlist-type">{{ kicker }}</p>
          <h1 :title="currentPlaylistName">
            <BrandMark v-if="currentServer" :type="currentServer.type" :size="22" :title="currentServer.name" />
            {{ currentPlaylistName }}
          </h1>
          <p class="playlist-meta">
            {{ metaLine }}
            <span v-if="playingFromHere" class="now-playing">{{ t("playlist.nowPlaying") }}</span>
          </p>
          <div class="hero-actions">
            <BaseButton variant="primary" size="lg" :disabled="!currentTracks.length" @click="playFromStart">
              <Play :size="18" fill="currentColor" aria-hidden="true" />{{ t("playlist.play") }}
            </BaseButton>
            <BaseButton variant="secondary" size="lg" :disabled="!currentTracks.length" @click="shuffleAndPlay">
              <Shuffle :size="18" aria-hidden="true" />{{ t("playlist.shuffle") }}
            </BaseButton>
            <BaseButton
              v-if="isManual"
              variant="secondary"
              size="lg"
              :aria-expanded="finderOpen"
              @click="toggleFinder"
            >
              <Plus :size="18" aria-hidden="true" />{{ t("playlistPicker.addSongs") }}
            </BaseButton>
            <div v-if="isRealPlaylist" class="hero-more">
              <button
                ref="moreBtn"
                type="button"
                class="more-options-btn"
                :aria-label="t('playlist.moreOptions')"
                aria-haspopup="menu"
                :aria-expanded="heroMenuOpen"
                @click.stop="toggleHeroMenu"
              >
                <Ellipsis :size="18" aria-hidden="true" />
              </button>
              <div v-if="heroMenuOpen" ref="heroMenuEl" class="hero-menu" role="menu" @keydown="onHeroMenuKey">
                <button v-if="smartRules" type="button" role="menuitem" class="dropdown-item" @click="openRules">
                  <Wand2 :size="16" aria-hidden="true" /><span>{{ t("smart.edit") }}</span>
                </button>
                <button type="button" role="menuitem" class="dropdown-item" @click="openRename">
                  <PencilLine :size="16" aria-hidden="true" /><span>{{ t("playlist.rename") }}</span>
                </button>
                <button type="button" role="menuitem" class="dropdown-item danger" @click="openDelete">
                  <Trash2 :size="16" aria-hidden="true" /><span>{{ t("playlist.delete") }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <PlaylistSongFinder
        v-if="isManual && trackState === 'ready' && (finderOpen || !currentTracks.length)"
        ref="finderEl"
        :playlist-id="selectedPlaylist"
        :member-ids="memberIds"
        :closable="!!currentTracks.length"
        @close="finderOpen = false"
      />

      <div class="playlist-tracks">
        <div v-if="trackState === 'loading'" class="tracks-skeleton" role="status" :aria-label="t('playlist.loadingTracks')">
          <Skeleton v-for="n in 6" :key="n" class="skeleton-row" />
        </div>

        <div v-else-if="trackState === 'error'" class="grid-state" role="alert">
          <p>{{ t("playlist.tracksFailed") }}</p>
          <BaseButton variant="secondary" @click="retryTracks">{{ t("playlist.retry") }}</BaseButton>
        </div>

        <div v-else-if="!sortedTracks.length && (isMix || smartRules)" class="grid-state">
          <ListMusic :size="40" class="empty-icon" aria-hidden="true" />
          <h2>{{ t("smart.empty") }}</h2>
        </div>

        <div v-else-if="!sortedTracks.length && !isRealPlaylist" class="grid-state">
          <ListMusic :size="40" class="empty-icon" aria-hidden="true" />
          <h2>{{ emptyTitle }}</h2>
          <p>{{ emptyBody }}</p>
          <BaseButton variant="primary" @click="router.push(selectedPlaylist === 'enhanced' ? '/enhance' : '/songs')">
            {{ selectedPlaylist === "enhanced" ? t("nav.enhance") : t("playlist.browseAllSongs") }}
          </BaseButton>
        </div>

        <template v-else-if="sortedTracks.length">
          <div v-if="selectedIds.length && isManual" class="selection-bar" role="region" :aria-label="t('playlist.selected', { count: selectedIds.length })">
            <span class="selection-count">{{ t("playlist.selected", { count: selectedIds.length }) }}</span>
            <BaseButton variant="danger" size="sm" @click="removeSelected">
              <Trash2 :size="14" aria-hidden="true" />{{ t("playlist.removeSelected") }}
            </BaseButton>
            <BaseButton variant="ghost" size="sm" @click="selectedIds = []">{{ t("playlist.clearSelection") }}</BaseButton>
          </div>
          <SelectionBar v-if="!isManual" :tracks="pickedTracks" @clear="selectedIds = []" />
          <TrackList
            v-model:selected="selectedIds"
            :tracks="sortedTracks"
            :currentTrack="player.currentTrack"
            :formatDuration="formatTime"
            :currentPlaylistId="isManual ? selectedPlaylist : null"
            selectable
            sortable
            :sort-field="sortField"
            :sort-direction="sortDirection"
            :reorderable="isManual && !thisPlaylist?.server_id && sortField === 'default'"
            @reorder="reorderTracks"
            @sort="toggleSort"
            @select="playTrack"
            @remove-from-playlist="handleRemoveFromPlaylist"
          />
        </template>
      </div>
    </div>

    <PromptDialog
      :open="!!dialog"
      :title="dialogTitle"
      :message="dialog?.mode === 'delete' ? t('nav.deleteBody') : ''"
      :label="dialog?.mode === 'delete' ? '' : t('nav.dialogNameLabel')"
      :initial="dialog?.mode === 'rename' ? dialog.name : ''"
      :confirm-label="dialogConfirmLabel"
      :cancel-label="t('common.cancel')"
      :danger="dialog?.mode === 'delete'"
      :choices="dialog?.mode === 'create' ? saveChoices : []"
      :choice-label="t('playlistPicker.saveOn')"
      @confirm="onDialogConfirm"
      @cancel="dialog = null"
    />
    <SmartPlaylistDialog
      :open="!!smartDialog"
      :initial="smartDialog"
      @save="saveSmart"
      @cancel="smartDialog = null"
    />
  </div>
</template>

<script>
// Module scope: survives the component being remounted, so the card entrance plays once per session.
let playlistsGridSeen = false
</script>

<script setup>
import SelectionBar from "./SelectionBar.vue"
import { fold } from "../../shared/textMatch.js"
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from "vue"
import { useRoute, useRouter } from "vue-router"
import { storeToRefs } from "pinia"
import { Play, Shuffle, Sparkles, ListMusic, Ellipsis, PencilLine, Trash2, Plus, Heart, Music, Wand2 } from "@lucide/vue"
import { usePlayerStore } from "../store/player.js"
import { usePlaylistsStore, saveOn } from "../store/playlists.js"
import { useSourcesStore } from "../store/sources.js"
import BrandMark from "./ui/BrandMark.vue"
import { useEnhanceStore } from "../store/enhance.js"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import EntityCard from "./ui/EntityCard.vue"
import Cover from "./ui/Cover.vue"
import Select from "./ui/Select.vue"
import Skeleton from "./ui/Skeleton.vue"
import PromptDialog from "./ui/PromptDialog.vue"
import PlaylistSongFinder from "./PlaylistSongFinder.vue"
import TrackList from "./TrackList.vue"
import SmartPlaylistDialog from "./SmartPlaylistDialog.vue"
import { isMixId, mixTitle } from "../utils/mixes.js"
import { useTrackSort } from "../utils/useTrackSort.js"
import { describeFormat } from "../utils/audioFormat.js"
import { attachCoverUrl } from "../utils/trackFormat.js"
import { formatTime, formatTotalDuration } from "../utils/playerUtils.js"
import { useI18n } from "vue-i18n"

const { t } = useI18n()
const player = usePlayerStore()
const route = useRoute()
const router = useRouter()
const playlistsStore = usePlaylistsStore()
const { playlists } = storeToRefs(playlistsStore)
const enhanceStore = useEnhanceStore()

const selectedPlaylist = computed(() => route.params.id ?? null)
const isMix = computed(() => isMixId(selectedPlaylist.value))
const isRealPlaylist = computed(
  () => !!selectedPlaylist.value && !isMix.value && !["liked", "enhanced"].includes(String(selectedPlaylist.value)),
)

// The cards animate in once per session; coming back from a playlist doesn't replay it.
const seen = ref(playlistsGridSeen)

// ---- small helpers ------------------------------------------------------------
const toast = (message, type = "info", action) =>
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type, action } }))
const logError = (what, err) => window.api.error?.(`Playlists :: ${what}: ${err?.message ?? err}`)
const countLabel = (n) => (n == null ? "" : t("tracks.count", n))

// ---- grid -----------------------------------------------------------------------
const filterText = ref("")
const gridSort = ref(localStorage.getItem("echovault-sort-playlists-grid") || "recent")
watch(gridSort, (v) => localStorage.setItem("echovault-sort-playlists-grid", v))
const gridSortOptions = computed(() => [
  { value: "recent", label: t("playlist.sort.recent") },
  { value: "name", label: t("playlist.sort.name") },
  { value: "tracks", label: t("playlist.sort.tracks") },
])

const gridMeta = computed(() =>
  playlistsStore.loading && !playlists.value.length ? "" : t("playlist.countPlaylists", playlists.value.length),
)

const visiblePlaylists = computed(() => {
  const q = filterText.value.trim().toLowerCase()
  const list = q ? playlists.value.filter((p) => fold(p.name).includes(fold(q))) : [...playlists.value]
  if (gridSort.value === "name") return list.sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { numeric: true, sensitivity: "base" }))
  if (gridSort.value === "tracks") return list.sort((a, b) => (b.track_count || 0) - (a.track_count || 0))
  return list.sort((a, b) => b.id - a.id)
})

const enhancedCount = ref(0)
const smartMatches = (kind) => {
  const q = filterText.value.trim().toLowerCase()
  if (!q) return true
  return (kind === "liked" ? t("liked.title") : t("enhancedPlaylist.title")).toLowerCase().includes(q)
}
const showSmartLists = computed(() => smartMatches("liked") || (smartMatches("enhanced") && enhancedCount.value > 0))

function selectPlaylist(id) {
  router.push(id ? `/playlists/${id}` : "/playlists")
}

// ---- tracks of the open playlist ---------------------------------------------
const likedTracks = ref([])
const enhancedTracks = ref([])
const playlistTracks = ref({})
const loadState = ref({}) // id -> "loading" | "ready" | "error"

async function fetchTracks(kind, id) {
  const raw =
    kind === "liked" ? await window.api.getLikedTracks()
    : kind === "enhanced" ? await window.api.getEnhancedTracks()
    : kind === "mix" ? await window.api.getMixTracks(id)
    : await window.api.getPlaylistTracks(id)
  return (raw || []).map(attachCoverUrl)
}

async function loadTracksFor(id, { quiet = false } = {}) {
  const key = String(id)
  if (!quiet) loadState.value = { ...loadState.value, [key]: "loading" }
  try {
    const kind = key === "liked" || key === "enhanced" ? key : isMixId(key) ? "mix" : "playlist"
    const tracks = await fetchTracks(kind, id)
    if (key === "liked") likedTracks.value = tracks
    else if (key === "enhanced") {
      enhancedTracks.value = tracks
      enhancedCount.value = tracks.length
    } else playlistTracks.value = { ...playlistTracks.value, [key]: tracks }
    loadState.value = { ...loadState.value, [key]: "ready" }
  } catch (err) {
    logError("load tracks", err)
    loadState.value = { ...loadState.value, [key]: "error" }
    if (quiet) toast(t("playlist.tracksFailed"), "error")
  }
}

const currentTracks = computed(() => {
  const id = String(selectedPlaylist.value)
  if (id === "liked") return likedTracks.value
  if (id === "enhanced") return enhancedTracks.value
  return playlistTracks.value[id] || []
})
const trackState = computed(() => loadState.value[String(selectedPlaylist.value)] || "loading")
const memberIds = computed(() => currentTracks.value.map((tr) => tr.id))

const { sortField, sortDirection, sortedTracks, toggleSort } = useTrackSort(currentTracks, "echovault-sort-playlist", { resettable: true })

const selectedIds = ref([])
watch(() => route.params.id, () => (selectedIds.value = []))
watch(currentTracks, (list) => {
  const have = new Set(list.map((tr) => tr.id))
  selectedIds.value = selectedIds.value.filter((id) => have.has(id))
})

const pickedTracks = computed(() => sortedTracks.value.filter((tr) => selectedIds.value.includes(tr.id)))

function retryTracks() {
  loadTracksFor(selectedPlaylist.value)
}

// ---- hero info -----------------------------------------------------------------
const thisPlaylist = computed(() => playlists.value.find((p) => String(p.id) === String(selectedPlaylist.value)) || null)
// the spec of the open smart playlist; null for every other kind
const smartRules = computed(() => (thisPlaylist.value?.rules ? JSON.parse(thisPlaylist.value.rules) : null))
// songs are added, removed and reordered by hand only in a normal playlist
const isManual = computed(() => isRealPlaylist.value && !smartRules.value)
const currentPlaylistName = computed(() => {
  if (isMix.value) return mixTitle(t, selectedPlaylist.value)
  if (selectedPlaylist.value === "liked") return t("liked.title")
  if (selectedPlaylist.value === "enhanced") return t("enhancedPlaylist.title")
  return thisPlaylist.value?.name || ""
})
const currentPlaylistCover = computed(() => (isRealPlaylist.value ? thisPlaylist.value?.coverUrl || null : null))
const kicker = computed(() => {
  if (isMix.value) return t("smart.mix")
  return isManual.value ? t("playlist.type.playlist") : t("playlist.type.smart")
})

// "38 FLAC · 6 MP3": the honest format mix of what is in the playlist
const formatMix = computed(() => {
  const counts = new Map()
  for (const tr of currentTracks.value) {
    const codec = describeFormat(tr).codec
    if (codec) counts.set(codec, (counts.get(codec) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${n} ${c}`).join(" · ")
})
const metaLine = computed(() => {
  if (trackState.value !== "ready") return ""
  const total = currentTracks.value.reduce((sum, tr) => sum + (tr.duration || 0), 0)
  return [t("tracks.count", currentTracks.value.length), formatTotalDuration(total), formatMix.value].filter(Boolean).join(" · ")
})

const sourceKey = computed(() => (isRealPlaylist.value ? `playlist-${selectedPlaylist.value}` : String(selectedPlaylist.value)))
const playingFromHere = computed(() => !!player.currentTrack && player.queueSource === sourceKey.value)

const emptyTitle = computed(() => (selectedPlaylist.value === "enhanced" ? t("playlist.emptyEnhancedTitle") : t("playlist.emptyLikedTitle")))
const emptyBody = computed(() => (selectedPlaylist.value === "enhanced" ? t("playlist.emptyEnhancedBody") : t("playlist.emptyLikedBody")))

// ---- playback --------------------------------------------------------------------
function queueMatches(source, tracks) {
  return (
    player.queueSource === source &&
    player.queue.length === tracks.length &&
    player.queue.every((q, i) => q.id === tracks[i].id)
  )
}

function startQueue(source, tracks, track) {
  // Rebuilt whenever the playlist's contents or order differ from the live queue, so Play and
  // Shuffle never use a stale order after songs were added, removed or re-sorted.
  if (!queueMatches(source, tracks)) {
    player.clearQueue()
    player.queue = tracks.map((tr) => ({ ...tr }))
    player.queueSource = source
  }
  const index = player.queue.findIndex((tr) => tr.file_path === track.file_path)
  if (index !== -1) {
    player.currentIndex = index
    player.setTrack(player.queue[index], false)
  } else {
    player.setTrack(track)
  }
}

function playTrack(track) {
  startQueue(sourceKey.value, sortedTracks.value, track)
}

function playFromStart() {
  if (sortedTracks.value.length) playTrack(sortedTracks.value[0])
}

function shuffleAndPlay() {
  if (!sortedTracks.value.length) return
  if (!player.shuffleEnabled) player.toggleShuffle()
  playTrack(sortedTracks.value[Math.floor(Math.random() * sortedTracks.value.length)])
}

// Play a playlist from its grid card without opening it
async function playPlaylist(p) {
  try {
    const kind = p.liked ? "liked" : p.enhanced ? "enhanced" : "playlist"
    const tracks = await fetchTracks(kind, p.id)
    if (!tracks.length) {
      toast(t("nav.emptyPlaylist", { name: p.name }), "info")
      return
    }
    startQueue(kind === "playlist" ? `playlist-${p.id}` : kind, tracks, tracks[0])
  } catch (err) {
    logError("play playlist", err)
    toast(t("nav.playlistFailed"), "error")
  }
}

// ---- editing ---------------------------------------------------------------------
async function handleRemoveFromPlaylist({ track, playlistId }) {
  try {
    await playlistsStore.removeTrack(playlistId, track)
    toast(t("playlist.removed", { title: track.title, name: currentPlaylistName.value }), "info", {
      label: t("home.undo"),
      handler: () => playlistsStore.addTrack(playlistId, track).catch((err) => logError("undo remove", err)),
    })
  } catch (err) {
    logError("remove track", err)
    toast(t("nav.playlistFailed"), "error")
  }
}

async function reorderTracks(ids) {
  const byId = new Map(currentTracks.value.map((tr) => [tr.id, tr]))
  currentTracks.value = ids.map((id) => byId.get(id)) // show it at once; the save refetches
  try {
    await playlistsStore.reorder(selectedPlaylist.value, ids)
  } catch (err) {
    logError("reorder playlist", err)
    toast(t("nav.playlistFailed"), "error")
  }
}

async function removeSelected() {
  const ids = new Set(selectedIds.value)
  const targets = currentTracks.value.filter((tr) => ids.has(tr.id))
  const playlistId = selectedPlaylist.value
  if (!targets.length) return
  try {
    for (const track of targets) await playlistsStore.removeTrack(playlistId, track)
    selectedIds.value = []
    toast(t("playlist.removedMany", { count: targets.length }), "info", {
      label: t("home.undo"),
      handler: async () => {
        try {
          for (const track of targets) await playlistsStore.addTrack(playlistId, track)
        } catch (err) {
          logError("undo remove many", err)
        }
      },
    })
  } catch (err) {
    logError("remove selected", err)
    toast(t("nav.playlistFailed"), "error")
  }
}

const sourcesStore = useSourcesStore()
sourcesStore.load()?.catch?.(() => {})
const saveChoices = computed(() => saveOn(sourcesStore.servers, t("playlistPicker.thisComputer")))
const serverName = (id) => sourcesStore.servers.find((s) => s.id === id)?.name || ""
const currentServer = computed(() => {
  const open = playlists.value.find((p) => String(p.id) === String(selectedPlaylist.value))
  return sourcesStore.servers.find((s) => s.id === open?.server_id)
})

const dialog = ref(null)
const dialogTitle = computed(() => {
  if (dialog.value?.mode === "rename") return t("playlist.renameTitle")
  if (dialog.value?.mode === "delete") return t("nav.deleteTitle", { name: dialog.value.name })
  return t("playlist.createNew")
})
const dialogConfirmLabel = computed(() => {
  if (dialog.value?.mode === "rename") return t("nav.dialogRename")
  if (dialog.value?.mode === "delete") return t("nav.dialogDelete")
  return t("nav.dialogCreate")
})

function openRename() {
  heroMenuOpen.value = false
  dialog.value = { mode: "rename", id: selectedPlaylist.value, name: currentPlaylistName.value }
}
function openDelete() {
  heroMenuOpen.value = false
  dialog.value = { mode: "delete", id: selectedPlaylist.value, name: currentPlaylistName.value }
}

async function onDialogConfirm(value, serverId) {
  const d = dialog.value
  dialog.value = null
  if (!d) return
  try {
    if (d.mode === "create") {
      const created = await playlistsStore.createPlaylist(value, serverId)
      // Land inside the new playlist, where the song finder is waiting.
      if (created?.id != null) router.push(`/playlists/${created.id}`)
    } else if (d.mode === "rename") {
      await playlistsStore.renamePlaylist(d.id, value)
    } else if (d.mode === "delete") {
      const viewing = String(selectedPlaylist.value) === String(d.id)
      await playlistsStore.deletePlaylist(d.id)
      toast(t("nav.deleted", { name: d.name }), "success")
      if (viewing) router.push("/playlists")
    }
  } catch (err) {
    logError(`${d.mode} playlist`, err)
    toast(t("nav.playlistFailed"), "error")
  }
}

// ---- smart playlists ----------------------------------------------------------------
const smartDialog = ref(null) // {} for a new one, { id, name, rules } when editing

function openRules() {
  heroMenuOpen.value = false
  smartDialog.value = { id: thisPlaylist.value.id, name: thisPlaylist.value.name, rules: smartRules.value }
}

async function saveSmart(playlist) {
  try {
    const { id } = await playlistsStore.saveSmart(playlist)
    smartDialog.value = null
    if (String(selectedPlaylist.value) !== String(id)) router.push(`/playlists/${id}`)
  } catch (err) {
    logError("save smart playlist", err)
    toast(t("nav.playlistFailed"), "error")
  }
}

// ---- hero menu ---------------------------------------------------------------------
const heroMenuOpen = ref(false)
const heroMenuEl = ref(null)
const moreBtn = ref(null)

async function toggleHeroMenu() {
  heroMenuOpen.value = !heroMenuOpen.value
  if (heroMenuOpen.value) {
    await nextTick()
    heroMenuEl.value?.querySelector("button")?.focus()
  }
}
function onHeroMenuKey(e) {
  const items = [...heroMenuEl.value.querySelectorAll("button")]
  const at = items.indexOf(document.activeElement)
  if (e.key === "Escape") {
    e.preventDefault()
    heroMenuOpen.value = false
    moreBtn.value?.focus()
  } else if (e.key === "ArrowDown") {
    e.preventDefault()
    items[(at + 1) % items.length].focus()
  } else if (e.key === "ArrowUp") {
    e.preventDefault()
    items[(at - 1 + items.length) % items.length].focus()
  } else if (e.key === "Tab") {
    heroMenuOpen.value = false
  }
}
const closeHeroMenu = () => (heroMenuOpen.value = false)

// ---- song finder -------------------------------------------------------------------
const finderOpen = ref(false)
const finderEl = ref(null)
async function toggleFinder() {
  finderOpen.value = !finderOpen.value
  if (finderOpen.value) {
    await nextTick()
    finderEl.value?.focusSearch?.()
  }
}
watch(() => route.params.id, () => (finderOpen.value = false))

// ---- data wiring -------------------------------------------------------------------
function loadForRoute(id) {
  if (!id) return
  loadTracksFor(id)
}
watch(() => route.params.id, (id) => loadForRoute(id), { immediate: true })

// Songs added/removed anywhere (picker, finder, track menus): refetch the open playlist quietly.
watch(
  () => playlistsStore.version,
  () => {
    if (isRealPlaylist.value) loadTracksFor(selectedPlaylist.value, { quiet: true })
  },
)
watch(() => player.likedUpdated, () => {
  playlistsStore.loadLikedCount(true)
  if (selectedPlaylist.value === "liked") loadTracksFor("liked", { quiet: true })
})
watch(() => enhanceStore.completedCount, refreshEnhancedCount)

// A playlist deleted elsewhere (side nav) while it is open
watch(
  [() => playlists.value, () => playlistsStore.loading, selectedPlaylist],
  () => {
    if (!isRealPlaylist.value || playlistsStore.loading || !playlists.value.length) return
    if (!thisPlaylist.value && !playlistsStore.error) {
      toast(t("playlist.notFound"), "info")
      router.replace("/playlists")
    }
  },
)

async function refreshEnhancedCount() {
  try {
    enhancedCount.value = ((await window.api.getEnhancedTracks()) || []).length
  } catch (err) {
    logError("count enhanced", err)
  }
}

onMounted(() => {
  playlistsStore.loadPlaylists()
  playlistsStore.loadLikedCount()
  refreshEnhancedCount()
  document.addEventListener("click", closeHeroMenu)
})
onUnmounted(() => {
  document.removeEventListener("click", closeHeroMenu)
  playlistsGridSeen = true
})
</script>

<style scoped>
.playlists-wrapper {
  width: 100%;
}

.grid-filter {
  width: 200px;
  height: 36px;
  padding: 0 var(--space-3);
  border: none;
  border-radius: var(--radius-full);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.grid-filter:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.grid-section {
  margin-bottom: var(--space-6);
}

.section-title {
  margin: 0 0 var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.playlists-container {
  margin-inline: calc(-1 * var(--space-3)); /* art lines up with the headings, as in Shelf */
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-1);
  max-width: 100%;
}

.grid-skeleton {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: var(--space-3);
}

.skeleton-card {
  aspect-ratio: 1;
  border-radius: var(--radius-lg);
}

.skeleton-row {
  height: 44px;
  margin-bottom: var(--space-2);
  border-radius: var(--radius-md);
}

.grid-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-5) 0;
  color: var(--text-secondary);
}

.grid-state h2,
.grid-state h3 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: var(--font-size-xl);
  color: var(--text-primary);
}

.grid-state p {
  margin: 0;
  max-width: 52ch;
}

.empty-icon {
  color: var(--text-tertiary);
}

/* Cover tiles for lists that have no artwork of their own: neutral, tinted by the theme accent */
.smart-tile {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  aspect-ratio: 1;
  border-radius: var(--radius-md);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.smart-liked {
  background: color-mix(in srgb, var(--accent) 80%, var(--surface-3));
  color: var(--accent-contrast);
}

.smart-enhanced {
  background: color-mix(in srgb, var(--accent) 22%, var(--surface-3));
  color: var(--accent);
}

.smart-default {
  background: var(--surface-3);
  color: var(--text-secondary);
}

/* ---- detail ---- */
.playlist-hero {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-5);
  padding: var(--space-4) 0 var(--space-5);
}

.hero-cover {
  width: 232px;
  height: 232px;
  flex: none;
}

.hero-cover :deep(.smart-tile) {
  border-radius: var(--radius-lg);
}

.hero-info {
  flex: 1 1 320px;
  min-width: 0;
}

.playlist-type {
  margin: 0 0 var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.hero-info h1 {
  margin: 0 0 var(--space-2);
  max-width: 100%;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(2rem, 3.4vw, 3rem); /* the same display step as PageHeader */
  line-height: 1.05;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.playlist-meta {
  margin: 0 0 var(--space-4);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.now-playing {
  margin-left: var(--space-2);
  color: var(--accent);
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.hero-more {
  position: relative;
}

.more-options-btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: none;
  border-radius: var(--radius-full);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
  cursor: pointer;
}

.more-options-btn:hover {
  background: var(--surface-3);
}

.more-options-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.hero-menu {
  position: absolute;
  top: calc(100% + var(--space-2));
  left: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  padding: var(--space-1);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: var(--shadow-float), inset 0 0 0 1px var(--border-strong);
}

.dropdown-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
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

.dropdown-item:hover,
.dropdown-item:focus-visible {
  background: var(--surface-2);
  outline: none;
}

.dropdown-item.danger {
  color: var(--danger);
}

.playlist-tracks {
  padding: 0;
}

.selection-bar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  box-shadow: inset 0 0 0 1px var(--border-strong);
}

.selection-count {
  margin-right: auto;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}
</style>
