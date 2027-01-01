import { contextBridge, ipcRenderer, webUtils } from "electron"
import log from "electron-log/renderer"

contextBridge.exposeInMainWorld("api", {
  platform: process.platform,

  // library
  dropPaths: (paths) => ipcRenderer.invoke("library:drop-paths", paths),
  addFolder: () => ipcRenderer.invoke("library:add-folder"),
  getFolders: () => ipcRenderer.invoke("library:get-folders"),
  removeFolder: (path) => ipcRenderer.invoke("library:remove-folder", path),
  rescanLibrary: () => ipcRenderer.invoke("library:rescan-library"),
  rescanFolder: (path) => ipcRenderer.invoke("library:rescan-folder", path),
  cancelLibraryScan: () => ipcRenderer.invoke("library:cancel-scan"),
  getFolderRemovalImpact: (path) => ipcRenderer.invoke("library:folder-impact", path),
  revealFolder: (path) => ipcRenderer.invoke("library:reveal-folder", path),
  onLibraryScanResult: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("library:scan-result", handler)
    return () => ipcRenderer.removeListener("library:scan-result", handler)
  },
  onLibraryChanged: (cb) => {
    const handler = () => cb()
    ipcRenderer.on("library:changed", handler)
    return () => ipcRenderer.removeListener("library:changed", handler)
  },
  onLibraryFolderWarnings: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("library:folder-warnings", handler)
    return () => ipcRenderer.removeListener("library:folder-warnings", handler)
  },
  getLastScannedAt: () => ipcRenderer.invoke("library:get-last-scanned"),
  onLibraryScanProgress: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("library:scan-progress", handler)
    return () => ipcRenderer.removeListener("library:scan-progress", handler)
  },

  // files opened from the OS
  takeOpenedFiles: () => ipcRenderer.invoke("files:take-opened"),
  onFilesOpened: (cb) => {
    const handler = () => cb()
    ipcRenderer.on("files:opened", handler)
    return () => ipcRenderer.removeListener("files:opened", handler)
  },

  // tracks
  getTracks: () => ipcRenderer.invoke("tracks:get-tracks"),
  getSourceTracks: (sourceId) => ipcRenderer.invoke("tracks:get-by-source", sourceId),
  getRecentTracks: () => ipcRenderer.invoke("tracks:get-recent"),
  getLyrics: (filePath, options) =>
    ipcRenderer.invoke("tracks:get-lyrics", filePath, options),
  toggleLike: (trackId, isLiked) =>
    ipcRenderer.invoke("tracks:updateLike", trackId, isLiked),
  getLikedTracks: () => ipcRenderer.invoke("tracks:get-liked-tracks"),
  getEnhancedTracks: () => ipcRenderer.invoke("tracks:get-enhanced-tracks"),

  // artists
  getArtists: () => ipcRenderer.invoke("artists:get-artists"),
  getTracksByArtist: (artistId) =>
    ipcRenderer.invoke("artists:get-tracks-by-artist", artistId),

  // player
  playTrack: (track) => ipcRenderer.invoke("player:play", track),
  getFileSize: (trackPath) =>
    ipcRenderer.invoke("player:getFileSize", trackPath),

  // audio enhancement (mp3 -> flac via ONNX subprocess)
  enhanceTrack: (trackId) => ipcRenderer.invoke("enhance:track", trackId),
  enhanceCheckReady: () => ipcRenderer.invoke("enhance:check-ready"),
  onEnhanceProgress: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:progress", handler)
    return () => ipcRenderer.removeListener("enhance:progress", handler)
  },
  onEnhanceDone: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:done", handler)
    return () => ipcRenderer.removeListener("enhance:done", handler)
  },
  onEnhanceError: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:error", handler)
    return () => ipcRenderer.removeListener("enhance:error", handler)
  },

  // enhance studio queue
  enhanceQueueAdd: (input) => ipcRenderer.invoke("enhance:queue-add", input),
  downloadEnhanceEngine: () => ipcRenderer.invoke("enhance:download-engine"),
  enhanceQueueStart: () => ipcRenderer.invoke("enhance:queue-start"),
  enhanceQueueCancel: (jobId) => ipcRenderer.invoke("enhance:queue-cancel", jobId),
  enhanceQueueRetry: (jobId) => ipcRenderer.invoke("enhance:queue-retry", jobId),
  enhanceQueueRemove: (jobId) => ipcRenderer.invoke("enhance:queue-remove", jobId),
  enhanceQueueClearFinished: () => ipcRenderer.invoke("enhance:queue-clear-finished"),
  enhanceQueueSetConcurrency: (n) => ipcRenderer.invoke("enhance:queue-set-concurrency", n),
  enhanceQueueState: () => ipcRenderer.invoke("enhance:queue-state"),
  pickEnhanceFiles: () => ipcRenderer.invoke("enhance:pick-files"),
  pickEnhanceFolder: () => ipcRenderer.invoke("enhance:pick-folder"),
  pickEnhanceOutputFolder: () => ipcRenderer.invoke("enhance:pick-output-folder"),
  setEnhanceOutputPref: (dir) => ipcRenderer.invoke("enhance:set-output-pref", dir),
  resolveEnhanceOutputFolder: (requested) => ipcRenderer.invoke("enhance:resolve-output-folder", requested),
  revealInFolder: (filePath) => ipcRenderer.invoke("enhance:reveal", filePath),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onEnhanceJob: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:job", handler)
    return () => ipcRenderer.removeListener("enhance:job", handler)
  },
  onEnhanceState: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:state", handler)
    return () => ipcRenderer.removeListener("enhance:state", handler)
  },
  onEnhanceBatchDone: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:batch-done", handler)
    return () => ipcRenderer.removeListener("enhance:batch-done", handler)
  },
  onEnhanceDownloadProgress: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("enhance:download-progress", handler)
    return () => ipcRenderer.removeListener("enhance:download-progress", handler)
  },

  // toast
  showToast: (message, type = "info") => {
    document.dispatchEvent(
      new CustomEvent("show-toast", { detail: { message, type } })
    )
  },

  // Map and Stats pages (see src/backend/analytics/ipc.js)
  analytics: {
    library: () => ipcRenderer.invoke("analytics:library"),
    artistCountry: (artist, filePath) => ipcRenderer.invoke("analytics:artist-country", artist, filePath),
    played: (track) => ipcRenderer.invoke("analytics:played", track),
    libraryStatus: () => ipcRenderer.invoke("analytics:library-status"),
    setLookup: (on) => ipcRenderer.invoke("analytics:set-lookup", on),
    onUpdated: (cb) => {
      const handler = () => cb()
      ipcRenderer.on("analytics:updated", handler)
      return () => ipcRenderer.removeListener("analytics:updated", handler)
    },
  },

  // Play count APIs
  incrementPlayCount: (trackId) =>
    ipcRenderer.invoke("increment-play-count", trackId),
  getTopPlayedTracks: () => ipcRenderer.invoke("get-top-played-tracks"),
  getRecentlyPlayed: () => ipcRenderer.invoke("get-recently-played"),
  getTopPlayedArtists: () => ipcRenderer.invoke("get-top-played-artists"),
  getTotalPlays: () => ipcRenderer.invoke("get-total-plays"),
  getArtistByName: (name) => ipcRenderer.invoke("get-artist-by-name", name),
  restoreWindowSize: () => ipcRenderer.invoke("restore-window-size"),
  enableMiniPlayer: () => ipcRenderer.invoke("enable-mini-player"),
  setMiniExpanded: (expanded) => ipcRenderer.invoke("set-mini-expanded", expanded),
  checkMiniMode: () => ipcRenderer.invoke("check-mini-mode"),

  // Search
  searchTracks: (payload) => ipcRenderer.invoke("search:tracks", payload),
  searchArtists: (query) => ipcRenderer.invoke("search:artists", query),
  searchAll: (query) => ipcRenderer.invoke("search:global", query),

  // window bar
  minimize: () => ipcRenderer.send("win:minimize"),
  maximize: () => ipcRenderer.send("win:maximize"),
  close: () => ipcRenderer.send("win:close"),
  isMaximized: () => ipcRenderer.invoke("win:isMaximized"),
  setImmersiveMode: () => ipcRenderer.invoke("win:set-immersive-mode"),
  resetImmersiveMode: () => ipcRenderer.invoke("win:reset-immersive-mode"),

  // logs
  info: (message) => log.info(message),
  error: (message) => log.error(message),
  warn: (message) => log.warn(message),
  debug: (message) => log.debug(message),

  // playlist
  getPlaylists: () => ipcRenderer.invoke("get-playlists"),
  createPlaylist: (name, serverId) => ipcRenderer.invoke("create-playlist", name, serverId),
  getPlaylistTracks: (playlistId) =>
    ipcRenderer.invoke("get-playlist-tracks", playlistId),
  getPlaylistIdsForTrack: (trackId) =>
    ipcRenderer.invoke("get-playlist-ids-for-track", trackId),
  addTrackToPlaylist: (playlistId, trackId) =>
    ipcRenderer.invoke("add-track-to-playlist", playlistId, trackId),
  removeTrackFromPlaylist: (playlistId, trackId) =>
    ipcRenderer.invoke("remove-track-from-playlist", playlistId, trackId),
  reorderPlaylist: (playlistId, trackIds) =>
    ipcRenderer.invoke("reorder-playlist", playlistId, trackIds),
  deletePlaylist: (playlistId) =>
    ipcRenderer.invoke("delete-playlist", playlistId),
  updatePlaylist: (playlistId, name) =>
    ipcRenderer.invoke("update-playlist", playlistId, name),

  // M3U files and library backup (see src/backend/main/transfer.js)
  transfer: {
    exportPlaylist: (playlistId) => ipcRenderer.invoke("transfer:export-playlist", playlistId),
    importPlaylist: () => ipcRenderer.invoke("transfer:import-playlist"),
    exportBackup: () => ipcRenderer.invoke("transfer:export-backup"),
    restoreBackup: () => ipcRenderer.invoke("transfer:restore-backup"),
  },

  // last.fm
  lastfmGetStatus: () => ipcRenderer.invoke("lastfm:get-status"),
  lastfmSaveCredentials: (apiKey, apiSecret) =>
    ipcRenderer.invoke("lastfm:save-credentials", { apiKey, apiSecret }),
  lastfmConnect: () => ipcRenderer.invoke("lastfm:connect"),
  lastfmConfirmAuth: () => ipcRenderer.invoke("lastfm:confirm-auth"),
  lastfmDisconnect: () => ipcRenderer.invoke("lastfm:disconnect"),
  lastfmSetEnabled: (enabled) => ipcRenderer.invoke("lastfm:set-enabled", enabled),
  lastfmNowPlaying: (track) => ipcRenderer.invoke("lastfm:now-playing", track),
  lastfmScrobble: (track) => ipcRenderer.invoke("lastfm:scrobble", track),

  // tray (now-playing)
  updateTrayNowPlaying: (info) => ipcRenderer.send("tray:update", info),
  onTrayControl: (cb) => {
    const handler = (_e, action) => cb(action)
    ipcRenderer.on("tray:control", handler)
    return () => ipcRenderer.removeListener("tray:control", handler)
  },

  // menu, close button and sleep (see src/backend/main/osIntegration.js)
  setPlaying: (playing) => ipcRenderer.send("player:playing", playing),
  getCloseQuits: () => ipcRenderer.invoke("app:get-close-quits"),
  setCloseQuits: (on) => ipcRenderer.invoke("app:set-close-quits", on),

  // app updates
  onUpdateAvailable: (cb) => {
    const handler = (_e, data) => cb(data)
    ipcRenderer.on("update:available", handler)
    return () => ipcRenderer.removeListener("update:available", handler)
  },
  openExternal: (url) => ipcRenderer.invoke("update:open-external", url),
  downloadUpdate: () => ipcRenderer.invoke("update:download"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  checkForUpdates: () => ipcRenderer.invoke("update:check"),
  getAppVersion: () => ipcRenderer.invoke("app:get-version"),
  openLog: () => ipcRenderer.invoke("app:open-log"),

  // covers
  getCoverPixels: (coverPath) => ipcRenderer.invoke("cover:pixels", coverPath),
  getCoverDataUrl: (coverPath) => ipcRenderer.invoke("cover:data-url", coverPath),

  // native audio engine (see src/backend/main/engineHandlers.js)
  engine: {
    status: () => ipcRenderer.invoke("engine:status"),
    start: () => ipcRenderer.invoke("engine:start"),
    stop: () => ipcRenderer.invoke("engine:stop"),
    request: (cmd, fields) => ipcRenderer.invoke("engine:request", cmd, fields),
    onEvent: (cb) => {
      const handler = (_e, data) => cb(data)
      ipcRenderer.on("engine:event", handler)
      return () => ipcRenderer.removeListener("engine:event", handler)
    },
    onState: (cb) => {
      const handler = (_e, data) => cb(data)
      ipcRenderer.on("engine:state", handler)
      return () => ipcRenderer.removeListener("engine:state", handler)
    },
  },

  // companion command line (see src/backend/main/cliHandlers.js)
  cli: {
    status: () => ipcRenderer.invoke("cli:status"),
    install: () => ipcRenderer.invoke("cli:install"),
    onInstallLog: (cb) => {
      const handler = (_e, line) => cb(line)
      ipcRenderer.on("cli:install-log", handler)
      return () => ipcRenderer.removeListener("cli:install-log", handler)
    },
  },

  // loudness scan (see src/backend/main/loudnessHandlers.js)
  loudness: {
    status: () => ipcRenderer.invoke("loudness:status"),
    start: () => ipcRenderer.invoke("loudness:start"),
    cancel: () => ipcRenderer.invoke("loudness:cancel"),
    reset: () => ipcRenderer.invoke("loudness:reset"),
    replayGain: (filePath) => ipcRenderer.invoke("loudness:replaygain", filePath),
    onProgress: (cb) => {
      const handler = (_e, data) => cb(data)
      ipcRenderer.on("loudness:progress", handler)
      return () => ipcRenderer.removeListener("loudness:progress", handler)
    },
  },

  // profile
  profile: {
    get: () => ipcRenderer.invoke("profile:get"),
    setUsername: (name) => ipcRenderer.invoke("profile:setUsername", name),
    pickAvatar: () => ipcRenderer.invoke("profile:pickAvatar"),
    clearAvatar: () => ipcRenderer.invoke("profile:clearAvatar"),
  },

  // music servers (see src/backend/servers/ipc.js)
  servers: {
    list: () => ipcRenderer.invoke("servers:list"),
    connect: (input) => ipcRenderer.invoke("servers:connect", input),
    disconnect: (id) => ipcRenderer.invoke("servers:disconnect", id),
    impact: (id) => ipcRenderer.invoke("servers:impact", id),
    sync: (id) => ipcRenderer.invoke("servers:sync", id),
    onStatus: (cb) => {
      const handler = (_e, data) => cb(data)
      ipcRenderer.on("servers:status", handler)
      return () => ipcRenderer.removeListener("servers:status", handler)
    },
  },

  // YouTube Music (see src/backend/youtube/ipc.js)
  youtube: {
    search: (query) => ipcRenderer.invoke("youtube:search", query),
    status: () => ipcRenderer.invoke("youtube:status"),
    signIn: () => ipcRenderer.invoke("youtube:sign-in"),
    signOut: () => ipcRenderer.invoke("youtube:sign-out"),
    account: () => ipcRenderer.invoke("youtube:account"),
    playlists: () => ipcRenderer.invoke("youtube:playlists"),
    playlist: (id) => ipcRenderer.invoke("youtube:playlist", id),
    explore: () => ipcRenderer.invoke("youtube:explore"),
    collection: (id, kind) => ipcRenderer.invoke("youtube:collection", id, kind),
    rate: (...args) => ipcRenderer.invoke("youtube:rate", ...args),
    addToPlaylist: (...args) => ipcRenderer.invoke("youtube:addToPlaylist", ...args),
    removeFromPlaylist: (...args) => ipcRenderer.invoke("youtube:removeFromPlaylist", ...args),
    createPlaylist: (...args) => ipcRenderer.invoke("youtube:createPlaylist", ...args),
    renamePlaylist: (...args) => ipcRenderer.invoke("youtube:renamePlaylist", ...args),
    deletePlaylist: (...args) => ipcRenderer.invoke("youtube:deletePlaylist", ...args),
    follow: (...args) => ipcRenderer.invoke("youtube:follow", ...args),
    saveAlbum: (...args) => ipcRenderer.invoke("youtube:saveAlbum", ...args),
    reportPlay: (...args) => ipcRenderer.invoke("youtube:reportPlay", ...args),
    saved: (...args) => ipcRenderer.invoke("youtube:saved", ...args),
    radio: (...args) => ipcRenderer.invoke("youtube:radio", ...args),
    artist: (...args) => ipcRenderer.invoke("youtube:artist", ...args),
    searchOthers: (...args) => ipcRenderer.invoke("youtube:searchOthers", ...args),
    suggest: (...args) => ipcRenderer.invoke("youtube:suggest", ...args),
    lyrics: (track, options) => ipcRenderer.invoke("youtube:lyrics", track, options),
  },

  // Apple Music
  apple: {
    motionArt: (query) => ipcRenderer.invoke("apple:motion-art", query),
    getStatus: () => ipcRenderer.invoke("apple:get-status"),
    signIn: () => ipcRenderer.invoke("apple:sign-in"),
    resolve: (trackId) => ipcRenderer.invoke("apple:resolve", trackId),
    license: (trackId, challenge) => ipcRenderer.invoke("apple:license", { trackId, challenge }),
    signOut: () => ipcRenderer.invoke("apple:sign-out"),
    onAuthState: (cb) => {
      const handler = (_e, data) => cb(data)
      ipcRenderer.on("apple:auth-state", handler)
      return () => ipcRenderer.removeListener("apple:auth-state", handler)
    },
    getHome: () => ipcRenderer.invoke("apple:home"),
    search: (query) => ipcRenderer.invoke("apple:search", query),
    getSuggestions: (query) => ipcRenderer.invoke("apple:suggestions", query),
    getAlbum: (id) => ipcRenderer.invoke("apple:album", id),
    getPlaylist: (id) => ipcRenderer.invoke("apple:playlist", id),
    getPlaylistPage: (next, coverUrl) => ipcRenderer.invoke("apple:playlist-page", { next, coverUrl }),
    getArtist: (id) => ipcRenderer.invoke("apple:artist", id),
    getLibrary: (opts) => ipcRenderer.invoke("apple:library", opts),
    getRadio: () => ipcRenderer.invoke("apple:radio"),
    getLyrics: (appleId) => ipcRenderer.invoke("apple:lyrics", appleId),
    setFavorite: (appleId, favorite = true) =>
      ipcRenderer.invoke("apple:set-favorite", { appleId, favorite }),
    getEditablePlaylists: () => ipcRenderer.invoke("apple:editable-playlists"),
    findInPlaylist: (playlistId, songIds) =>
      ipcRenderer.invoke("apple:playlist-has", { playlistId, songIds }),
    addToPlaylist: (playlistId, songIds) =>
      ipcRenderer.invoke("apple:playlist-add", { playlistId, songIds }),
    createPlaylist: (name, songIds = []) =>
      ipcRenderer.invoke("apple:playlist-create", { name, songIds }),
    addToLibrary: (catalogId) => ipcRenderer.invoke("apple:library-add", { catalogId }),
    getSongLinks: (catalogId) => ipcRenderer.invoke("apple:song-links", { catalogId }),
  },
})
