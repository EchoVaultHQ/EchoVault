import { defineStore } from "pinia"
import { ref } from "vue"

export const accentColors = [
  { key: "blue", value: "#3498db" },
  { key: "purple", value: "#8e44ad" },
  { key: "green", value: "#27ae60" },
  { key: "orange", value: "#e67e22" },
  { key: "pink", value: "#e84393" },
  { key: "red", value: "#c0392b" },
  { key: "teal", value: "#1abc9c" },
  { key: "indigo", value: "#6c5ce7" },
  { key: "amber", value: "#ff9f1c" },
  { key: "cyan", value: "#22d3ee" },
]

// Hover/soft/contrast variants are derived in CSS (styles/themes.css) from
// --accent, so this store only owns the one custom property. An empty
// accentColor means "use the active theme's own accent".
export const useAccentStore = defineStore("accent", () => {
  const accentColor = ref(localStorage.getItem("accentColor") || "")

  function applyDomAccent(color) {
    const root = document.documentElement
    if (color) root.style.setProperty("--accent", color)
    else root.style.removeProperty("--accent")
  }

  function setAccent(color) {
    accentColor.value = color
    localStorage.setItem("accentColor", color)
    applyDomAccent(color)
  }

  function resetAccent() {
    accentColor.value = ""
    localStorage.removeItem("accentColor")
    applyDomAccent("")
  }

  applyDomAccent(accentColor.value)

  return { accentColor, accentColors, setAccent, resetAccent }
})
