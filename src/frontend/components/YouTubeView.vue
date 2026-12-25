<template>
  <div class="youtube-view">
    <BackLink v-if="open || artistId" @click="back">{{ t("youtube.title") }}</BackLink>
    <!-- an artist: photo, name and what to do, together -->
    <header v-if="artistId && artist" class="yt-hero">
      <Cover class="yt-hero-art" :src="artist.cover || ''" :alt="artist.title" :size="180" radius="full" />
      <div class="yt-hero-text">
        <h1 class="yt-hero-name">{{ artist.title }}</h1>
        <div class="yt-hero-actions">
          <BaseButton v-if="topSongs.length" variant="primary" @click="playTop(0)">{{ t("youtube.play") }}</BaseButton>
          <BaseButton v-if="signedIn" :aria-pressed="followed ? 'true' : 'false'" @click="toggleFollowed">
            {{ t(followed ? "youtube.following" : "youtube.follow") }}
          </BaseButton>
        </div>
      </div>
    </header>

    <PageHeader v-else :title="heading">
      <template #actions>
        <template v-if="open">
          <BaseButton v-if="tracks.length" size="sm" variant="primary" @click="play(0)">{{ t("youtube.play") }}</BaseButton>
          <template v-if="ownList">
            <BaseButton size="sm" @click="dialog = 'rename'">{{ t("youtube.rename") }}</BaseButton>
            <BaseButton size="sm" variant="ghost" @click="dialog = 'delete'">{{ t("youtube.deletePlaylist") }}</BaseButton>
          </template>
          <BaseButton v-if="signedIn && open.kind === 'album'" size="sm" @click="toggleSaved">
            {{ t(albumSaved ? "youtube.unsaveAlbum" : "youtube.saveAlbum") }}
          </BaseButton>
        </template>
      </template>
    </PageHeader>

    <!-- one playlist or album -->
    <template v-if="open">
      <p v-if="error" class="yt-note" role="alert">{{ t(`youtube.error.${error}`) }}</p>
      <p v-else-if="loading" class="yt-note" role="status">{{ t("youtube.loading") }}</p>
      <p v-else-if="!tracks.length" class="yt-note">{{ t("youtube.empty") }}</p>
      <YouTubeTrackList v-else :tracks="tracks" :removable="ownList" @play="play" @remove="removeSong" />
    </template>

    <template v-else>
      <template v-if="!artistId">
        <p v-if="!signedIn" class="yt-note">{{ t("youtube.hint") }}</p>
        <p v-if="youtube.error" class="yt-note" role="alert">{{ t(`youtube.error.${errorKey(youtube.error)}`) }}</p>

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
          <!-- beside the playlists, not out in the header -->
          <EntityCard :index="library.length" :title="t('youtube.newPlaylist')" :playable="false" @open="dialog = 'new'">
            <template #art>
              <span class="yt-liked yt-new"><Plus :size="44" aria-hidden="true" /></span>
            </template>
          </EntityCard>
        </Shelf>
      </template>

      <p v-if="exploring" class="yt-note" role="status">{{ t("youtube.loading") }}</p>
      <div v-else-if="exploreError" class="yt-failed" role="alert">
        <span>{{ t(`youtube.error.${exploreError}`) }}</span>
        <BaseButton size="sm" variant="ghost" @click="loadPage">{{ t("apple.retry") }}</BaseButton>
      </div>
      <section v-if="topSongs.length" class="yt-top">
        <h2 class="yt-top-title">{{ topSection.title }}</h2>
        <YouTubeTrackList :tracks="topSongs" @play="playTop" />
      </section>

      <Shelf v-for="section in shelves" :key="section.title" :title="section.title">
        <EntityCard
          v-for="(item, i) in section.items"
          :key="item.video_id || item.id"
          :index="i"
          :title="item.title"
          :subtitle="item.artist ?? item.subtitle"
          :cover="item.cover || ''"
          :round="item.kind === 'artist'"
          :playable="item.kind !== 'artist'"
          :play-label="t('youtube.play')"
          @open="openItem(section, item)"
          @play="item.kind === 'song' ? playSong(section, item) : playAll(item, item.kind)"
        />
      </Shelf>
    </template>

    <PromptDialog
      :open="!!dialog"
      :title="t(dialog === 'delete' ? 'youtube.deletePlaylist' : dialog === 'rename' ? 'youtube.rename' : 'youtube.newPlaylist')"
      :message="dialog === 'delete' ? t('youtube.deleteBody') : ''"
      :label="dialog === 'delete' ? '' : t('nav.dialogNameLabel')"
      :initial="dialog === 'rename' ? open?.title : ''"
      :confirm-label="t(dialog === 'delete' ? 'youtube.delete' : 'youtube.save')"
      :cancel-label="t('youtube.cancel')"
      :danger="dialog === 'delete'"
      @confirm="confirmDialog"
      @cancel="dialog = ''"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import { useI18n } from "vue-i18n"
import { Heart, Plus } from "@lucide/vue"
import PageHeader from "./ui/PageHeader.vue"
import Cover from "./ui/Cover.vue"
import BaseButton from "./ui/BaseButton.vue"
import BackLink from "./ui/BackLink.vue"
import PromptDialog from "./ui/PromptDialog.vue"
import { useYouTubeLibrary } from "../store/youtubeLibrary.js"
import Shelf from "./ui/Shelf.vue"
import EntityCard from "./ui/EntityCard.vue"
import YouTubeTrackList from "./YouTubeTrackList.vue"
import { usePlayerStore } from "../store/player.js"

