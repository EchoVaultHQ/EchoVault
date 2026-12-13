import { defineStore } from "pinia"
import { ref, computed } from "vue"

// Drives the single app-wide "Add to playlist" dialog (PlaylistPicker.vue).
// show() takes one track or an array of tracks (bulk add from a selection).
export const usePlaylistPickerStore = defineStore("playlistPicker", () => {
  const tracks = ref([])
  const track = computed(() => tracks.value[0] ?? null) // first track: the one single-song UI describes
  const count = computed(() => tracks.value.length)
  const isOpen = computed(() => tracks.value.length > 0)

  function show(t) {
    const list = (Array.isArray(t) ? t : [t]).filter(Boolean)
    if (list.length) tracks.value = list
  }

  function close() {
    tracks.value = []
  }

  return { tracks, track, count, isOpen, show, close }
})
