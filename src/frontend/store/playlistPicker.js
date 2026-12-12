import { defineStore } from "pinia"
import { ref, computed } from "vue"

// Drives the single app-wide "Add to playlist" dialog (PlaylistPicker.vue).
export const usePlaylistPickerStore = defineStore("playlistPicker", () => {
  const track = ref(null)
  const isOpen = computed(() => track.value !== null)

  function show(t) {
    if (t) track.value = t
  }

  function close() {
    track.value = null
  }

  return { track, isOpen, show, close }
})
