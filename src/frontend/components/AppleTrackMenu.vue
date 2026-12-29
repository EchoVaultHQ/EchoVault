<template>
  <Teleport to="body">
    <div
      ref="menuEl"
      class="apple-menu"
      role="menu"
      :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
      @click.stop
      @contextmenu.prevent
      @keydown="onKeydown"
    >
      <template v-if="view === 'main'">
        <button
          v-for="item in items"
          :key="item.key"
          type="button"
          role="menuitem"
          class="item"
          :class="{ divider: item.divider }"
          @click="item.run"
        >
          <component :is="item.icon" :size="16" v-bind="item.iconProps" aria-hidden="true" />
          <span class="label">{{ item.label }}</span>
          <ChevronRight v-if="item.more" class="chev" :size="14" aria-hidden="true" />
        </button>
      </template>

      <template v-else>
        <button v-if="!playlistsOnly" type="button" role="menuitem" class="item back" @click="view = 'main'; dupOf = null">
          <ArrowLeft :size="16" aria-hidden="true" />
          <span class="label">{{ t("apple.addToPlaylist") }}</span>
        </button>

        <form class="create" @submit.prevent="createPlaylist">
          <Plus :size="16" aria-hidden="true" />
          <input
            ref="nameInput"
            v-model="newName"
            class="create-input"
            type="text"
            maxlength="120"
            :placeholder="t('apple.newPlaylist')"
            :aria-label="t('apple.newPlaylist')"
            :disabled="busy"
          />
        </form>

        <div v-if="dupOf" class="dup" role="alertdialog" :aria-label="t('apple.duplicate.title')">
          <p class="note dup-text">
            {{ t("apple.duplicate.message", { title: song.title, playlist: dupOf.name }) }}
          </p>
          <button type="button" class="item" :disabled="busy" @click="addTo(dupOf, true)">
            <span class="label">{{ t("apple.duplicate.addAnyway") }}</span>
          </button>
          <button type="button" class="item" :disabled="busy" @click="dupOf = null">
            <span class="label">{{ t("common.cancel") }}</span>
          </button>
        </div>

        <div v-else class="list" role="group">
          <p v-if="loadingLists" class="note" role="status">{{ t("apple.loading") }}</p>
          <p v-else-if="listError" class="note" role="alert">{{ t("apple.errors.playlist") }}</p>
          <p v-else-if="!playlists.length" class="note">{{ t("apple.noPlaylists") }}</p>
          <button
            v-for="pl in playlists"
            :key="pl.id"
            type="button"
            role="menuitem"
            class="item"
            :disabled="busy"
            @click="addTo(pl)"
          >
            <Cover :src="pl.cover ? `echovault://${pl.cover}` : ''" alt="" :size="24" radius="sm" :thumb-width="64" />
            <span class="label">{{ pl.name }}</span>
          </button>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue"
import { useI18n } from "vue-i18n"
import {
  ArrowLeft, ChevronRight, Disc3, Heart, Library, Link2, ListEnd, ListMusic, ListStart, Mic2, Plus,
} from "@lucide/vue"
import { useAppleStore } from "../store/apple.js"
import Cover from "./ui/Cover.vue"

const props = defineProps({
  song: { type: Object, required: true },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
  loved: { type: Boolean, default: false },
  // Just the playlist list, opening upwards from (x, y): the player bar's button.
  playlistsOnly: { type: Boolean, default: false },
})
const emit = defineEmits(["close", "queue", "love", "open-card"])

const { t } = useI18n()
const appleStore = useAppleStore()

const menuEl = ref(null)
const nameInput = ref(null)
const view = ref("main")
const playlists = ref([])
const loadingLists = ref(false)
const listError = ref(false)
const busy = ref(false)
const newName = ref("")
const dupOf = ref(null) // playlist the song is already in, awaiting "Add anyway"

