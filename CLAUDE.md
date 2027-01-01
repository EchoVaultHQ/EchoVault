# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

EchoVault is a cross-platform desktop music player for lossless audio (FLAC/WAV/ALAC/MP3), built with Electron + Vite + Vue 3.

## Commands

```bash
npm run start      # Dev: Vite renderer + Electron main (auto-reload)
npm run make       # Build + package for current OS -> out/make/
npm run package    # Package without making installers
npm run publish    # Package + publish to GitHub Releases (needs GITHUB_TOKEN)
```

- Node **v24** (`.nvmrc`; electron-forge 8 and better-sqlite3 13 need Node >= 22). `npm run lint` is a no-op. `npm test` runs vitest (frontend project is green; the `backend` project needs `better-sqlite3` built for Node's ABI, so it fails under a normal install). E2E: `npm run test:e2e` (playwright).
- Native module `better-sqlite3` is rebuilt against Electron on install/package (`@electron/rebuild`, `rebuildConfig.force`).

## Architecture

Three Electron contexts, all under `src/`:

- **Main process** — `src/main.js`: creates the frameless `BrowserWindow`, initializes the DB, registers a custom `echovault://` buffer protocol (serves cover-art image files by absolute path, with a WSL `/C/...` → `C:/...` fixup), then calls `registerAllHandlers`.
- **Preload** — `src/preload.js`: the *only* renderer↔main bridge. Exposes `window.api.*` via `contextBridge` (contextIsolation on, nodeIntegration off). Every renderer capability must be added here as an `ipcRenderer.invoke/send` wrapper.
- **Renderer** — `src/frontend/`: Vue 3 app (`vue-router`, `pinia`, `vue-i18n`). State lives in `store/` (player, search, theme, enhance). Audio is decoded/played in the renderer via WebAudio (`AudioContext` in `store/player.js`); the main process only hands over raw bytes.

### Backend (main-side, `src/backend/`)

- `db/index.js` — `initDB()` opens `better-sqlite3` at `userData/sonicbox.db` (WAL mode, foreign keys on), loads `db/schema.sql`, and creates indexes. Schema tables: `folders`, `artists`, `tracks`, `playlists` (+ join). All SQL strings live in `db/queries.js`.
- `main/ipcHandlers.js` — `registerAllHandlers(mainWindow, db)` wires up one handler module per domain (`artists`, `tracks`, `library`, `player`, `search`, `window`, `playlists`, `enhance`). Add new IPC by creating a `register*Handlers` module and registering it here.
- `main/scanner.js` — `syncRoots()` brings the DB in line with the library folders at any depth. The bundled audio engine walks, hashes and reads tags (`library_scan`, run by `main/engineScan.js` in a process of its own); JavaScript only writes, in batches. Files whose size and `file_mtime` match are not reopened; `music-metadata` is the fallback for tags the engine can't read; nothing is deleted unless the scan completes. Every subfolder has a `folders` row, but the UI lists only top folders (`utils/folders.js`). `main/watcher.js` uses `chokidar` for live changes and hands each burst of new files to the engine (`syncFiles`); on launch `syncOnLaunch()` catches up in the background.
- `main/player.js` — file reads: `player:play` (full buffer), `player:streamChunk` (offset/size chunked reads for large files), plus mini-player window resizing.

### AI Audio Enhancement (`main/enhance.js` + `main/downloader.js`)

Enhances a track (MP3→FLAC) via an **external frozen inference binary** running an ONNX model — assets are NOT bundled; they download on first use.

- `enhancer-manifest.json` (repo root) pins the model/config/binary: `baseUrl` (a GitHub release), per-file `sha256` + `bytes`, and a per-platform `binary` map.
- `downloader.js` streams assets to `userData/enhancer/`, following redirects, retrying transient failures, verifying sha256, and `chmod +x` on Unix. `checkReady()` reports what's missing.
- `enhance.js` `enhance:track` spawns the binary and parses its stdout/stderr contract: `PROGRESS <0-100>` / `DONE <path>` on stdout, `ERROR <CODE> <msg>` on stderr (exit code 0 = success). Progress/done/error are pushed to the renderer over `enhance:progress|done|error` channels (subscribe via `window.api.onEnhance*`). The enhanced FLAC is re-scanned and inserted as a new track suffixed `" (Enhanced)"`.

## Build gotchas

- **Electron is castlabs' Widevine build** (`package.json` `electron` points at `castlabs/electron-releases`; forge `packagerConfig.download` must keep the castlabs mirror). Apple Music playback needs it. Windows/macOS packages must be VMP-signed by the forge `postPackage` hook (`pip install castlabs-evs` plus a free EVS account; CI secrets `EVS_ACCOUNT_NAME`, `EVS_PASSWD`).
- `postPackage` re-signs the macOS app ad-hoc after VMP; without it macOS says "damaged". In-app updates (`main/updateInstall.js`) use Squirrel on Windows and a verified `.dmg` swap on macOS; they rely on the release's `.dmg`, `RELEASES` and `.nupkg` asset names, and `EchoVault.app` inside the dmg. Linux only links to the release page.
- **The audio engine ships inside the app** in `resources/engine/`. `scripts/fetch-engine.mjs` downloads the build pinned in `main/engineManifest.js` and checks its sha256; it runs on `prestart` and forge's `prePackage`. To use a local engine, set `ECHOVAULT_ENGINE_PATH`. A platform with no binary in the pinned release cannot be packaged (`updateCheck.js` skips releases with no `.dmg`).
- **`vite.main.config.mjs` `closeBundle()` manually copies `schema.sql`, `app-icon.png`, and `enhancer-manifest.json` into `.vite/build/`.** These files are resolved at runtime via `__dirname`/`resourcesPath`; if you rename/move them or break this hook, the packaged app fails to start or enhance. Don't touch it without understanding the copy paths.
- `better-sqlite3` (and `fs`/`path`/`os`) are Rollup `external` in the main config and unpacked from asar in `forge.config.js` (`asar.unpack`, `ignore` allowlist). Keep it out of the bundle.
- Three Vite configs: `vite.main.config.mjs`, `vite.preload.config.mjs`, `vite.renderer.config.mjs`, orchestrated by the electron-forge Vite plugin in `forge.config.js`.
- Renderer CSP is set in `vite.main.config.mjs` `server.headers` — new external origins/schemes for media or images must be allowed there.

## Conventions

- ESM throughout `src/` except `forge.config.js` (CommonJS).
- Logging via `electron-log` (`src/logger.js` / `electron-log/main` / `electron-log/renderer`), tagged `"<module> :: <message>"`. No `console.log` in new code.
- User-facing strings go through `vue-i18n` — add keys to both `src/locales/en.json` and `src/locales/ja.json`.
- Design system: tokens/themes/motion/typography live in `src/frontend/styles/` (semantic tokens like `--surface-0`, `--text-primary`, `--accent`; legacy names such as `--bg-color` are aliased in `legacy-aliases.css`). Themes are registered in `src/frontend/utils/themes.js` (`data-theme` = id, `data-scheme` = dark|light; key light/dark-specific CSS on `data-scheme`). Shared primitives are in `src/frontend/components/ui/`; browse them at `#/dev/ui` in dev. Animate only transform/opacity and use `--dur-*`/`--ease-*` tokens so reduced-motion works.
- Shell: `App.vue` is a CSS grid (sidebar | content | right panel) on a pure-black `--surface-0` canvas; the three regions are rounded floating cards separated by `--gutter`, and their column widths animate from `--sidebar-w`/`--panel-w` (the gutters live inside the tracks). `base.css` applies `box-sizing: border-box` globally — keep it, a content-box width on a shell card overflows its grid column. The sidebar is a fixed 64px icon rail (`SideNav.vue`) with hover tooltips and a sliding active pill. It never grows with content: **Sources** is one rail button that opens the last-used source; `SourceTabs.vue` (mounted by `App.vue` above `/source/:id`, `/youtube` and `/apple`) switches between them, fed by `store/sources.js` `tabs`. **Playlists** (Liked Songs + playlists) is a panel that opens beside the rail. Add new sources as tabs and playlist features to the panel, not as rail icons. Tab rows inside a source page use `<Tabs variant="underline">` so they read as secondary. Don't give the sidebar layout width beyond the rail. (`store/layout.js` still exposes `libraryOpen`, but nothing in the UI uses it now.) Legacy `--content-bg` maps to `--surface-1` (the card colour), not the canvas. `store/layout.js` is the source of truth for the open right panel (`now`/`queue`/`lyrics`, bridging `player.showLyricsPanel`) and the library flyout; `RightPanel.vue` hosts `NowPlayingPanel`, `QueueSidebar embedded` and `LyricsPanel embedded`. Don't mount queue/lyrics panels directly in `App.vue`.
- Covers & colour: `echovault://<path>?w=<px>` serves a cached, downscaled JPEG (`backend/utils/coverThumb.js`, snapped to 64–512px, cache in `userData/covers/thumbs`); use `thumbUrl()` / `<Cover thumb-width>` in lists. `store/dynamicColor.js` extracts a palette from the playing cover (main-process `cover:pixels` IPC → `utils/palette.js`) and sets `--album-*` variables (registered in `styles/album.css`) that drive the Album theme and `AmbientBackground`. Canvas readback of `echovault://` images is not usable (no CORS headers), so don't build colour features on it.
- Screens: Home is shelves (`ui/Shelf` + `ui/EntityCard`); album detail is `AlbumPage.vue` on `/library/album/:name` (router params are already decoded — don't `decodeURIComponent` them again); `Library.vue` is the album grid only. New list/grid screens should compose `Shelf`/`EntityCard` rather than hand-rolling cards. Adding songs to playlists goes through one app-wide dialog: `store/playlistPicker.js` + `PlaylistPicker.vue` (mounted in `App.vue`; open it with `usePlaylistPickerStore().show(track)`), and `PlaylistSongFinder.vue` on playlist pages. Mutate playlists through `store/playlists.js` (`addTrack`/`removeTrack`/`createAndAdd`) — it bumps `version`, which open pages watch to refetch. Don't hand-roll add-to-playlist menus in `TrackList` parents. Page titles use `ui/PageHeader` (serif title + mono meta line + actions slot). Artists is route-driven (`/artists/:id`; param is a string, ids are numbers — compare with `String()`).
- `openspec/` holds spec-driven-development change proposals (see the `opsx:*` skills); `SPEC.md` is the project spec.
