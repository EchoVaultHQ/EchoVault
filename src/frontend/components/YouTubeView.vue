<template>
  <div class="youtube-view">
    <PageHeader :title="t('youtube.title')">
      <template #actions>
        <BaseButton v-if="signedIn" size="sm" @click="signOut">{{ t("youtube.signOut") }}</BaseButton>
        <BaseButton v-else size="sm" :loading="signingIn" @click="signIn">{{ t("youtube.signIn") }}</BaseButton>
      </template>
    </PageHeader>

    <p v-if="signInFailed" class="yt-note" role="alert">{{ t("youtube.signInFailed") }}</p>
    <p v-if="libraryError" class="yt-note" role="alert">{{ t(`youtube.error.${libraryError}`) }}</p>

    <div v-if="signedIn" class="yt-library">
      <BaseButton
        v-for="list in library"
        :key="list.id"
        size="sm"
        :aria-pressed="open === list.id ? 'true' : 'false'"
        @click="openPlaylist(list.id)"
      >
        {{ list.title }}
      </BaseButton>
    </div>

    <input
      v-model="query"
      type="search"
      class="yt-search"
      :placeholder="t('youtube.search')"
      :aria-label="t('youtube.search')"
    />

    <p v-if="error" class="yt-note" role="alert">{{ t(`youtube.error.${error}`) }}</p>
    <p v-else-if="loading" class="yt-note" role="status">{{ t("youtube.searching") }}</p>
    <p v-else-if="searched && !tracks.length" class="yt-note">{{ t("youtube.empty") }}</p>
    <p v-else-if="!searched" class="yt-note">{{ t("youtube.hint") }}</p>

    <ul v-if="tracks.length && !error" class="yt-list">
      <li v-for="(track, i) in tracks" :key="`${track.video_id}-${i}`">
        <button
          type="button"
          class="yt-row"
          :class="{ playing: player.currentTrack?.file_path === track.file_path }"
          :aria-current="player.currentTrack?.file_path === track.file_path ? 'true' : undefined"
          @click="play(i)"
        >
          <Cover :src="track.cover || ''" alt="" :size="44" radius="sm" />
          <span class="yt-meta">
            <span class="yt-title">{{ track.title }}</span>
            <span class="yt-artist">{{ track.artist }}</span>
          </span>
          <span class="yt-album">{{ track.album }}</span>
          <span class="yt-time">{{ track.duration ? formatTime(track.duration) : "" }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import Cover from "./ui/Cover.vue"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"

const { t } = useI18n()
const player = usePlayerStore()

const query = ref("")
const tracks = ref([])
const loading = ref(false)
const searched = ref(false)
const error = ref("")
let timer = null
let latest = 0 // only the newest request may write

const errorKey = (code) => (["unreachable", "signed-out"].includes(code) ? code : "failed")

async function load(request) {
  const mine = ++latest
  loading.value = true
  error.value = ""
  const reply = await request().catch(() => ({ ok: false }))
  if (mine !== latest) return
  loading.value = false
  searched.value = true
  tracks.value = reply.ok ? reply.tracks : []
  error.value = reply.ok ? "" : errorKey(reply.error)
  if (reply.error === "signed-out") signedIn.value = false
}

function clear() {
  latest++
  tracks.value = []
  loading.value = searched.value = false
  error.value = ""
}

const signedIn = ref(false)
const signingIn = ref(false)
const signInFailed = ref(false)
const playlists = ref([])
const libraryError = ref("")
const open = ref(null) // the playlist on screen, instead of a search
const library = computed(() => [{ id: "LM", title: t("youtube.liked") }, ...playlists.value])

async function loadPlaylists() {
  const reply = await window.api.youtube.playlists().catch(() => ({ ok: false }))
  libraryError.value = reply.ok ? "" : errorKey(reply.error)
  if (reply.ok) playlists.value = reply.playlists
  if (reply.error === "signed-out") signedIn.value = false
}

async function signIn() {
  signingIn.value = true
  signInFailed.value = false
  libraryError.value = ""
  const reply = await window.api.youtube.signIn().catch(() => ({ ok: false }))
  signingIn.value = false
  signedIn.value = reply.ok
  signInFailed.value = !reply.ok
  if (reply.ok) await loadPlaylists()
}

async function signOut() {
  await window.api.youtube.signOut()
  signedIn.value = false
  playlists.value = []
  libraryError.value = ""
  open.value = null
  query.value = ""
  clear()
}

function openPlaylist(id) {
  clearTimeout(timer)
  open.value = id
  query.value = ""
  load(() => window.api.youtube.playlist(id))
}

onMounted(async () => {
  signedIn.value = Boolean((await window.api.youtube.status().catch(() => null))?.signedIn)
  if (signedIn.value) await loadPlaylists()
})

watch(query, (value) => {
  const text = value.trim()
  // Emptying the box to show a playlist must not clear the playlist.
  if (!text && open.value) return
  clearTimeout(timer)
  if (!text) return clear()
  open.value = null
  timer = setTimeout(() => load(() => window.api.youtube.search(text)), 300)
})
onBeforeUnmount(() => clearTimeout(timer))

// Plain copies: the queue is saved and sent across processes.
const play = (index) => player.playQueue(tracks.value.map((track) => ({ ...track })), index)
</script>

<style scoped>
.youtube-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.yt-search {
  max-width: 420px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid color-mix(in srgb, var(--text-tertiary) 40%, transparent);
  border-radius: var(--radius-md);
  background: var(--surface-1);
  color: var(--text-primary);
  font: inherit;
}

.yt-library {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.yt-library [aria-pressed="true"] {
  color: var(--accent);
}

.yt-note {
  color: var(--text-secondary);
}

.yt-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.yt-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 2fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  color: var(--text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.yt-row:hover {
  background: color-mix(in srgb, var(--text-primary) 8%, transparent);
}

.yt-row.playing .yt-title {
  color: var(--accent);
}

.yt-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.yt-title,
.yt-artist,
.yt-album {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.yt-artist,
.yt-album,
.yt-time {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}
</style>
