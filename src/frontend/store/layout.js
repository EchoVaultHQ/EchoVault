import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { usePlayerStore } from "./player.js"

// Single source of truth for which right-hand panel is open and whether the
// library flyout (opened from the sidebar rail) is showing. Lyrics visibility stays on player.showLyricsPanel (the
// PlayerBar button and its tests drive it directly); this store bridges it.
export const useLayoutStore = defineStore("layout", () => {
  const player = usePlayerStore()

  const base = ref(null) // "now" | "queue" | null
  const libraryOpen = ref(false)

  const panel = computed(() => (player.showLyricsPanel ? "lyrics" : base.value))

  function setPanel(name) {
    if (name === "lyrics") {
      base.value = null
      player.showLyricsPanel = true
    } else {
      base.value = name ?? null
      player.showLyricsPanel = false
    }
  }

  function togglePanel(name) {
    if (panel.value === name) setPanel(null)
    else setPanel(name)
  }

  function closePanel() {
    setPanel(null)
  }

  function toggleLibrary() {
    libraryOpen.value = !libraryOpen.value
  }

  function closeLibrary() {
    libraryOpen.value = false
  }

  return { panel, libraryOpen, setPanel, togglePanel, closePanel, toggleLibrary, closeLibrary }
})
