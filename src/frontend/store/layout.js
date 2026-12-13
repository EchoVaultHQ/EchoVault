import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { usePlayerStore } from "./player.js"

// Single source of truth for which right-hand panel is open. Lyrics visibility stays on
// player.showLyricsPanel (the PlayerBar button and its tests drive it directly); this store bridges it.
export const useLayoutStore = defineStore("layout", () => {
  const player = usePlayerStore()

  const base = ref(null) // "now" | "queue" | null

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

  return { panel, setPanel, togglePanel, closePanel }
})
