<template>
  <section class="finder">
    <header class="finder-head">
      <h2 class="finder-title-h t-display">{{ t("playlistPicker.findSongs") }}</h2>
      <label class="finder-search">
        <Search :size="16" aria-hidden="true" />
        <input
          ref="searchEl"
          v-model="query"
          type="text"
          :placeholder="t('playlistPicker.searchLibrary')"
          :aria-label="t('playlistPicker.searchLibrary')"
          autocomplete="off"
          @keydown.esc="closable && emit('close')"
        />
      </label>
      <button v-if="closable" type="button" class="finder-close" :aria-label="t('common.close')" @click="emit('close')">
        <X :size="16" aria-hidden="true" />
      </button>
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
        <FormatBadge class="finder-format" :track="track" codec quiet />
        <button
          class="finder-add"
          :disabled="members.has(track.id)"
          :aria-label="members.has(track.id) ? t('playlistPicker.inPlaylist') : t('playlistPicker.addNamed', { name: track.title })"
          @click="add(track)"
        >
          <Check v-if="members.has(track.id)" :size="16" />
          <Plus v-else :size="16" />
        </button>
      </li>
    </ul>

    <p v-if="capped" class="finder-hint">{{ t("playlistPicker.capped", { count: MAX_RESULTS }) }}</p>
    <p v-if="!results.length" class="finder-empty">{{ t("playlistPicker.noSongsMatch") }}</p>
  </section>
</template>

<script setup>
import { ref, computed, onMounted, watch, nextTick } from "vue"
import { useI18n } from "vue-i18n"
import { Search, Plus, Check, X } from "@lucide/vue"
import Cover from "./ui/Cover.vue"
import FormatBadge from "./ui/FormatBadge.vue"
import { usePlaylistsStore, isNotOnServer } from "../store/playlists.js"

const props = defineProps({
  playlistId: { type: [Number, String], required: true },
  memberIds: { type: Array, default: () => [] },
  // shows a Close button and lets Esc dismiss the panel (not for an empty playlist, where it is the main content)
  closable: { type: Boolean, default: false },
})
const emit = defineEmits(["close"])
const searchEl = ref(null)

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

// the parent refetches after an add or remove and becomes the source of truth
watch(
  () => props.memberIds,
  (ids) => {
    const live = new Set(ids)
    justAdded.value = new Set([...justAdded.value].filter((id) => !live.has(id)))
  },
)

// lowercased once per library load, not on every keystroke
const haystacks = computed(() => library.value.map((tr) => ({ tr, text: [tr.title, tr.artist, tr.album].join("\u0001").toLowerCase() })))

const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return null
  return haystacks.value.filter((h) => h.text.includes(q)).map((h) => h.tr)
})

const results = computed(() => {
  if (!matches.value) {
    // most recently added first: that is what people usually want to put in a playlist
    return [...library.value].filter((tr) => !members.value.has(tr.id)).sort((a, b) => b.id - a.id).slice(0, SUGGESTIONS)
  }
  return matches.value.slice(0, MAX_RESULTS)
})
const capped = computed(() => !!matches.value && matches.value.length > MAX_RESULTS)

function coverOf(track) {
  const c = track.cover
  if (!c) return ""
  return c.startsWith("/") ? `echovault://${c}` : `echovault:///${c}`
}

async function add(track) {
  if (members.value.has(track.id)) return
  justAdded.value = new Set([...justAdded.value, track.id])
  try {
    await playlistsStore.addTrack(props.playlistId, track)
    window.api.showToast?.(t("playlistPicker.added", { name: track.title }), "success")
  } catch (err) {
    // roll back the optimistic state so the row can be tried again
    justAdded.value = new Set([...justAdded.value].filter((id) => id !== track.id))
    window.api.error?.(`PlaylistSongFinder :: add failed: ${err?.message ?? err}`)
    window.api.showToast?.(t(isNotOnServer(err) ? "playlistPicker.notOnServer" : "nav.playlistFailed"), "error")
  }
}

function focusSearch() {
  nextTick(() => {
    searchEl.value?.focus()
    searchEl.value?.scrollIntoView?.({ block: "center", behavior: "smooth" })
  })
}
defineExpose({ focusSearch })

onMounted(async () => {
  try {
    library.value = (await window.api.getTracks()) || []
  } catch (err) {
    window.api.error?.(`PlaylistSongFinder :: load library failed: ${err?.message ?? err}`)
  }
  if (props.closable) focusSearch()
})
</script>

<style scoped>
.finder {
  margin-bottom: var(--space-5);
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
  font-size: var(--font-size-2xl);
}

.finder-search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: min(320px, 100%);
  height: var(--control-md);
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
  color: var(--accent-contrast);
  cursor: default;
}

.finder-add:focus-visible,
.finder-close:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.finder-close {
  display: grid;
  place-items: center;
  width: var(--control-md);
  height: var(--control-md);
  border: none;
  border-radius: var(--radius-full);
  background: none;
  color: var(--text-secondary);
  cursor: pointer;
}

.finder-close:hover {
  background: var(--surface-3);
  color: var(--text-primary);
}

.finder-format {
  flex: none;
}

.finder-hint {
  margin: var(--space-3) 0 0;
  font-family: var(--font-mono);
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.finder-empty {
  margin: var(--space-4) 0 0;
  text-align: center;
  color: var(--text-tertiary);
}
</style>
