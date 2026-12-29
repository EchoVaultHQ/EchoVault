<template>
  <div class="spotify-view">
    <PageHeader :title="open?.name ?? 'Spotify'">
      <template #actions>
        <BaseButton v-if="open" size="sm" variant="ghost" @click="close">{{ t("spotify.back") }}</BaseButton>
        <BaseButton v-else-if="signedIn" size="sm" variant="ghost" @click="signOut">{{ t("spotify.signOut") }}</BaseButton>
      </template>
    </PageHeader>

    <template v-if="!signedIn">
      <p class="note">{{ t("spotify.hint") }}</p>
      <p v-if="busy" class="note" role="status">{{ t("spotify.signingIn") }}</p>
      <BaseButton v-else variant="primary" @click="signIn">{{ t("spotify.signIn") }}</BaseButton>
    </template>

    <form v-else-if="!open" class="bar" role="search" @submit.prevent="search">
      <input v-model="query" type="search" :aria-label="t('spotify.search')" :placeholder="t('spotify.search')" />
      <BaseButton size="sm" @click="openList('liked', t('spotify.liked'))">{{ t("spotify.liked") }}</BaseButton>
    </form>

    <p v-if="error" class="note" role="alert">{{ t(`spotify.${error}`) }}</p>

    <template v-if="signedIn && open">
      <p v-if="busy" class="note" role="status">{{ t("spotify.loading") }}</p>
      <p v-else-if="!error && !tracks.length" class="note">{{ t("spotify.empty") }}</p>
      <ul v-else>
        <li v-for="(track, i) in tracks" :key="`${track.file_path}-${i}`">
          <button type="button" class="row" :aria-current="player.currentTrack?.file_path === track.file_path ? 'true' : undefined" @click="player.playQueue(tracks, i)">
            <Cover :src="track.cover" alt="" :size="44" radius="sm" />
            <span class="meta"><span>{{ track.title }}</span><small>{{ track.artist }}</small></span>
            <small class="album">{{ track.album }}</small>
            <small>{{ formatTime(track.duration) }}</small>
          </button>
        </li>
      </ul>
    </template>

    <template v-else-if="signedIn && playlists.length">
      <h2>{{ t("spotify.playlists") }}</h2>
      <ul>
        <li v-for="list in playlists" :key="list.uri">
          <button type="button" class="row" @click="openList('playlist', list.name, list.uri)">{{ list.name }}</button>
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup>
import { onMounted, ref, shallowRef } from "vue"
import { useI18n } from "vue-i18n"
import BaseButton from "./ui/BaseButton.vue"
import Cover from "./ui/Cover.vue"
import PageHeader from "./ui/PageHeader.vue"
import { usePlayerStore } from "../store/player.js"
import { formatTime } from "../utils/playerUtils.js"

const { t } = useI18n()
const player = usePlayerStore()
const signedIn = ref(false)
const busy = ref(false)
const error = ref("")
const query = ref("")
const open = ref(null) // the list on screen: { name }
const tracks = shallowRef([])
const playlists = shallowRef([])
let request = 0 // a slow answer must not replace a newer one

async function call(cmd, arg) {
  const reply = await window.api.spotify.call(cmd, arg)
  if (reply.ok) return reply.data
  if (reply.error === "signed-out") signedIn.value = false
  error.value = reply.error === "premium" ? "premium" : "failed"
  return null
}

async function loadPlaylists() {
  playlists.value = (await call("playlists")) ?? []
}

async function signIn() {
  busy.value = true
  error.value = ""
  await call("signIn") // answers with no data
  signedIn.value = !error.value
  busy.value = false
  if (signedIn.value) await loadPlaylists()
}

async function signOut() {
  await window.api.spotify.signOut()
  signedIn.value = false
  playlists.value = []
  error.value = ""
}

async function openList(cmd, name, arg) {
  const mine = ++request
  open.value = { name }
  tracks.value = []
  error.value = ""
  busy.value = true
  const found = await call(cmd, arg)
  if (mine !== request) return
  busy.value = false
  tracks.value = (found ?? []).map((song) => ({
    ...song,
    cover: song.cover || "",
    file_path: `spotify://${song.uri}`,
    source: "spotify",
  }))
}

const search = () => query.value.trim() && openList("search", t("spotify.results"), query.value)

function close() {
  request++
  open.value = null
  busy.value = false
  error.value = ""
}

onMounted(async () => {
  signedIn.value = Boolean((await call("status"))?.signedIn)
  if (signedIn.value) await loadPlaylists()
})
</script>

<style scoped>
.note {
  color: var(--text-secondary);
  margin-bottom: var(--space-3);
}

.bar {
  display: flex;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.bar input {
  flex: 1;
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-lg);
  border: 0;
  background: var(--surface-2);
  color: var(--text-primary);
}

ul {
  list-style: none;
  padding: 0;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.row:hover {
  background: var(--surface-2);
}

.row[aria-current="true"] {
  color: var(--accent);
}

.meta {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.album {
  flex: 1;
}

small {
  color: var(--text-secondary);
}
</style>
