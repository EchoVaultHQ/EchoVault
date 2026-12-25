// A fake window.api so the real renderer runs in a browser, over four public-domain recordings.
if (!localStorage.getItem("theme")) localStorage.setItem("theme", "obsidian")
const artists = [
  { id: 1, name: "Erik Satie", cover: "waterlilies.jpg" },
  { id: 2, name: "J. S. Bach", cover: "starry.jpg" },
]
const track = (id, title, album, artist_id, file, cover, duration, extra) => ({
  id, title, album, artist_id, artist: artists[artist_id - 1].name, file_path: file + ".mp3", cover,
  duration, folder_id: 1, isLiked: 0, isEnhanced: 0, noOfPlays: 0, file_size: duration * 12000, ...extra,
})
const tracks = [
  track(1, "Gymnopédie No. 1", "Gymnopédies", 1, "gymnopedie1", "waterlilies.jpg", 90, { isLiked: 1, noOfPlays: 12 }),
  track(2, "Gymnopédie No. 3", "Gymnopédies", 1, "gymnopedie3", "sunflowers.jpg", 90, { noOfPlays: 5 }),
  track(3, "Cello Suite No. 1: Prélude", "Cello Suites", 2, "bach-prelude", "starry.jpg", 90, { noOfPlays: 9 }),
  track(4, "Prélude (second reading)", "Cello Suites", 2, "bach-prelude-2", "wave.jpg", 90, { noOfPlays: 3 }),
]
const playlists = [{ id: 1, name: "Quiet Hours", cover: "sunflowers.jpg", created_at: "2026-01-01" }]
const byArtist = (id) => tracks.filter((t) => t.artist_id === id)
for (const a of artists) a.trackCount = a.track_count = byArtist(a.id).length

// The two home servers and YouTube Music play the same recordings, addressed the way the app addresses them.
const servers = [
  { id: 1, type: "navidrome", name: "Living room", url: "http://music.home:4533", username: "listener", status: "ok", progress: 0, songCount: 2 },
  { id: 2, type: "jellyfin", name: "Attic NAS", url: "http://nas.home:8096", username: "listener", status: "ok", progress: 0, songCount: 2 },
]
const serverTracks = (id) =>
  tracks
    .filter((t) => t.artist_id === Number(id))
    .map((t) => ({ ...t, id: t.id + 100 * id, server_id: Number(id), file_path: `server://${id}/${t.file_path}`, container: "mp3" }))
const online = tracks.map((t) => ({
  source: "youtube", video_id: t.file_path, file_path: "youtube://" + t.file_path, title: t.title, artist: t.artist,
  album: t.album, duration: t.duration, cover: "./media/" + t.cover, coverDataUrl: "./media/" + t.cover,
}))
const songs = online.map((t) => ({ ...t, kind: "song" }))
const albums = ["Gymnopédies", "Cello Suites"].map((title) => {
  const first = online.find((t) => t.album === title)
  return { kind: "album", id: title, title, subtitle: first.artist, cover: first.cover }
})

const folders = [{ id: 1, path: "/home/listener/Music" }]
const desktopOnly = (value) => {
  answers.showToast("That needs the desktop app. This is the web demo.")
  return value
}

// The desktop app resizes its window for the mini player (sizes from src/backend/main/player.js);
// here the page holding the demo resizes the frame instead.
const miniSize = (height) => window.parent.postMessage({ evMini: height }, location.origin)

