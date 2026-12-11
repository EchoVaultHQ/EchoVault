import { defineStore } from "pinia"
import { computed, ref } from "vue"
import { usePlayerStore } from "./player.js"

// Single source of truth for which right-hand panel is open and whether the
// sidebar is expanded. Lyrics visibility stays on player.showLyricsPanel (the
// PlayerBar button and its tests drive it directly); this store bridges it.
export const useLayoutStore = defineStore("layout", () => {
  const player = usePlayerStore()

  const base = ref(null) // "now" | "queue" | null
  const sidebarExpanded = ref(localStorage.getItem("sidebarExpanded") !== "0")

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

  function toggleSidebar() {
    sidebarExpanded.value = !sidebarExpanded.value
    localStorage.setItem("sidebarExpanded", sidebarExpanded.value ? "1" : "0")
  }

  return { panel, sidebarExpanded, setPanel, togglePanel, closePanel, toggleSidebar }
})
