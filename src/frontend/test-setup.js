import { beforeEach } from "vitest"
import { vi } from "vitest"

function buildApiMock() {
  return {
    platform: "linux",

    // library
    addFolder: vi.fn(),
    getFolders: vi.fn(),
    removeFolder: vi.fn(),
    rescanLibrary: vi.fn(),
    rescanFolder: vi.fn(),
    cancelLibraryScan: vi.fn(),
    getFolderRemovalImpact: vi.fn(),
    revealFolder: vi.fn(),
    onLibraryScanResult: vi.fn(() => () => {}),
    onLibraryFolderWarnings: vi.fn(() => () => {}),
    getLastScannedAt: vi.fn(),
    onLibraryScanProgress: vi.fn(() => () => {}),

    // tracks
    getTracks: vi.fn(),
    getRecentTracks: vi.fn(),
    getLyrics: vi.fn(),
    toggleLike: vi.fn(),
    getLikedTracks: vi.fn(),
    getEnhancedTracks: vi.fn(),

    // covers
    getCoverPixels: vi.fn(() => Promise.resolve(null)),

    // artists
    getArtists: vi.fn(),
    getTracksByArtist: vi.fn(),

    // player
    playTrack: vi.fn(),
    getFileSize: vi.fn(),

    // enhance
    enhanceTrack: vi.fn(),
    enhanceCheckReady: vi.fn(),
    onEnhanceProgress: vi.fn(() => () => {}),
    onEnhanceDone: vi.fn(() => () => {}),
    onEnhanceError: vi.fn(() => () => {}),
    analytics: {
      library: vi.fn().mockResolvedValue([]),
      libraryStatus: vi.fn().mockResolvedValue({ countries: {}, artists: 0, checked: 0, tagsLeft: 0, lookupEnabled: false }),
      setLookup: vi.fn(async () => {}),
      played: vi.fn(async () => {}),
      artistCountry: vi.fn(async () => null),
      onUpdated: vi.fn(() => () => {}),
    },
    enhanceQueueAdd: vi.fn(),
    enhanceQueueStart: vi.fn(),
    enhanceQueueCancel: vi.fn(),
    enhanceQueueRetry: vi.fn(),
    downloadEnhanceEngine: vi.fn(),
    enhanceQueueRemove: vi.fn(),
    enhanceQueueClearFinished: vi.fn(),
    enhanceQueueSetConcurrency: vi.fn(),
    enhanceQueueState: vi.fn(() => Promise.resolve(null)),
    pickEnhanceFiles: vi.fn(),
    pickEnhanceFolder: vi.fn(),
    pickEnhanceOutputFolder: vi.fn(),
    setEnhanceOutputPref: vi.fn(),
    resolveEnhanceOutputFolder: vi.fn(),
    revealInFolder: vi.fn(),
    pathForFile: vi.fn(),
    onEnhanceJob: vi.fn(() => () => {}),
    onEnhanceState: vi.fn(() => () => {}),
    onEnhanceBatchDone: vi.fn(() => () => {}),
    onEnhanceDownloadProgress: vi.fn(() => () => {}),

    // toast
    showToast: vi.fn(),

    // play stats
    incrementPlayCount: vi.fn(),
    getTopPlayedTracks: vi.fn(),
    getRecentlyPlayed: vi.fn(),
    getTopPlayedArtists: vi.fn(),
    getTotalPlays: vi.fn(),
    getArtistByName: vi.fn(),
    restoreWindowSize: vi.fn(),
    enableMiniPlayer: vi.fn(),
    checkMiniMode: vi.fn(() => Promise.resolve(false)),

    // search
    searchTracks: vi.fn(),
    searchArtists: vi.fn(),
    searchAll: vi.fn(),

    // window bar
    minimize: vi.fn(),
    maximize: vi.fn(),
    close: vi.fn(),
    isMaximized: vi.fn(),
    setImmersiveMode: vi.fn(),
    resetImmersiveMode: vi.fn(),

    // logs
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),

    // playlists
    getPlaylists: vi.fn(),
    createPlaylist: vi.fn(),
    getPlaylistTracks: vi.fn(),
    getPlaylistIdsForTrack: vi.fn(() => Promise.resolve([])),
    addTrackToPlaylist: vi.fn(),
    removeTrackFromPlaylist: vi.fn(),
    deletePlaylist: vi.fn(),
    updatePlaylist: vi.fn(),

    // last.fm
    lastfmGetStatus: vi.fn(),
    lastfmSaveCredentials: vi.fn(),
    lastfmConnect: vi.fn(),
    lastfmConfirmAuth: vi.fn(),
    lastfmDisconnect: vi.fn(),
    lastfmSetEnabled: vi.fn(),
    lastfmNowPlaying: vi.fn(),
    lastfmScrobble: vi.fn(),

    // tray
    updateTrayNowPlaying: vi.fn(),
    onTrayControl: vi.fn(() => () => {}),

    // updates
    onUpdateAvailable: vi.fn(() => () => {}),
    openExternal: vi.fn(),
    downloadUpdate: vi.fn(),
    installUpdate: vi.fn(),
    checkForUpdates: vi.fn(),
    getAppVersion: vi.fn(),

    // native audio engine
    engine: {
      status: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(() => Promise.resolve({ ok: true })),
      request: vi.fn(),
      onEvent: vi.fn(() => () => {}),
      onState: vi.fn(() => () => {}),
      onInstallProgress: vi.fn(() => () => {}),
    },

    // companion command line
    cli: {
      status: vi.fn(() => Promise.resolve({ installer: "pipx", installed: false, version: null, manual: "pip install EchoVault-CLI" })),
      install: vi.fn(() => Promise.resolve({ ok: true })),
      onInstallLog: vi.fn(() => () => {}),
    },

    // loudness scan
    loudness: {
      status: vi.fn(() => Promise.resolve(null)),
      start: vi.fn(() => Promise.resolve({ ok: true, started: false, total: 0 })),
      cancel: vi.fn(() => Promise.resolve({ ok: true, running: false })),
      reset: vi.fn(() => Promise.resolve({ ok: true })),
      replayGain: vi.fn(() => Promise.resolve(null)),
      onProgress: vi.fn(() => () => {}),
    },

    // playlist files and backup
    transfer: {
      exportPlaylist: vi.fn(() => Promise.resolve({ canceled: true })),
      importPlaylist: vi.fn(() => Promise.resolve({ canceled: true })),
      exportBackup: vi.fn(() => Promise.resolve({ canceled: true })),
      restoreBackup: vi.fn(() => Promise.resolve({ canceled: true })),
    },

    // profile
    profile: {
      get: vi.fn(),
      setUsername: vi.fn(),
      pickAvatar: vi.fn(),
      clearAvatar: vi.fn(),
    },
  }
}

globalThis.window.api = buildApiMock()

export function resetApiMocks() {
  globalThis.window.api = buildApiMock()
}

// jsdom has no canvas/WebGL; ShaderBackground falls back to rendering nothing.
if (typeof HTMLCanvasElement !== "undefined") {
  HTMLCanvasElement.prototype.getContext = () => null
}

// shuffle and repeat are remembered, so one test must not hand them to the next
beforeEach(() => {
  localStorage.removeItem("shuffleEnabled")
  localStorage.removeItem("repeatMode")
})
