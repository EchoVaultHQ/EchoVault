# Playlist flow redesign

**Problem:** adding a song = hover a "..." menu, hover a submenu, pick one playlist (English-only strings, no way to create a playlist inline, no sign of what's already added, no search). A new playlist starts as a dead-end empty page.

**Design (audiophile/cinematic, Spotify/Apple-style):**
1. One global **playlist picker** (`PlaylistPicker.vue`, mounted in `App.vue`, driven by `store/playlistPicker.js`). Opened from a visible `+` on every track row and from the row menu. Search, inline "New playlist" (type, Enter → created + song added), per-playlist toggle with a check for "already in it" (add/remove instantly, stays open for multi-add), Liked Songs row.
2. **Create playlist** goes straight into the new playlist.
3. An empty or growing playlist gets a **song finder** (`PlaylistSongFinder.vue`): search the library, `+`/check per row, no page hopping.
4. Playlist mutations bump `playlists.version`, so open pages refresh without per-screen handlers.

**Tasks:** (1) backend `get-playlist-ids-for-track` IPC; (2) playlists store actions + picker store; (3) PlaylistPicker + App mount; (4) TrackList `+` button and menu → picker, drop submenu; (5) Playlists page: create→navigate, finder, version watcher; (6) i18n, verify, docs.