const answers = {
  platform: "linux",
  enableMiniPlayer: () => miniSize(160),
  setMiniExpanded: (expanded) => miniSize(expanded ? 500 : 160),
  restoreWindowSize: () => miniSize(0),
  getTracks: () => tracks,
  getRecentTracks: () => tracks,
  getRecentlyPlayed: () => tracks,
  getTopPlayedTracks: () => [...tracks].sort((a, b) => b.noOfPlays - a.noOfPlays),
  getLikedTracks: () => tracks.filter((t) => t.isLiked),
  getEnhancedTracks: () => [],
  getTotalPlays: () => tracks.reduce((n, t) => n + t.noOfPlays, 0),
  getArtists: () => artists,
  getTopPlayedArtists: () => artists,
  getArtistByName: (name) => artists.find((a) => a.name === name) ?? null,
  getTracksByArtist: byArtist,
  getPlaylists: () => playlists,
  getPlaylistTracks: () => tracks,
  getPlaylistIdsForTrack: () => [1],
  getFolders: () => folders,
  // there is no disk in a browser: say so, and hand back the list the screen expects
  addFolder: () => desktopOnly(folders),
  removeFolder: (path) => {
    folders.splice(folders.findIndex((f) => f.path === path), 1) // comes back on reload
    return folders
  },
  rescanFolder: () => desktopOnly(folders),
  rescanLibrary: () => desktopOnly(folders),
  getFolderRemovalImpact: () => ({ tracks: tracks.length, plays: 0, inPlaylists: 0 }),
  lastfmGetStatus: () => ({ hasCredentials: false, connected: false, username: "", scrobblingEnabled: false }),
  createPlaylist: (name) => {
    const playlist = { id: Date.now(), name, cover: null, created_at: new Date().toISOString() }
    playlists.push(playlist)
    return playlist
  },
  deletePlaylist: (id) => {
    playlists.splice(playlists.findIndex((p) => p.id === id), 1)
  },
  getLyrics: () => null,
  searchTracks: (p) => search(p),
  searchAll: (q) => ({ tracks: search(q), artists: artists.filter((a) => hit(a.name, q)), albums: [] }),
  searchArtists: (q) => artists.filter((a) => hit(a.name, q)),
  getFileSize: () => 1,
  getAppVersion: () => "demo",
  toggleLike: (id, liked) => {
    tracks.find((t) => t.id === id).isLiked = liked ? 1 : 0
    return { success: true }
  },
  showToast: (message, type = "info") =>
    document.dispatchEvent(new CustomEvent("show-toast", { detail: { message, type } })),
  "servers.list": () => servers,
  "servers.sync": () => desktopOnly(null),
  "servers.connect": () => desktopOnly({ ok: false, error: "failed" }),
  "servers.disconnect": () => desktopOnly(null),
  "servers.impact": () => ({ songs: 2, liked: 0, inPlaylists: 0 }),
  getSourceTracks: (id) => (id === "local" ? tracks : serverTracks(id)),
  "youtube.status": () => ({ signedIn: false }),
  "youtube.signIn": () => desktopOnly({ ok: false, error: "failed" }),
  "youtube.explore": () => ({ ok: true, sections: [{ title: "Quick picks", items: songs }, { title: "Albums", items: albums }] }),
  "youtube.collection": (id) => ({ ok: true, tracks: online.filter((t) => t.album === id) }),
  "youtube.radio": () => ({ ok: true, tracks: [] }),
  "youtube.search": (q) => ({ ok: true, tracks: online.filter((t) => hit(`${t.title} ${t.artist} ${t.album}`, q)) }),
  "profile.get": () => ({ username: "Listener", avatar_path: null }),
  "engine.status": () => ({ state: "stopped", installed: false, supported: false }),
  "apple.support": () => ({ supported: false }),
  "apple.getStatus": () => ({ supported: false }),
}
const text = (q) => String(q?.query ?? q ?? "").toLowerCase()
const hit = (s, q) => s.toLowerCase().includes(text(q))
const search = (q) => tracks.filter((t) => hit(`${t.title} ${t.artist} ${t.album}`, q))

// Anything not listed resolves to null, and every on*() returns an unsubscribe function.
const api = (path) =>
  new Proxy(function () {}, {
    get(_, key) {
      if (key === "then" || typeof key === "symbol") return undefined
      const name = path ? `${path}.${key}` : key
      if (name === "platform") return answers.platform
      if (["engine", "apple", "cli", "loudness", "profile", "servers", "youtube"].includes(name)) return api(name)
      if (/^on[A-Z]/.test(key)) return () => () => {}
      if (name === "showToast") return answers.showToast
      return async (...args) => structuredClone(answers[name]?.(...args) ?? null)
    },
  })
window.api = api("")
