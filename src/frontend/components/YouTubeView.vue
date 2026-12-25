<template>
  <div class="youtube-view">
    <PageHeader :title="t('youtube.title')">
      <template #actions>
        <BaseButton v-if="signedIn" size="sm" @click="signOut">{{ t("youtube.signOut") }}</BaseButton>
        <BaseButton v-else size="sm" :loading="signingIn" @click="signIn">{{ t("youtube.signIn") }}</BaseButton>
      </template>
    </PageHeader>

    <p v-if="signInError" class="yt-note" role="alert">{{ t(`youtube.signInError.${signInError}`) }}</p>
    <p v-if="signingIn" class="yt-note" role="status">{{ t("youtube.signingIn") }}</p>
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

    <p class="yt-note">{{ t(signedIn ? "youtube.signedInHint" : "youtube.hint") }}</p>

    <p v-if="error" class="yt-note" role="alert">{{ t(`youtube.error.${error}`) }}</p>
    <p v-else-if="loading" class="yt-note" role="status">{{ t("youtube.loading") }}</p>
    <p v-else-if="open && !tracks.length" class="yt-note">{{ t("youtube.empty") }}</p>

    <YouTubeTrackList v-if="tracks.length && !error" :tracks="tracks" @play="play" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import YouTubeTrackList from "./YouTubeTrackList.vue"
import { usePlayerStore } from "../store/player.js"

const { t } = useI18n()
const player = usePlayerStore()

const tracks = ref([])
const loading = ref(false)
const error = ref("")
let latest = 0 // only the newest request may write

const errorKey = (code) => (["unreachable", "signed-out"].includes(code) ? code : "failed")

async function load(request) {
  const mine = ++latest
  loading.value = true
  error.value = ""
  const reply = await request().catch(() => ({ ok: false }))
  if (mine !== latest) return
  loading.value = false
  tracks.value = reply.ok ? reply.tracks : []
  error.value = reply.ok ? "" : errorKey(reply.error)
  if (reply.error === "signed-out") signedIn.value = false
}

function clear() {
  latest++
  tracks.value = []
  loading.value = false
  error.value = ""
}

const signedIn = ref(false)
const signingIn = ref(false)
const signInError = ref("") // "" | "failed" | "no-browser"
const playlists = ref([])
const libraryError = ref("")
const open = ref(null) // the playlist on screen
const library = computed(() => [{ id: "LM", title: t("youtube.liked") }, ...playlists.value])

async function loadPlaylists() {
  const reply = await window.api.youtube.playlists().catch(() => ({ ok: false }))
  libraryError.value = reply.ok ? "" : errorKey(reply.error)
  if (reply.ok) playlists.value = reply.playlists
  if (reply.error === "signed-out") signedIn.value = false
}

async function signIn() {
  signingIn.value = true
  signInError.value = ""
  libraryError.value = ""
  const reply = await window.api.youtube.signIn().catch(() => ({ ok: false }))
  signingIn.value = false
  signedIn.value = reply.ok
  signInError.value = reply.ok ? "" : reply.error === "no-browser" ? "no-browser" : "failed"
  if (reply.ok) await loadPlaylists()
}

async function signOut() {
  await window.api.youtube.signOut()
  signedIn.value = false
  playlists.value = []
  libraryError.value = ""
  open.value = null
  clear()
}

function openPlaylist(id) {
  open.value = id
  tracks.value = []
  load(() => window.api.youtube.playlist(id))
}

onMounted(async () => {
  signedIn.value = Boolean((await window.api.youtube.status().catch(() => null))?.signedIn)
  if (signedIn.value) await loadPlaylists()
})

// Plain copies: the queue is saved and sent across processes.
const play = (index) => player.playQueue(tracks.value.map((track) => ({ ...track })), index)
</script>

<style scoped>
.youtube-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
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
</style>
