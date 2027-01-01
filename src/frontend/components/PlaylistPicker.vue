<template>
  <div v-if="picker.isOpen" class="picker-overlay" @mousedown.self="picker.close()">
    <div
      class="picker anim-rise"
      role="dialog"
      aria-modal="true"
      :aria-label="t('playlistPicker.title')"
      @keydown.esc.stop="picker.close()"
    >
      <header class="picker-head">
        <Cover
          class="picker-art"
          :src="songCover"
          :alt="picker.track.title"
          :size="44"
          :thumb-width="96"
        />
        <div class="picker-song">
          <p class="picker-kicker t-caption">{{ t("playlistPicker.title") }}</p>
          <p class="picker-song-title">
            {{ multi ? t("playlistPicker.manySongs", { count: picker.count }) : picker.track.title }}
          </p>
          <p v-if="!multi && picker.track.artist" class="picker-song-artist">{{ showArtists(picker.track.artist) }}</p>
        </div>
      </header>

      <label class="picker-search">
        <Search :size="16" aria-hidden="true" />
        <input
          ref="searchEl"
          v-model="query"
          type="text"
          :placeholder="t('playlistPicker.search')"
          autocomplete="off"
        />
      </label>

      <div class="picker-list">
        <!-- Create a playlist right here, with this song already in it -->
        <button v-if="!creating" class="picker-new" @click="startCreate">
          <span class="row-art row-art-new"><Plus :size="20" /></span>
          <span class="row-name">{{ t("playlistPicker.newPlaylist") }}</span>
        </button>
        <div v-else class="picker-new-form">
          <span class="row-art row-art-new"><Plus :size="20" /></span>
          <input
            ref="newEl"
            v-model="newName"
            class="picker-new-input"
            type="text"
            :placeholder="t('playlistPicker.namePlaceholder')"
            @keydown.enter.prevent="createWithSong"
            @keydown.esc.stop="creating = false"
          />
          <button class="picker-create" :disabled="!newName.trim()" @click="createWithSong">
            {{ t("common.create") }}
          </button>
        </div>

        <button v-if="showLiked && !multi" class="picker-row picker-liked" :class="{ in: liked }" @click="toggleLiked">
          <span class="row-art row-art-liked"><Heart :size="18" fill="currentColor" /></span>
          <span class="row-text">
            <span class="row-name">{{ t("liked.title") }}</span>
          </span>
          <span class="row-check" aria-hidden="true"><Check :size="14" /></span>
        </button>

        <button
          v-for="p in visible"
          :key="p.id"
          class="picker-row"
          :class="{ in: member.has(p.id) }"
          :aria-pressed="member.has(p.id) ? 'true' : 'false'"
          @click="toggle(p)"
        >
          <Cover class="row-art" :src="p.coverUrl || ''" :alt="p.name" :size="40" :thumb-width="96" />
          <span class="row-text">
            <span class="row-name">
              <BrandMark v-if="p.server_id" :type="serverType(p.server_id)" :size="12" />
              {{ p.name }}
            </span>
            <span v-if="p.track_count != null" class="row-meta t-mono">{{ t("artists.tracks", p.track_count) }}</span>
          </span>
          <span class="row-check" aria-hidden="true"><Check :size="14" /></span>
        </button>

        <p v-if="query && !visible.length && !showLiked" class="picker-empty">{{ t("playlistPicker.noMatch") }}</p>
      </div>

      <footer class="picker-foot">
        <button class="picker-done" @click="picker.close()">{{ t("playlistPicker.done") }}</button>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { showArtists } from "../utils/artistLinks.js"
import { fold } from "../../shared/textMatch.js"
import { ref, computed, watch, nextTick } from "vue"
import { useI18n } from "vue-i18n"
import { Search, Plus, Heart, Check } from "@lucide/vue"
import Cover from "./ui/Cover.vue"
import BrandMark from "./ui/BrandMark.vue"
import { useSourcesStore } from "../store/sources.js"
import { usePlaylistPickerStore } from "../store/playlistPicker.js"
import { usePlaylistsStore, homeFor, isNotOnServer } from "../store/playlists.js"
import { usePlayerStore } from "../store/player.js"
import { useTrackLike } from "../utils/playerUtils.js"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"

const { t } = useI18n()
const sources = useSourcesStore()
const serverType = (id) => sources.servers.find((s) => s.id === id)?.type || "server"
const picker = usePlaylistPickerStore()
const playlistsStore = usePlaylistsStore()
const youtube = useYouTubeLibrary()
// YouTube songs go to the playlists on the listener's YouTube account.
const remote = computed(() => picker.tracks.length > 0 && picker.tracks.every((s) => s.source === "youtube"))
const store = computed(() => (remote.value ? youtube : playlistsStore))
// smart playlists pick their own songs
const lists = computed(() => (remote.value ? youtube.pickable : playlistsStore.playlists.filter((p) => !p.rules)))
const player = usePlayerStore()
const { toggleLikedSong } = useTrackLike(player)

const multi = computed(() => picker.count > 1)
const query = ref("")
const creating = ref(false)
const newName = ref("")
const member = ref(new Set())
const liked = ref(false)
const searchEl = ref(null)
const newEl = ref(null)

const songCover = computed(() => {
  const c = picker.track?.cover
  if (!c) return ""
  if (/^https?:/.test(c)) return c
  return c.startsWith("/") ? `echovault://${c}` : `echovault:///${c}`
})

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  const all = lists.value
  return q ? all.filter((p) => fold(p.name).includes(fold(q))) : all
})