const { t } = useI18n()
const player = usePlayerStore()
const youtube = useYouTubeLibrary()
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
  if (reply.error === "signed-out") youtube.signedIn = false
}
watch(() => `${route.query.kind}/${route.query.list}`, () => load(open.value), { immediate: true })

const artistId = computed(() => (route.query.artist ? String(route.query.artist) : ""))
const artist = ref(null)
const sections = ref([]) // explore
const exploring = ref(false)
const exploreError = ref("")
let pageSeq = 0

// The shelves below the library: an artist's, or explore's.
async function loadPage() {
  const id = artistId.value
  const mine = ++pageSeq
  artist.value = null
  exploreError.value = ""
  exploring.value = Boolean(id) || !sections.value.length
  if (!exploring.value) return
  const reply = await (id ? window.api.youtube.artist(id) : window.api.youtube.explore()).catch(() => ({ ok: false }))
  if (mine !== pageSeq) return
  exploring.value = false
  if (!reply.ok) exploreError.value = errorKey(reply.error)
  else if (id) artist.value = reply.data
  else sections.value = reply.sections
}
watch(artistId, loadPage, { immediate: true })

// An artist's first shelf of songs is shown as a list.
const topSection = computed(() => artist.value?.sections.find((section) => section.items.every((i) => i.kind === "song")))
const topSongs = computed(() => (artistId.value ? topSection.value?.items ?? [] : []))
const playTop = (index) => queue(topSongs.value, index)

const shelves = computed(() => {
  if (artistId.value) return (artist.value?.sections ?? []).filter((section) => section !== topSection.value)
  const kept = [
    { title: t("youtube.albums"), items: youtube.albums },
    { title: t("youtube.artists"), items: youtube.artists },
  ].filter((shelf) => shelf.items.length)
  return [...kept, ...sections.value]
})
const heading = computed(() => open.value?.title || t("youtube.title"))

const signedIn = computed(() => youtube.signedIn)
const library = computed(() => [{ id: "LM", title: t("youtube.liked") }, ...youtube.playlists])

const ownList = computed(() => signedIn.value && open.value?.kind === "library" && open.value.id !== "LM")
const albumSaved = computed(() => youtube.albums.some((a) => a.id === open.value?.id))
const followed = computed(() => Boolean(artist.value?.subscribed))

async function write(action) {
  try {
    await action()
    return true
  } catch (err) {
    window.api.warn?.(`youtube :: change failed: ${err?.message || err}`)
    window.api.showToast?.(t("youtube.writeFailed"), "error")
    return false
  }
}

const toggleSaved = () => write(() => youtube.setAlbumSaved(open.value.id, !albumSaved.value))
async function toggleFollowed() {
  const page = artist.value
  const next = !followed.value
  if (await write(() => youtube.setFollowed(page.channelId, next))) page.subscribed = next
}

async function removeSong(track) {
  if (await write(() => youtube.removeTrack(open.value.id, track)))
    tracks.value = tracks.value.filter((t) => t.video_id !== track.video_id)
}

const dialog = ref("") // "" | "new" | "rename" | "delete"

async function confirmDialog(name) {
  const what = dialog.value
  const id = open.value?.id
  dialog.value = ""
  if (what === "new") await write(() => youtube.createPlaylist(name))
  else if (what === "rename") {
    if (await write(() => youtube.renamePlaylist(id, name))) router.replace({ query: { ...route.query, title: name } })
  } else if (await write(() => youtube.deletePlaylist(id))) router.replace({ query: {} })
}

// Plain copies: the queue is saved and sent across processes.
const queue = (list, index) => player.playQueue(list.map(({ kind, ...track }) => track), index)
const play = (index) => queue(tracks.value, index)

function playSong(section, item) {
  const songs = section.items.filter((i) => i.kind === "song")
  queue(songs, songs.indexOf(item))
}

function openItem(section, item) {
  if (item.kind === "song") playSong(section, item)
  else if (item.kind === "artist") router.push({ query: { artist: item.id } })
  else show(item, item.kind)
}

async function playAll(item, kind) {
  const reply = await read(item.id, kind)
  if (reply.ok && reply.tracks.length) queue(reply.tracks, 0)
  else show(item, kind) // the list's own page says what went wrong
}

onMounted(() => youtube.load(true))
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

.yt-new {
  border: 1px dashed var(--border-strong);
  background: transparent;
  color: var(--text-secondary);
}

.yt-failed {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  color: var(--text-secondary);
}

.yt-hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-5);
  margin-bottom: var(--space-6);
}

.yt-hero-art {
  flex: none;
}

.yt-hero-text {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
}

.yt-hero-name {
  margin: 0;
  font-size: clamp(2rem, 4vw, 3.5rem);
  line-height: 1.1;
  overflow-wrap: anywhere;
}

.yt-hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.yt-top {
  margin-bottom: var(--space-6);
}

.yt-top-title {
  font-size: var(--font-size-lg);
}
</style>
