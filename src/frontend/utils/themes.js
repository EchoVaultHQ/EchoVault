// Theme registry. Each id has a matching `:root[data-theme="<id>"]` block in
// styles/themes.css; preview colours mirror those blocks for the picker cards.

export const DEFAULT_THEME_ID = "obsidian"

export const THEMES = [
  {
    id: "obsidian",
    labelKey: "settings.appearance.themes.obsidian",
    scheme: "dark",
    preview: { bg: "#000000", surface: "#141414", accent: "#ededed", text: "#ededed" },
  },
  {
    id: "paper",
    labelKey: "settings.appearance.themes.paper",
    scheme: "light",
    preview: { bg: "#f6f3ee", surface: "#ffffff", accent: "#6c5ce7", text: "#1c1a17" },
  },
  {
    id: "amber",
    labelKey: "settings.appearance.themes.amber",
    scheme: "dark",
    preview: { bg: "#0d0906", surface: "#1b140e", accent: "#e8a24a", text: "#f6efe4" },
  },
  {
    id: "midnight",
    labelKey: "settings.appearance.themes.midnight",
    scheme: "dark",
    preview: { bg: "#0a0e17", surface: "#121826", accent: "#22d3ee", text: "#e4ecf7" },
  },
  {
    id: "oled",
    labelKey: "settings.appearance.themes.oled",
    scheme: "dark",
    preview: { bg: "#000000", surface: "#000000", accent: "#3498db", text: "#f2f2f2" },
  },
  {
    id: "album",
    labelKey: "settings.appearance.themes.album",
    scheme: "dark",
    preview: { bg: "#000000", surface: "#141414", accent: "#3498db", text: "#f2f2f2" },
  },
]

const LEGACY = { dark: "obsidian", light: "paper" }

export function normalizeThemeId(value) {
  if (typeof value !== "string") return DEFAULT_THEME_ID
  const mapped = LEGACY[value] ?? value
  return THEMES.some((t) => t.id === mapped) ? mapped : DEFAULT_THEME_ID
}

export function schemeOf(id) {
  return THEMES.find((t) => t.id === id)?.scheme ?? "dark"
}