const showLiked = computed(() => {
  const q = query.value.trim().toLowerCase()
  return !q || t("liked.title").toLowerCase().includes(q)
})

// Each time the picker opens for a song: reset, refresh, learn membership.
watch(
  () => picker.track,
  async (track) => {
    query.value = ""
    creating.value = false
    newName.value = ""
    member.value = new Set()
    liked.value = track?.source === "youtube" ? youtube.isLiked(track) : !!track?.isLiked
    if (!track) return
    await store.value.loadPlaylists()
    if (picker.count === 1) member.value = await store.value.membershipFor(track)
    await nextTick()
    searchEl.value?.focus()
  }
)

function toast(message) {
  window.api.showToast?.(message, "success")
}

function failed(err) {
  window.api.error?.(`PlaylistPicker :: ${err?.message ?? err}`)
  window.api.showToast?.(t(isNotOnServer(err) ? "playlistPicker.notOnServer" : "nav.playlistFailed"), "error")
}

async function toggle(p) {
  const track = picker.track
  const before = new Set(member.value)
  const next = new Set(before)
  // bulk: always adds every selected song; removing is done per song
  const removing = !multi.value && next.has(p.id)
  if (removing) next.delete(p.id)
  else next.add(p.id)
  member.value = next
  try {
    if (removing) await store.value.removeTrack(p.id, track)
    else for (const one of multi.value ? picker.tracks : [track]) await store.value.addTrack(p.id, one)
    toast(t(removing ? "playlistPicker.removed" : "playlistPicker.added", { name: p.name }))
  } catch (err) {
    member.value = before
    failed(err)
  }
}

async function toggleLiked() {
  await toggleLikedSong(picker.track)
  liked.value = !!picker.track.isLiked
}

async function startCreate() {
  creating.value = true
  await nextTick()
  newEl.value?.focus()
}

async function createWithSong() {
  const name = newName.value.trim()
  if (!name) return
  try {
    const to = store.value
    const created = await to.createAndAdd(name, picker.track, remote.value ? undefined : homeFor(picker.tracks))
    for (const extra of picker.tracks.slice(1)) await to.addTrack(created.id, extra)
    member.value = new Set([...member.value, created.id])
    creating.value = false
    newName.value = ""
    toast(t("playlistPicker.created", { name }))
  } catch (err) {
    failed(err)
  }
}
</script>

<style scoped>
.picker-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-overlay);
  display: grid;
  place-items: center;
  background: rgba(0, 0, 0, 0.55);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
}

.picker {
  width: min(420px, calc(100vw - 32px));
  max-height: min(620px, calc(100vh - 64px));
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-xl);
  background: color-mix(in srgb, var(--surface-2) 92%, transparent);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--elev-3);
  color: var(--text-primary);
  overflow: hidden;
}

.picker-head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-3);
}

.picker-song {
  min-width: 0;
}

.picker-kicker {
  margin: 0;
  text-transform: uppercase;
  color: var(--text-tertiary);
}

.picker-song-title {
  margin: 2px 0 0;
  font-family: var(--font-display);
  font-size: var(--font-size-xl);
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picker-song-artist {
  margin: 2px 0 0;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picker-search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0 var(--space-4) var(--space-2);
  padding: 0 var(--space-3);
  height: 38px;
  border-radius: var(--radius-full, 999px);
  background: var(--surface-3);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}

.picker-search:focus-within {
  border-color: var(--accent);
}

.picker-search input {
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font: inherit;
}

.picker-list {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-1) var(--space-2);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.picker-new,
.picker-row,
.picker-new-form {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2);
  border: none;
  border-radius: var(--radius-md);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
}

.picker-new,
.picker-row {
  cursor: pointer;
  transition: background var(--dur-fast) var(--ease-out);
}

.picker-new:hover,
.picker-row:hover {
  background: var(--surface-3);
}

.picker-row:active,
.picker-new:active {
  background: color-mix(in srgb, var(--surface-3) 70%, var(--accent));
}

.row-art {
  width: 40px;
  height: 40px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--surface-3);
}

.row-art-new {
  border: 1px dashed var(--border-strong);
  color: var(--accent);
  background: transparent;
}

.row-art-liked {
  background: color-mix(in srgb, var(--accent) 80%, var(--surface-3));
  color: var(--accent-contrast);
}

.row-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.row-name {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-meta {
  font-size: 0.72rem;
  color: var(--text-tertiary);
}

.row-check {
  flex: none;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  color: transparent;
  transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.picker-row.in .row-check {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast);
  transform: scale(1.05);
}

.picker-new-input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  background: var(--surface-3);
  border: 1px solid var(--accent);
  outline: none;
  color: var(--text-primary);
  font: inherit;
}

.picker-create {
  flex: none;
  height: 34px;
  padding: 0 var(--space-3);
  border: none;
  border-radius: var(--radius-full, 999px);
  background: var(--accent);
  color: var(--accent-contrast);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.picker-create:disabled {
  opacity: 0.4;
  cursor: default;
}

.picker-empty {
  margin: var(--space-4) 0;
  text-align: center;
  color: var(--text-tertiary);
}

.picker-foot {
  display: flex;
  justify-content: flex-end;
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--border-subtle);
}

.picker-done {
  height: 36px;
  padding: 0 var(--space-5);
  border: none;
  border-radius: var(--radius-full, 999px);
  background: var(--text-primary);
  color: var(--surface-0);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out);
}

.picker-done:active {
  transform: scale(0.96);
}
</style>
