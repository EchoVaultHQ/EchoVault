import { defineStore } from "pinia"
import { ref, computed, watch } from "vue"
import { withViewTransition } from "../utils/motion.js"
import { DEFAULT_THEME_ID, THEMES, normalizeThemeId, schemeOf } from "../utils/themes.js"

export const useThemeStore = defineStore("theme", () => {
  const themeId = ref(DEFAULT_THEME_ID)
  // 'dark' | 'light': kept so existing consumers (TopBar, Immersive) keep working
  const scheme = computed(() => schemeOf(themeId.value))
  const theme = scheme

  function applyDom(id) {
    const root = document.documentElement
    root.setAttribute("data-theme", id)
    root.setAttribute("data-scheme", schemeOf(id))
  }

  function setTheme(id) {
    if (!THEMES.some((t) => t.id === id)) return
    const changed = id !== themeId.value
    themeId.value = id
    localStorage.setItem("theme", id)
    // Cross-fade the whole window between themes (no-op under reduced motion).
    if (changed) withViewTransition(() => applyDom(id))
    else applyDom(id)
  }

  function toggleTheme() {
    setTheme(scheme.value === "dark" ? "paper" : "obsidian")
  }

  const saved = localStorage.getItem("theme")
  if (saved) {
    themeId.value = normalizeThemeId(saved)
  } else {
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches
    themeId.value = prefersDark ? "obsidian" : "paper"
  }
  applyDom(themeId.value)

  watch(themeId, applyDom)

  return { themeId, theme, scheme, setTheme, toggleTheme }
})
