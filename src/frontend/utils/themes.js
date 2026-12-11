// Theme registry. Each id has a matching `:root[data-theme="<id>"]` block in
// styles/themes.css; preview colours mirror those blocks for the picker cards.

export const DEFAULT_THEME_ID = "obsidian"

export const THEMES = [
  {
    id: "obsidian",
    labelKey: "settings.appearance.themes.obsidian",
    scheme: "dark",
    preview: { bg: "#141311", surface: "#1f1d1a", accent: "#3498db", text: "#ece8e1" },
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
    preview: { bg: "#12100c", surface: "#1e1a13", accent: "#ff9f1c", text: "#f3e9d7" },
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
    preview: { bg: "#000000", surface: "#0e0e0e", accent: "#3498db", text: "#f2f2f2" },
  },
  {
    id: "album",
    labelKey: "settings.appearance.themes.album",
    scheme: "dark",
    preview: { bg: "#141311", surface: "#1f1d1a", accent: "#3498db", text: "#ece8e1" },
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