// Keep the menu inside the window; clamp again once it has real dimensions.
const pos = ref({ x: props.x, y: props.y })
function clamp() {
  const el = menuEl.value
  if (!el) return
  const w = el.offsetWidth
  const h = el.offsetHeight
  pos.value = {
    x: Math.max(8, Math.min(props.x, window.innerWidth - w - 8)),
    y: Math.max(8, Math.min(props.playlistsOnly ? props.y - h : props.y, window.innerHeight - h - 8)),
  }
}

const catalogId = computed(() => appleStore.catalogIdOf(props.song))
const inLibrary = computed(() => String(props.song.apple_id || "").startsWith("i."))
// Ids the playlist API accepts: the library id when we have it, else the catalog id.
const songId = computed(() => (inLibrary.value ? props.song.apple_id : catalogId.value))

function toast(message, type = "info") {
  document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type } }))
}

const items = computed(() => {
  const list = [
    { key: "next", icon: ListStart, label: t("apple.playNext"), run: () => act("queue", true) },
    { key: "queue", icon: ListEnd, label: t("apple.addToQueue"), run: () => act("queue", false) },
  ]
  if (songId.value) {
    list.push({
      key: "playlist", icon: ListMusic, label: t("apple.addToPlaylist"), more: true, divider: true,
      run: openPlaylists,
    })
  }
  if (catalogId.value && !inLibrary.value) {
    list.push({ key: "library", icon: Library, label: t("apple.addToLibrary"), run: addToLibrary })
  }
  if (catalogId.value) {
    list.push({
      key: "love", icon: Heart, iconProps: { fill: props.loved ? "currentColor" : "none" },
      label: props.loved ? t("apple.removeFavorite") : t("apple.love"), run: () => act("love"),
    })
    list.push(
      { key: "album", icon: Disc3, label: t("apple.goToAlbum"), divider: true, run: () => goTo("album") },
      { key: "artist", icon: Mic2, label: t("apple.goToArtist"), run: () => goTo("artist") },
      { key: "link", icon: Link2, label: t("apple.copyLink"), run: copyLink },
    )
  }
  return list
})

function act(name, arg) {
  emit(name, arg)
  emit("close")
}

async function openPlaylists() {
  view.value = "playlists"
  loadingLists.value = true
  listError.value = false
  await nextTick()
  clamp()
  nameInput.value?.focus()
  try {
    playlists.value = (await window.api.apple.getEditablePlaylists()) || []
  } catch (err) {
    listError.value = true
    window.api?.warn?.(`apple :: playlists load failed: ${err?.message || err}`)
  } finally {
    loadingLists.value = false
    nextTick(clamp)
  }
}

async function addTo(pl, force = false) {
  if (busy.value) return
  busy.value = true
  try {
    if (!force) {
      // Warn before adding a song the playlist already has. A failed lookup
      // must not block the add, so it falls through.
      try {
        const ids = [songId.value, catalogId.value, props.song.apple_id].filter(Boolean)
        const present = await window.api.apple.findInPlaylist(pl.id, [...new Set(ids)])
        if (present?.length) {
          dupOf.value = pl
          busy.value = false
          nextTick(clamp)
          return
        }
      } catch (err) {
        window.api?.warn?.(`apple :: duplicate check failed: ${err?.message || err}`)
      }
    }
    await window.api.apple.addToPlaylist(pl.id, [songId.value])
    toast(t("apple.addedToPlaylist", { title: props.song.title, playlist: pl.name }), "success")
    emit("close")
  } catch (err) {
    window.api?.warn?.(`apple :: add to playlist failed: ${err?.message || err}`)
    toast(t("apple.errors.playlist"), "error")
    busy.value = false
  }
}

async function createPlaylist() {
  const name = newName.value.trim()
  if (!name || busy.value) return
  busy.value = true
  try {
    await window.api.apple.createPlaylist(name, [songId.value])
    toast(t("apple.playlistCreated", { playlist: name }), "success")
    emit("close")
  } catch (err) {
    window.api?.warn?.(`apple :: create playlist failed: ${err?.message || err}`)
    toast(t("apple.errors.playlist"), "error")
    busy.value = false
  }
}

