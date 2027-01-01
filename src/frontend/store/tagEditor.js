import { defineStore } from "pinia"
import { ref, computed } from "vue"
import { canEditTags } from "../../shared/tagEditing.js"
import { usePlayerStore } from "./player.js"
import { usePlaylistsStore } from "./playlists.js"

const COPIED = ["title", "artist", "artist_id", "album", "album_artist", "genre", "year", "track_no", "disc_no"]

// Drives the single app-wide "Edit info" dialog (TagEditor.vue).
export const useTagEditorStore = defineStore("tagEditor", () => {
  const tracks = ref([])
  const saving = ref(false)
  const isOpen = computed(() => tracks.value.length > 0)

  function show(t) {
    const list = (Array.isArray(t) ? t : [t]).filter(canEditTags)
    if (list.length) tracks.value = list
  }

  function close() {
    if (!saving.value) tracks.value = []
  }

  // Updates the songs on screen in place, and the copies the player holds.
  function patch(rows) {
    const player = usePlayerStore()
    const byId = new Map(rows.map((row) => [row.id, row]))
    for (const song of [...tracks.value, player.currentTrack, ...player.queue]) {
      const row = byId.get(song?.id)
      if (row) for (const key of COPIED) song[key] = row[key]
    }
  }

  /** Resolves with { updated, failed }; the dialog closes when nothing failed. */
  async function save(changes) {
    saving.value = true
    try {
      const result = await window.api.editTags(tracks.value.map((x) => x.id), changes)
      patch(result.updated)
      // a smart playlist may now pick different songs
      if (result.updated.length) await usePlaylistsStore().refresh()
      if (!result.failed.length) tracks.value = []
      return result
    } finally {
      saving.value = false
    }
  }

  return { tracks, saving, isOpen, show, close, save }
})
