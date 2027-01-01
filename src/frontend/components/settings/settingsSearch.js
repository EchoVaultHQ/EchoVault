// One entry per card, matched by its translated title and description.
export const SETTINGS_INDEX = [
  { tab: "general", anchor: "profile", title: "settings.profile.title", desc: "settings.profile.description" },
  { tab: "general", anchor: "language", title: "settings.language.displayLanguage.title", desc: "settings.language.displayLanguage.description" },
  { tab: "general", anchor: "close-button", title: "settings.general.close.title", desc: "settings.general.close.description" },
  { tab: "general", anchor: "backup", title: "transfer.backup.title", desc: "transfer.backup.description" },
  { tab: "appearance", anchor: "theme", title: "settings.appearance.themeMode.title", desc: "settings.appearance.themeMode.description" },
  { tab: "appearance", anchor: "accent", title: "settings.appearance.accent.title", desc: "settings.appearance.accent.description" },
  { tab: "appearance", anchor: "ambient", title: "settings.appearance.ambient.title", desc: "settings.appearance.ambient.description" },
  { tab: "appearance", anchor: "motion", title: "settings.appearance.motion.title", desc: "settings.appearance.motion.description" },
  { tab: "playback", anchor: "signal-path", view: "signal-path", title: "settings.audio.signalPath.title", desc: "settings.audio.signalPath.description" },
  { tab: "playback", anchor: "engine", title: "settings.audio.engine.title", desc: "settings.audio.engine.description" },
  { tab: "playback", anchor: "output", title: "settings.audio.devices.title", desc: "settings.audio.devices.description" },
  { tab: "playback", anchor: "equalizer", view: "equalizer", title: "settings.audio.equalizer.title", desc: "settings.audio.equalizer.description" },
  { tab: "playback", anchor: "normalization", title: "settings.audio.normalization.title", desc: "settings.audio.normalization.description" },
  { tab: "playback", anchor: "loudness", title: "settings.audio.loudness.title", desc: "settings.audio.loudness.description" },
  { tab: "connectors", anchor: "lyrics", title: "settings.connectors.lyrics.title", desc: "settings.connectors.lyrics.description" },
  { tab: "connectors", anchor: "motion-art", title: "settings.connectors.motionArt.title", desc: "settings.connectors.motionArt.description" },
  { tab: "connectors", anchor: "lastfm", view: "lastfm", title: "settings.connectors.lastfm.title", desc: "settings.connectors.lastfm.description" },
  { tab: "connectors", anchor: "apple-music", view: "apple", title: "settings.connectors.apple.title", desc: "settings.connectors.apple.description" },
  { tab: "connectors", anchor: "youtube", view: "youtube", title: "youtube.title", desc: "settings.connectors.youtube.description" },
  { tab: "connectors", anchor: "jellyfin", view: "jellyfin", title: "settings.connectors.jellyfin.title", desc: "settings.connectors.jellyfin.description" },
  { tab: "connectors", anchor: "navidrome", view: "navidrome", title: "settings.connectors.navidrome.title", desc: "settings.connectors.navidrome.description" },
  { tab: "connectors", anchor: "cli", view: "cli", title: "settings.connectors.cli.title", desc: "settings.connectors.cli.description" },
  { tab: "shortcuts", anchor: "shortcuts-playback", title: "settings.shortcuts.playback.title", desc: "settings.shortcuts.playback.description" },
  { tab: "shortcuts", anchor: "shortcuts-navigation", title: "settings.shortcuts.navigation.title", desc: "settings.shortcuts.navigation.description" },
  { tab: "about", anchor: "updates", title: "settings.about.updates", desc: "" },
  { tab: "about", anchor: "project", title: "settings.about.project", desc: "" },
  { tab: "about", anchor: "diagnostics", title: "settings.about.diagnostics.title", desc: "" },
]

export function searchSettings(query, t) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  return SETTINGS_INDEX.map((e) => ({
    ...e,
    label: t(e.title),
    description: e.desc ? t(e.desc) : "",
    tabLabel: t(`settings.tabs.${e.tab}`),
  }))
    .filter((e) => `${e.label} ${e.description} ${e.tabLabel}`.toLowerCase().includes(q))
    .slice(0, 8)
}
