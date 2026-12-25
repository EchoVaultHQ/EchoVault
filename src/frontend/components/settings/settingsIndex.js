import { CirclePlay, Palette, Link, Keyboard, SlidersVertical, Info } from "@lucide/vue"
import SettingsPlayback from "./SettingsPlayback.vue"
import SettingsAppearance from "./SettingsAppearance.vue"
import SettingsConnectors from "./SettingsConnectors.vue"
import SettingsShortcuts from "./SettingsShortcuts.vue"
import SettingsGeneral from "./SettingsGeneral.vue"
import SettingsAbout from "./SettingsAbout.vue"

export const SETTINGS_TABS = [
  { id: "general", labelKey: "settings.tabs.general", icon: SlidersVertical, panel: SettingsGeneral },
  { id: "appearance", labelKey: "settings.tabs.appearance", icon: Palette, panel: SettingsAppearance },
  { id: "playback", labelKey: "settings.tabs.playback", icon: CirclePlay, panel: SettingsPlayback },
  { id: "connectors", labelKey: "settings.tabs.connectors", icon: Link, panel: SettingsConnectors },
  { id: "shortcuts", labelKey: "settings.tabs.shortcuts", icon: Keyboard, panel: SettingsShortcuts },
  { id: "about", labelKey: "settings.tabs.about", icon: Info, panel: SettingsAbout },
]

// Old ?tab= values keep working after tabs were merged or renamed.
export const TAB_ALIASES = { audio: "playback", devices: "playback", profile: "general", language: "general" }

export const DEFAULT_TAB = "general"
const STORAGE_KEY = "settingsTab"

export function resolveTab(raw) {
  const id = TAB_ALIASES[raw] || raw
  return SETTINGS_TABS.some((t) => t.id === id) ? id : ""
}

export function rememberedTab() {
  try {
    return resolveTab(localStorage.getItem(STORAGE_KEY))
  } catch {
    return ""
  }
}

export function rememberTab(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // storage unavailable: the choice only lasts for this session
  }
}
