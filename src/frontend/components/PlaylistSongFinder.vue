<template>
  <section class="finder">
    <header class="finder-head">
      <h2 class="finder-title-h t-display">{{ t("playlistPicker.findSongs") }}</h2>
      <label class="finder-search">
        <Search :size="16" aria-hidden="true" />
        <input
          v-model="query"
          type="text"
          :placeholder="t('playlistPicker.searchLibrary')"
          autocomplete="off"
        />
      </label>
    </header>

    <ul class="finder-list">
      <li
        v-for="track in results"
        :key="track.id"
        class="finder-row"
        :class="{ in: members.has(track.id) }"
      >
        <Cover class="finder-art" :src="coverOf(track)" :alt="track.title" :size="40" :thumb-width="96" />
        <div class="finder-text">
          <span class="finder-title">{{ track.title }}</span>
          <span class="finder-sub">{{ track.artist }}<template v-if="track.album"> · {{ track.album }}</template></span>
        </div>
        <button
          class="finder-add"
          :disabled="members.has(track.id)"
          :aria-label="members.has(track.id) ? t('playlistPicker.inPlaylist') : t('playlistPicker.addSongs')"
          @click="add(track)"
        >
          <Check v-if="members.has(track.id)" :size="16" />
          <Plus v-else :size="16" />
        </button>
      </li>
    </ul>

    <p v-if="!results.length" class="finder-empty">{{ t("playlistPicker.noSongsMatch") }}</p>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from "vue"
import { useI18n } from "vue-i18n"
import { Search, Plus, Check } from "@lucide/vue"
import Cover from "./ui/Cover.vue"
import { usePlaylistsStore } from "../store/playlists.js"

const props = defineProps({
  playlistId: { type: [Number, String], required: true },
  memberIds: { type: Array, default: () => [] },
})

const { t } = useI18n()
const playlistsStore = usePlaylistsStore()
const library = ref([])
const query = ref("")
// Songs added from this panel show as added immediately, before the parent
// refetches the playlist and updates memberIds.
const justAdded = ref(new Set())

const SUGGESTIONS = 12
const MAX_RESULTS = 50

const members = computed(() => new Set([...props.memberIds, ...justAdded.value]))

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return library.value.filter((tr) => !members.value.has(tr.id)).slice(0, SUGGESTIONS)
  return library.value
    .filter((tr) =>
      [tr.title, tr.artist, tr.album].some((f) => (f || "").toLowerCase().includes(q))
    )
    .slice(0, MAX_RESULTS)
})

function coverOf(track) {
  const c = track.cover
  if (!c) return ""
  return c.startsWith("/") ? `echovault://${c}` : `echovault:///${c}`
}

async function add(track) {
  if (members.value.has(track.id)) return
  justAdded.value = new Set([...justAdded.value, track.id])
  await playlistsStore.addTrack(props.playlistId, track)
  window.api.showToast?.(t("playlistPicker.added", { name: track.title }), "success")
}

onMounted(async () => {
  library.value = (await window.api.getTracks()) || []
})
</script>

<style scoped>
.finder {
  margin-top: var(--space-6);
  padding: var(--space-5);
  border-radius: var(--radius-xl);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
}

.finder-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.finder-title-h {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 1.6rem;
}

.finder-search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: min(320px, 100%);
  height: 38px;
  padding: 0 var(--space-3);
  border-radius: 999px;
  background: var(--surface-3);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}

.finder-search:focus-within {
  border-color: var(--accent);
}

.finder-search input {
  flex: 1;
  min-width: 0;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font: inherit;
}

.finder-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.finder-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2);
  border-radius: var(--radius-md);
  transition: background var(--dur-fast) var(--ease-out);
}

.finder-row:hover {
  background: var(--surface-3);
}

.finder-art {
  width: 40px;
  height: 40px;
  flex: none;
  border-radius: var(--radius-sm);
  overflow: hidden;
}

.finder-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.finder-title {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.finder-sub {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.finder-add {
  flex: none;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  background: none;
  color: var(--text-primary);
  cursor: pointer;
  transition: transform var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.finder-add:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
  transform: scale(1.08);
}

.finder-row.in .finder-add {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast, #fff);
  cursor: default;
}

.finder-empty {
  margin: var(--space-4) 0 0;
  text-align: center;
  color: var(--text-tertiary);
}
</style>
