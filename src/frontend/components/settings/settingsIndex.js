import { SlidersHorizontal, Palette, Link, Keyboard, SlidersVertical, Info } from "@lucide/vue"
import SettingsAudio from "./SettingsAudio.vue"
import SettingsAppearance from "./SettingsAppearance.vue"
import SettingsConnectors from "./SettingsConnectors.vue"
import SettingsShortcuts from "./SettingsShortcuts.vue"
import SettingsGeneral from "./SettingsGeneral.vue"
import SettingsAbout from "./SettingsAbout.vue"

// Ordered the way a listener reaches for them: sound first, then looks, then the rest.
export const SETTINGS_TABS = [
  { id: "audio", labelKey: "settings.tabs.audio", icon: SlidersHorizontal, panel: SettingsAudio },
  { id: "appearance", labelKey: "settings.tabs.appearance", icon: Palette, panel: SettingsAppearance },
  { id: "connectors", labelKey: "settings.tabs.connectors", icon: Link, panel: SettingsConnectors },
  { id: "shortcuts", labelKey: "settings.tabs.shortcuts", icon: Keyboard, panel: SettingsShortcuts },
  { id: "general", labelKey: "settings.tabs.general", icon: SlidersVertical, panel: SettingsGeneral },
  { id: "about", labelKey: "settings.tabs.about", icon: Info, panel: SettingsAbout },
]

// Old ?tab= values keep working after tabs were merged.
export const TAB_ALIASES = { devices: "audio", profile: "general", language: "general" }

export const DEFAULT_TAB = "audio"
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

// One entry per card, matched by its translated title and description.
export const SETTINGS_INDEX = [
  { tab: "audio", anchor: "signal-path", title: "settings.audio.signalPath.title", desc: "settings.audio.signalPath.description" },
  { tab: "audio", anchor: "engine", title: "settings.audio.engine.title", desc: "settings.audio.engine.description" },
  { tab: "audio", anchor: "output", title: "settings.audio.devices.title", desc: "settings.audio.devices.description" },
  { tab: "audio", anchor: "equalizer", title: "settings.audio.equalizer.title", desc: "settings.audio.equalizer.description" },
  { tab: "audio", anchor: "normalization", title: "settings.audio.normalization.title", desc: "settings.audio.normalization.description" },
  { tab: "audio", anchor: "loudness", title: "settings.audio.loudness.title", desc: "settings.audio.loudness.description" },
  { tab: "appearance", anchor: "theme", title: "settings.appearance.themeMode.title", desc: "settings.appearance.themeMode.description" },
  { tab: "appearance", anchor: "accent", title: "settings.appearance.accent.title", desc: "settings.appearance.accent.description" },
  { tab: "appearance", anchor: "ambient", title: "settings.appearance.ambient.title", desc: "settings.appearance.ambient.description" },
  { tab: "appearance", anchor: "motion", title: "settings.appearance.motion.title", desc: "settings.appearance.motion.description" },
  { tab: "connectors", anchor: "lyrics", title: "settings.connectors.lyrics.title", desc: "settings.connectors.lyrics.description" },
  { tab: "connectors", anchor: "motion-art", title: "settings.connectors.motionArt.title", desc: "settings.connectors.motionArt.description" },
  { tab: "connectors", anchor: "lastfm", title: "settings.connectors.lastfm.title", desc: "settings.connectors.lastfm.description" },
  { tab: "connectors", anchor: "cli", title: "settings.connectors.cli.title", desc: "settings.connectors.cli.description" },
  { tab: "shortcuts", anchor: "shortcuts-playback", title: "settings.shortcuts.playback.title", desc: "settings.shortcuts.playback.description" },
  { tab: "shortcuts", anchor: "shortcuts-navigation", title: "settings.shortcuts.navigation.title", desc: "settings.shortcuts.navigation.description" },
  { tab: "general", anchor: "profile", title: "settings.profile.title", desc: "settings.profile.description" },
  { tab: "general", anchor: "language", title: "settings.language.displayLanguage.title", desc: "settings.language.displayLanguage.description" },
  { tab: "about", anchor: "diagnostics", title: "settings.about.diagnostics.title", desc: "" },
]
