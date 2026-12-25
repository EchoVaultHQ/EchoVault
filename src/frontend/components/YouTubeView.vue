<template>
  <div class="youtube-view">
    <BackLink v-if="open" @click="back">{{ t("youtube.title") }}</BackLink>
    <PageHeader :title="open ? open.title : t('youtube.title')">
      <template #actions>
        <BaseButton v-if="open && tracks.length" size="sm" variant="primary" @click="play(0)">{{ t("youtube.play") }}</BaseButton>
        <template v-if="!open">
          <BaseButton v-if="signedIn" size="sm" @click="signOut">{{ t("youtube.signOut") }}</BaseButton>
          <BaseButton v-else size="sm" :loading="signingIn" @click="signIn">{{ t("youtube.signIn") }}</BaseButton>
        </template>
      </template>
    </PageHeader>

    <p v-if="signInError" class="yt-note" role="alert">{{ t(`youtube.signInError.${signInError}`) }}</p>
    <p v-if="signingIn" class="yt-note" role="status">{{ t("youtube.signingIn") }}</p>

    <!-- one playlist or album -->
    <template v-if="open">
      <p v-if="error" class="yt-note" role="alert">{{ t(`youtube.error.${error}`) }}</p>
      <p v-else-if="loading" class="yt-note" role="status">{{ t("youtube.loading") }}</p>
      <p v-else-if="!tracks.length" class="yt-note">{{ t("youtube.empty") }}</p>
      <YouTubeTrackList v-else :tracks="tracks" @play="play" />
    </template>

    <template v-else>
      <p v-if="!signedIn" class="yt-note">{{ t("youtube.hint") }}</p>
      <p v-if="libraryError" class="yt-note" role="alert">{{ t(`youtube.error.${libraryError}`) }}</p>

      <Shelf v-if="signedIn" :title="t('youtube.library')">
        <EntityCard
          v-for="(list, i) in library"
          :key="list.id"
          :index="i"
          :title="list.title"
          :subtitle="list.subtitle"
          :cover="list.cover || ''"
          :play-label="t('youtube.play')"
          @open="show(list, 'library')"
          @play="playAll(list, 'library')"
        >
          <template v-if="list.id === 'LM'" #art>
            <span class="yt-liked"><Heart :size="44" fill="currentColor" aria-hidden="true" /></span>
          </template>
        </EntityCard>
      </Shelf>

      <p v-if="exploring" class="yt-note" role="status">{{ t("youtube.loading") }}</p>
      <div v-else-if="exploreError" class="yt-failed" role="alert">
        <span>{{ t(`youtube.error.${exploreError}`) }}</span>
        <BaseButton size="sm" variant="ghost" @click="loadExplore">{{ t("apple.retry") }}</BaseButton>
      </div>
      <Shelf v-for="section in sections" :key="section.title" :title="section.title">
        <EntityCard
          v-for="(item, i) in section.items"
          :key="item.video_id || item.id"
          :index="i"
          :title="item.title"
          :subtitle="item.artist ?? item.subtitle"
          :cover="item.cover || ''"
          :play-label="t('youtube.play')"
          @open="item.kind === 'song' ? playSong(section, item) : show(item, item.kind)"
          @play="item.kind === 'song' ? playSong(section, item) : playAll(item, item.kind)"
        />
      </Shelf>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { Heart } from "@lucide/vue"
import PageHeader from "./ui/PageHeader.vue"
import BaseButton from "./ui/BaseButton.vue"
import BackLink from "./ui/BackLink.vue"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"
import YouTubeTrackList from "./YouTubeTrackList.vue"
import { usePlayerStore } from "../store/player.js"

const { t } = useI18n()
const player = usePlayerStore()
const route = useRoute()
const router = useRouter()

const errorKey = (code) => (["unreachable", "signed-out"].includes(code) ? code : "failed")

// The playlist or album on screen lives in the address, so Back works.
const open = computed(() =>
  route.query.list ? { id: String(route.query.list), kind: String(route.query.kind), title: String(route.query.title || "") } : null
)
const show = (item, kind) => router.push({ query: { list: item.id, kind, title: item.title } })
const back = () => router.push({ query: {} })

const tracks = ref([])
const loading = ref(false)
const error = ref("")
let latest = 0 // only the newest request may write

// The listener's own lists need their account; explore's are public.
const read = (id, kind) =>
  (kind === "library" ? window.api.youtube.playlist(id) : window.api.youtube.collection(id, kind)).catch(() => ({ ok: false }))

async function load(list) {
  const mine = ++latest
  tracks.value = []
  error.value = ""
  loading.value = Boolean(list)
  if (!list) return
  const reply = await read(list.id, list.kind)
  if (mine !== latest) return
  loading.value = false
  tracks.value = reply.ok ? reply.tracks : []
  error.value = reply.ok ? "" : errorKey(reply.error)
  if (reply.error === "signed-out") signedIn.value = false
}
watch(() => `${route.query.kind}/${route.query.list}`, () => load(open.value), { immediate: true })

const sections = ref([])
const exploring = ref(false)
const exploreError = ref("")

async function loadExplore() {
  exploring.value = true
  exploreError.value = ""
  const reply = await window.api.youtube.explore().catch(() => ({ ok: false }))
  exploring.value = false
  if (reply.ok) sections.value = reply.sections
  else exploreError.value = errorKey(reply.error)
}

const signedIn = ref(false)
const signingIn = ref(false)
const signInError = ref("") // "" | "failed" | "no-browser"
const playlists = ref([])
const libraryError = ref("")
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
}

// Plain copies: the queue is saved and sent across processes.
const queue = (list, index) => player.playQueue(list.map(({ kind, ...track }) => track), index)
const play = (index) => queue(tracks.value, index)

function playSong(section, item) {
  const songs = section.items.filter((i) => i.kind === "song")
  queue(songs, songs.indexOf(item))
}

async function playAll(item, kind) {
  const reply = await read(item.id, kind)
  if (reply.ok && reply.tracks.length) queue(reply.tracks, 0)
  else show(item, kind) // the list's own page says what went wrong
}

onMounted(async () => {
  loadExplore()
  signedIn.value = Boolean((await window.api.youtube.status().catch(() => null))?.signedIn)
  if (signedIn.value) await loadPlaylists()
})
</script>

<style scoped>
.youtube-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.yt-library [aria-pressed="true"] {
  color: var(--accent);
}

.yt-note {
  color: var(--text-secondary);
}

.yt-liked {
  display: grid;
  place-items: center;
  aspect-ratio: 1;
  width: 100%;
  border-radius: var(--radius-md);
  background: var(--surface-3);
  color: var(--accent);
}

.yt-failed {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  color: var(--text-secondary);
}
</style>