async function addToLibrary() {
  try {
    await window.api.apple.addToLibrary(catalogId.value)
    toast(t("apple.addedToLibrary", { title: props.song.title }), "success")
  } catch (err) {
    window.api?.warn?.(`apple :: add to library failed: ${err?.message || err}`)
    toast(t("apple.errors.library"), "error")
  }
  emit("close")
}

async function goTo(which) {
  try {
    const links = await window.api.apple.getSongLinks(catalogId.value)
    const card = links?.[which]
    if (!card?.id) throw new Error("no link")
    emit("open-card", card)
  } catch (err) {
    window.api?.warn?.(`apple :: go to ${which} failed: ${err?.message || err}`)
    toast(t("apple.errors.open"), "error")
  }
  emit("close")
}

async function copyLink() {
  try {
    await navigator.clipboard.writeText(`https://music.apple.com/song/${catalogId.value}`)
    toast(t("apple.linkCopied"), "success")
  } catch {
    toast(t("apple.errors.copy"), "error")
  }
  emit("close")
}

function onKeydown(e) {
  if (e.key === "Escape") {
    e.stopPropagation()
    if (view.value === "playlists" && !props.playlistsOnly) view.value = "main"
    else emit("close")
    return
  }
  if (e.target?.tagName === "INPUT") return
  const dir = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const nodes = [...menuEl.value.querySelectorAll("[role='menuitem']:not(:disabled)")]
  const i = nodes.indexOf(document.activeElement)
  nodes[(i + dir + nodes.length) % nodes.length]?.focus()
}

function onOutside(e) {
  if (!menuEl.value?.contains(e.target)) emit("close")
}

onMounted(async () => {
  await nextTick()
  clamp()
  menuEl.value?.querySelector("[role='menuitem']")?.focus()
  if (props.playlistsOnly) openPlaylists()
  document.addEventListener("mousedown", onOutside, true)
  document.addEventListener("scroll", onScroll, true)
  window.addEventListener("resize", onClose)
})
const onClose = () => emit("close")
// The playlist list scrolls inside the menu; only outside scrolling dismisses it.
const onScroll = (e) => {
  if (!menuEl.value?.contains(e.target)) emit("close")
}
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onOutside, true)
  document.removeEventListener("scroll", onScroll, true)
  window.removeEventListener("resize", onClose)
})
</script>

<style scoped>
.apple-menu {
  position: fixed;
  z-index: 9999;
  width: 288px;
  max-height: min(420px, calc(100vh - 16px));
  display: flex;
  flex-direction: column;
  padding: 6px;
  border-radius: var(--radius-lg);
  background: var(--surface-glass);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  box-shadow: var(--shadow-float);
  animation: rise-in var(--dur-fast) var(--ease-out);
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
  text-align: left;
  cursor: pointer;
}

.item svg {
  flex: none;
  color: var(--text-secondary);
}

.item:hover:not(:disabled),
.item:focus-visible {
  background: var(--hover-bg);
  outline: none;
}

.item:focus-visible {
  box-shadow: inset 0 0 0 2px var(--focus-ring);
}

.item:disabled {
  opacity: 0.5;
  cursor: default;
}

.item.divider {
  margin-top: 5px;
  position: relative;
}

.item.divider::before {
  content: "";
  position: absolute;
  top: -3px;
  left: 6px;
  right: 6px;
  height: 1px;
  background: var(--border-subtle);
}

.label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chev {
  margin-left: auto;
}

.back {
  font-weight: 600;
}

.create {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 2px 0 4px;
  padding: 0 10px;
  height: 38px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  color: var(--text-secondary);
}

.create:focus-within {
  border-color: var(--accent);
}

.create-input {
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-sm);
}

.list {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  min-height: 0;
}

.dup-text {
  color: var(--text-primary);
}

.note {
  margin: 0;
  padding: 10px;
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
}
</style>
