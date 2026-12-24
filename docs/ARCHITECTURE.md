# EchoVault architecture

How the app is put together. To install and use EchoVault, see the [README](../README.md); to set up a development environment, see [CONTRIBUTING](../CONTRIBUTING.md).

---

## Architecture

### At a glance

```mermaid
flowchart LR
  subgraph Renderer["Renderer (src/frontend) - Vue 3 + Pinia"]
    UI["Views & components"]
    Stores["Pinia stores<br/>(player, search, theme, ...)"]
    Audio["&lt;audio&gt; + Web Audio graph"]
    UI --> Stores --> Audio
  end

  Preload["Preload (src/preload.js)<br/>window.api.* via contextBridge"]

  subgraph Main["Main process (src/main.js, src/backend)"]
    IPC["IPC handlers<br/>(one module per domain)"]
    Proto["echovault-audio:// stream<br/>echovault:// cover art"]
    Scan["Scanner + watcher"]
    Net["Last.fm - LRCLIB - update check"]
    DB[("SQLite<br/>sonicbox.db")]
    IPC --> DB
    Scan --> DB
  end

  Enhancer["AI enhancer binary<br/>(downloaded on first use)"]
  Engine["Native audio engine<br/>(optional, downloaded)"]
  Apple["Apple Music helper<br/>(Linux / WSL2 sidecar)"]
  Disk[("Your music files")]

  Stores <-->|invoke / send / events| Preload <--> IPC
  Audio -->|byte-range requests| Proto --> Disk
  Scan --> Disk
  IPC --> Net
  IPC -->|spawn, stdout/stderr contract| Enhancer
  IPC -->|JSON commands| Engine
  IPC -->|JSON lines on stdin/stdout| Apple
```

### Process model

EchoVault is a standard three-context Electron app, with `contextIsolation` on and `nodeIntegration` off in the renderer.

| Context | Entry point | Responsibility |
| --- | --- | --- |
| **Main** | `src/main.js` | Creates the frameless `BrowserWindow`, opens the database, registers the `echovault://` and `echovault-audio://` protocols, starts the folder watcher, then registers every IPC handler. Owns everything that touches the file system, the database or the network. |
| **Preload** | `src/preload.js` | The *only* bridge between renderer and main. Exposes a fixed `window.api.*` surface through `contextBridge`; each entry is a thin `ipcRenderer.invoke`/`send` wrapper or an event subscription. |
| **Renderer** | `src/renderer.js`, `src/frontend/` | The Vue 3 app (`vue-router`, `pinia`, `vue-i18n`). Plays audio and holds all UI and playback state. It never reads files or the database directly. |

### IPC contract

Every capability the renderer has is an explicit entry in `preload.js`, backed by a handler in the main process. Handlers are grouped one module per domain in `src/backend/main/`, and `ipcHandlers.js` (`registerAllHandlers(mainWindow, db)`) wires them all up:

| Module | Channels (prefix) | Purpose |
| --- | --- | --- |
| `tracks.js` | `tracks:*`, `increment-play-count` | Track lists, likes, recent, enhanced, **lyrics** |
| `artists.js` | `artists:*`, `get-artist-by-name` | Artist list and per-artist tracks |
| `library.js` | `library:*`, play-count and stats calls | Add/remove folders, rescan, scan progress, top/recent plays |
| `covers.js` | `cover:pixels` | Decoded cover pixels for the palette extractor |
| `playlists.js` | `create-playlist`, `get-playlists`, ... | Playlist CRUD and membership |
| `search.js` | `search:*` | Track, artist and global search |
| `player.js` | `player:*`, `enable-mini-player`, `restore-window-size` | File size/read helpers and mini-player window sizing |
| `window.js` | `win:*` | Minimize, maximize, close, immersive mode |
| `tray.js` | `tray:*` | Tray icon and its playback menu |
| `enhance.js`, `enhanceQueueHandlers.js` | `enhance:*` | AI enhancement: readiness check, the batch queue (add, start, cancel, retry, concurrency), output folder, progress events |
| `lastfm.js` | `lastfm:*` | Account connect, now-playing, scrobble |
| `engineHandlers.js` | `engine:*` | Native audio engine: status, install, start/stop, playback requests, and the event/state/progress pushes |
| `loudnessHandlers.js` | `loudness:*` | Loudness scan: status, start, cancel, clear, the stored ReplayGain values of a file, and `loudness:progress` pushes |
| `update.js` | `update:*`, `app:get-version` | Update check |
| `profile.js` | `profile:*` | Username and avatar |

Request/response calls use `ipcRenderer.invoke`. Long-running work pushes updates back to the renderer instead of being polled: `library:scan-progress`, `enhance:progress`, `tray:control`, and the update banner events. The renderer subscribes through `window.api.on*` wrappers.

To add a capability: write a `register*Handlers` function (or extend one), register it in `ipcHandlers.js`, expose it in `preload.js`, and call it from a store or component.

### Data layer

- **Engine:** `better-sqlite3` (synchronous, in the main process only), opened in WAL mode with foreign keys on. The file is `sonicbox.db` in Electron's `userData` directory (for example `%APPDATA%\EchoVault` on Windows).
- **Schema:** `src/backend/db/schema.sql`, applied on startup by `db/index.js`, which also creates the indexes. All SQL strings live in `db/queries.js`.

| Table | Holds |
| --- | --- |
| `folders` | Library roots and when each was last scanned |
| `tracks` | One canonical row per song: tags, duration, cover, `isLiked`, `isEnhanced`, `noOfPlays`, `last_played_at`, `file_size`, `content_hash` |
| `track_locations` | Extra file paths for a song that already has a canonical row (same content hash), so duplicates don't create duplicate tracks |
| `artists` | Artist name and cover |
| `playlists`, `playlist_tracks` | Playlists and which tracks are in them |
| `profile` | Single-row local profile (username, avatar) |

`tracks` also stores `bitDepth`, `sampleRate` and `bitrate` (`NULL` = never probed, `0` = probed but the file didn't say). Columns added after the first release are applied by `db/migrations.js` (`addColumnIfMissing`, idempotent `ALTER TABLE`) and `db/index.js` on every startup. There is no schema version number yet. Albums are not a table: they are grouped from the `album` string on each track.

### Library pipeline

1. **Scan** (`main/scanner.js`): walks each library folder recursively (up to 3 levels), keeps files with a supported audio extension, and reads tags with `music-metadata`. The container type is sniffed from the file's magic bytes rather than trusted from the extension, so a mislabeled download still parses.
2. **Covers:** embedded art is written to `userData/covers/` and the path stored on the track; the artist's cover is set from the embedded art of their tracks.
3. **Dedupe:** each file is hashed (SHA-256). A new path with a known hash becomes a `track_locations` row instead of a new track, and a second pass (`trackDedupe.js`) merges metadata duplicates and re-points playlists and play counts at the canonical row. All decide-and-write steps run through one serialized queue so a scan and the watcher can't insert the same song twice.
4. **Watch** (`main/watcher.js`): `chokidar` watches the library folders and applies adds/removes through the same dedupe path, so no manual rescan is needed.
5. **Known limits:** the scan walks at most 3 folder levels, uses synchronous directory reads, and hashes every new file in full (slow on a first scan of a large lossless library). Embedded art is saved as `covers/<file name>.jpg`, so two tracks with the same file name can overwrite each other's cover. Only one `artist` string is kept (no album artist, track/disc number, year or genre yet).
6. **Supported extensions** come from one shared list, `backend/utils/audioFormats.js`, used by the scanner, the watcher and the stream handler so they can't drift apart.

### Audio engine

Audio is decoded and played **in the renderer** by Chromium's own media stack, not by JavaScript. The main process only supplies bytes.

**Streaming.** The `<audio>` element loads `echovault-audio://local/<encoded path>`. The main-process handler (`backend/utils/audioStream.js`, wired up in `main.js`) answers HTTP byte-range requests with real `206 Partial Content` responses, so seeking never re-reads the file from the start. It maps filesystem failures to `404`, `403` or `500` instead of throwing, and suffix ranges (`bytes=-N`) are handled per the HTTP spec.

**FLAC cover workaround.** Some FLAC files embed a picture block with an empty MIME type, which Chromium's demuxer refuses to open. For FLACs that carry a picture, the handler serves a virtual file: a rebuilt metadata header without the picture and padding blocks, followed by the original audio bytes untouched (`backend/utils/flacHeader.js`). Range offsets are remapped across the new header. Your files are never modified, and covers still work because the scanner extracted them separately.

**Signal chain** (`src/frontend/store/player.js`):

```
<audio> -> MediaElementSource -> normalization gain -> 10x peaking EQ -> master gain -> speakers
                             \-> AnalyserNode (side tap, measures loudness)
```

- **Volume:** a cubic taper (`v^3`) applied to the master gain, applied at startup and persisted.
- **Equalizer:** ten biquad peaking filters with presets and per-band override.
- **Normalization:** the analyser measures about 1.5 s of audio, one RMS-based gain is computed (target -18 dBFS, clamped to +/-12 dB), then held for the track. Boosts are capped so the loudest measured sample stays under full scale, and each track's gain is remembered for the session so a replay starts at its correct level. This is a per-track estimate, not true EBU R128 loudness.
- **Output device:** chosen with `AudioContext.setSinkId` and persisted. If the selected device disappears, the player falls back to the system default and says so. If the audio context is suspended or closed while playing, it is resumed or, failing that, playback is paused and the user is told, so the UI never shows a silent "playing" state.

**Covers** are served by the `echovault://` protocol. Adding `?w=<px>` returns a cached, downscaled JPEG (`backend/utils/coverThumb.js`, snapped to 64-512 px, cached in `userData/covers/thumbs`). The `cover:pixels` IPC feeds `store/dynamicColor.js`, which sets the `--album-*` colour variables.

**Playback state** lives in the `player` Pinia store: queue, current index, shuffle order, repeat mode, volume, EQ, progress (sampled every 200 ms) and the audio graph itself.

- **Race safety:** every `playTrack` call carries a request id, so a rapid skip or an interrupted `play()` can never toast a false error or skip a good track.
- **Failure handling:** a failure while loading or mid-playback checks whether the file still exists, logs the real `MediaError` code and message, shows a specific message (missing, damaged, corrupted, unreadable, unsupported), and advances to the next track.
- **Shuffle:** a Fisher-Yates order that starts at the current track. It self-heals if a view replaces the queue directly.
- **Stats:** a play only counts, and Last.fm "now playing" is only sent, for a track that actually started. Each repeat-one replay counts as a new play.

#### Native engine (experimental)

Settings > Audio > Playback engine switches between this web path and the **native engine**, a separate process (`echovault-engine`, its own repository) that decodes, equalises and outputs audio itself. The player store only talks to a `PlaybackBackend` (`src/frontend/audio/`): `WebAudioBackend` is everything described above, `EngineBackend` drives the engine. The choice is saved as `playbackEngine` in `localStorage`; the default is the web path.

- **Process:** `backend/main/engine.js` spawns the binary, does the `hello` handshake, matches replies by id, restarts after a crash (0.5 s, 1 s, 2 s, 4 s, 8 s; five failures in a row is final) and stops it on quit. `engineHandlers.js` exposes it to the renderer as `window.api.engine`, with an allow-list of playback commands, not a free-form pipe.
- **Download:** the binary is not bundled. `engineManifest.js` pins one engine release (version, URL, size and sha256 for each platform). `engineInstall.js` downloads it on first use into `userData/engine/<version>/`, checks the sha256 (a mismatch deletes the file), and removes older versions. To move to a new engine release, paste its `engine-manifest.json` into `engineManifest.js`.
- **Fallback:** if the engine cannot be installed or started, or gives up after repeated crashes, the player goes back to the web backend with a message, keeping the current track and position. For development, set `ECHOVAULT_ENGINE_PATH` to a local engine build before `npm start`: the app then uses that file as is, with no download and no checksum.
- **Differences today:** volume, EQ and normalization map onto engine commands (normalization uses ReplayGain tags, so untagged files play unchanged), and output devices are the engine's own list, remembered separately from the web ones. **Gapless:** with the native engine the player queues the track that plays next (`set_next`, following the queue, shuffle and repeat), and the engine joins the two with no gap; the standard player still loads each track when the last one ends. Loudness scanning and an output-info readout are not wired up yet.

**Loudness scan** (Settings > Audio > Loudness scan). The web player measures loudness as a song plays; the native engine instead reads ReplayGain tags, which most files do not have. The scan fills that gap: it asks the engine's `scan` command (EBU R128, about 480 times faster than real time) to measure the library and stores the result on each track, so normalization works on untagged files too. It is a button, not a background job, and it needs the native engine (the app downloads it first if it is missing, even if you play with the standard player).

- **Storage:** six nullable columns on `tracks` (`loudness_lufs`, `track_gain_db`, `track_peak`, `album_gain_db`, `album_peak`, `loudness_scanned_at`), added by `LOUDNESS_COLUMNS` in `db/migrations.js`. `loudness_scanned_at` set with empty numbers means the file has no measurable loudness (silent, too short, unreadable) and is not tried again. Peaks are linear, gains are in dB against the ReplayGain reference.
- **Albums:** tracks of one album in one folder are sent to the engine in a single `scan`, so the album gain is measured over the whole album, not averaged. A group is rescanned in full when any of its tracks is new; files without an album tag are measured alone.
- **Job:** `loudnessScan.js` runs one scan at a time, saves each file as it is measured (a stop or crash keeps the work), and reports progress. The engine cannot cancel a scan in progress, so Stop takes effect after the album being measured.
- **Engine sharing:** `engineLease.js` lets playback and the scan hold the same engine process; it stops only when the last one lets go. Leaving the native player mid-scan does not kill the scan, and a scan that ends while native playback is on does not stop playback.
- **Use:** with the native engine, `load` and `set_next` send the stored values as `replay_gain`, which the engine uses in place of any tag of the same name. The values are sent whether or not normalization is on, so switching it on mid-song works. Files that were never measured play unchanged.
- **Limits:** changing a file's audio does not invalidate its stored values (use Clear results, then scan again); new tracks are picked up the next time you press the button; the web player ignores the stored values.

#### Format support

On the web path, decoding is Chromium's built-in ffmpeg, so support is whatever that build ships (the native engine also plays ALAC, AIFF and WavPack):

| Plays and seeks | Notes |
| --- | --- |
| FLAC, WAV, MP3, AAC (`.m4a` and raw `.aac`), Ogg Vorbis, Opus | Verified against generated files in Electron 38 |
| **ALAC** (in `.m4a`) | **Not decodable** by Chromium's ffmpeg. The file imports but fails with an "unsupported format" message. Supporting it would need a bundled decoder |

### Lyrics

`tracks:get-lyrics` looks in order: a sidecar `<name>.lrc` next to the audio file, lyrics embedded in the tags (plain or timestamped), then an online lookup on LRCLIB (can be switched off in settings; misses are remembered for the session). A successful online result is saved as a `.lrc` file beside the track so it works offline next time.

### AI audio enhancement

Enhances an MP3 into FLAC with an ONNX model run by an **external frozen inference binary**; nothing is bundled in the installer.

- `enhancer-manifest.json` pins the model, config and per-platform binary: a release `baseUrl`, plus `sha256` and byte size for each file.
- `main/downloader.js` downloads them on first use into `userData/enhancer/`, following redirects, retrying transient failures, verifying checksums and marking the binary executable on Unix.
- `main/enhance.js` spawns the binary and speaks a small stdout/stderr contract: `PROGRESS <0-100>` and `DONE <path>` on stdout, `ERROR <CODE> <message>` on stderr, exit code 0 on success. Progress and results are pushed to the renderer over `enhance:*` events.
- The enhanced FLAC is scanned and inserted as a new track named `"<title> (Enhanced)"` with `isEnhanced` set.
- `main/enhanceQueue.js` is the main-process batch queue (up to 4 concurrent jobs, cancel/retry, reserved output paths, temp-file output moved into place on success). `main/enhanceIntake.js` validates dropped files and folders, `main/enhanceOutput.js` resolves and creates the output folder, and `src/shared/enhanceEligibility.js` is the single rule the UI and backend share for which tracks can be enhanced. `platformKey()` returns `null` when the manifest has no binary for the OS and CPU.
- The model and binary are built in `onnx/` and released by the `Build Audio Enhancer` workflow.

### Apple Music (Linux & WSL2)

Apple Music is an optional source of tracks, played through the same player bar, queue and EQ as local files. It is only available on **Linux x86_64** and **Windows x86_64 with WSL2**; the helper needs glibc 2.38 or newer (Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch, WSL2). Anywhere else the settings card says why it is unavailable.

**Why a helper.** Apple's lossless and Hi-Res streams are FairPlay-protected. The design (derived from [Lyra](https://github.com/vekhyat/lyra); full write-up in [`docs/superpowers/specs/2026-12-20-apple-music-design.md`](superpowers/specs/2026-12-20-apple-music-design.md)) runs Apple's Android FairPlay libraries through `libhybris-core.so` in a separate Rust process, `echovault-apple-helper` (`apple-helper/`, a Cargo workspace: `ev-apple-core`, `ev-apple-fairplay`, `ev-apple-stream`, `helper`). The helper speaks JSON lines on stdin/stdout (`protocol_version: 1`); its logs go to stderr with secrets redacted.

**Main-process modules** (`src/backend/main/`):

| Module | Does |
| --- | --- |
| `apple.js` | IPC for the `apple:*` channels: runtime check and install, sign-in, 2FA code, sign-out, quality preference, catalog (home, search, album, playlist, artist, library, radio, lyrics, favourites) |
| `appleSidecar.js` | Spawns and supervises the helper |
| `appleClient.js` | Catalog and account calls |
| `appleStream.js` | Serves decrypted audio to the player as `echovault-audio://apple/<id>` |
| `appleDownloader.js` | Support detection (Linux, or Windows with a WSL2 distro), runtime check, and the verified library download |

**FairPlay libraries.** `apple-fairplay-manifest.json` pins 22 library files by SHA-256 (from a commit-pinned upstream) plus three small stub libraries that ship with the app. The download runs four files at a time, verifies each hash, and reports progress to Settings. On Linux the libraries go to `$XDG_CONFIG_HOME/echovault/apple/fairplay/rootfs/system/lib64` (usually `~/.config/echovault/...`, lowercase, because the helper looks there). On Windows the same files are fetched inside the WSL2 distro under `$HOME/.config/echovault/apple/fairplay/`. Deleting that folder returns the app to the "download" state.

**Sign-in and session.** Credentials go to the helper only for sign-in; the app keeps the media-user token and storefront, encrypted with Electron `safeStorage` when the OS offers it. The helper keeps its device identity and session in `.../apple/fairplay/files`. Signing out clears the account session; "forget this device" also clears the device identity.

**Playback.** Apple streams cannot be repositioned in place, so a seek reopens the stream at the new offset (rapid seeks are coalesced) and the player shows its loading state until audio resumes. Apple tracks always play through the web player: with the native engine selected, the player routes an Apple track through the web backend for that track only, without changing your saved engine choice.

### Last.fm, updates, tray and profile

- **Last.fm** (`main/lastfm.js`, `utils/lastfmClient.js`): the session is stored encrypted with Electron `safeStorage` in `userData/lastfm-auth.json`. Now-playing is sent when a track starts, and a scrobble is sent after half the track or 4 minutes (tracks over 30 s only). Scrobbles that fail are queued in `lastfm-queue.json` and flushed later.
- **Updates** (`main/update.js`, `updateCheck.js`): shortly after startup the app checks the latest GitHub release and shows an in-app banner. It opens the release page rather than installing silently.
- **Tray** (`main/tray.js`): the tray menu sends playback commands to the renderer (`tray:control`); the renderer reports what is playing back through `tray:update`.
- **Mini player:** not a separate window. The main window is resized and locked to 350 x 500 and the renderer shows the compact layout; leaving mini mode restores the normal window size and limits.
- **Profile** (`main/profile.js`): a single-row profile; avatars are copied into `userData/avatar/` and served through the `echovault://` protocol.

### Frontend

- **Routing** (`src/frontend/router`): Home `/`, All songs `/songs`, Artists `/artists[/:id]`, Library `/library[/album/:name]`, Enhance Studio `/enhance`, Media management `/media`, Playlists `/playlists[/:id]`, Search `/search`, Settings `/settings`.
- **State** (`src/frontend/store`, Pinia):

| Store | Owns |
| --- | --- |
| `player` | Queue, playback, audio graph, EQ, volume, normalization, output device |
| `search` | Search query and results |
| `playlists` | Playlist list and membership |
| `enhance`, `enhanceQueue` | Per-track enhancement progress and the Enhance Studio batch queue |
| `layout` | Which right panel is open (now playing, queue, lyrics) |
| `dynamicColor` | Palette from the playing cover, drives the Album theme |
| `playlistPicker` | The app-wide add-to-playlist dialog |
| `motion` | Reduced-motion preference |
| `libraryScan` | Add-folder / rescan progress |
| `lastfm` | Last.fm connection state |
| `profile` | Username and avatar |
| `theme`, `accent` | Theme (see `utils/themes.js`) and the 8 accent colors |
| `shortcuts` | Customizable keyboard shortcuts |
| `update` | Update banner state |

- **Components:** views and panels in `components/` (player bar, queue, equalizer, immersive mode, lyrics, mini player), settings pages in `components/settings/`, small shared controls in `components/ui/`.
- **i18n:** `vue-i18n` with `src/locales/en.json` and `ja.json`. Every user-facing string needs a key in both files.
- **Utilities** (`frontend/utils`): playback error wording, EQ presets, cover-colour sampling, track sorting, key-combo parsing, formatting helpers.

### Where data lives

Everything is under Electron's `userData` directory (for example `%APPDATA%\EchoVault` on Windows):

| Path | Contents |
| --- | --- |
| `sonicbox.db` | The library database |
| `covers/` | Extracted cover art |
| `avatar/` | Profile avatar |
| `enhancer/` | Downloaded enhancement model, config and binary |
| `engine/<version>/` | Downloaded native audio engine binary |
| `apple/` | Apple Music account state (`apple-auth.json`, `devtoken.json`) and cached covers |
| `~/.config/echovault/apple/fairplay/` | Not under `userData`: the Apple helper's FairPlay libraries (`rootfs/`) and session (`files/`), shared with the helper process |
| `lastfm-auth.json`, `lastfm-queue.json` | Encrypted Last.fm session and the retry queue |

Preferences such as volume, theme, output device, EQ and normalization are kept in the renderer's `localStorage`. Your music files are only ever read, with two exceptions: online lyrics are saved as a `.lrc` beside the track, and AI enhancement writes its FLAC output.

### Build and packaging

- **Three Vite configs** orchestrated by the Electron Forge Vite plugin (`forge.config.js`): `vite.main.config.mjs`, `vite.preload.config.mjs`, `vite.renderer.config.mjs`.
- **`closeBundle` copy step:** `vite.main.config.mjs` copies `schema.sql`, `app-icon.png` and `enhancer-manifest.json` into `.vite/build/`, where they are resolved at runtime. Renaming or moving those files without updating the hook breaks the packaged app.
- **Native module:** `better-sqlite3` is a Rollup external, rebuilt against Electron's ABI on install, and unpacked from the asar archive.
- **CSP:** the renderer's Content-Security-Policy is set in `vite.main.config.mjs`; new external origins or schemes for media or images must be allowed there.
- **Makers:** Squirrel (Windows `.exe`), DMG (macOS), deb and AppImage (Linux). Electron Fuses harden the packaged binary.

### Testing and CI

- **Unit and component tests:** Vitest with two projects: `backend` (Node) and `frontend` (jsdom, with `window.api` mocked). Web Audio and `<audio>` are mocked for the player store (`player.audio-mocks.js`).
- **End-to-end:** Playwright is configured (`playwright.config.js`, `npm run test:e2e`), but `e2e/` has no specs yet.
- **Workflows** (`.github/workflows`):

| Workflow | Trigger | Does |
| --- | --- | --- |
| `test.yml` | Push/PR to `main` (skipped for changes under `docs/` only) | Installs, rebuilds `better-sqlite3` for Node, runs tests with coverage |
| `release.yml` | `v*.*.*` tags | Builds the Apple helper (checked against a glibc ceiling), then builds and creates a draft release for Windows, macOS and Linux |
| `changelog.yml` | A release is published or edited | Regenerates the site changelog |
| `linux-build.yml` | `release/**` branches | Linux build check |
| `build-enhancer.yml` | `enhancer-v*` tags | Freezes the enhancer with PyInstaller, self-tests it, publishes it with the model |

### Conventions

- ESM throughout `src/`, except `forge.config.js` (CommonJS).
- Releases are tag-driven (`v<version>`); the steps, and the proposed improvements, are in [`docs/superpowers/specs/2026-12-21-hotfix-release-process-design.md`](superpowers/specs/2026-12-21-hotfix-release-process-design.md).
- Logging with `electron-log`, tagged `"<module> :: <message>"`, no `console.log` in new code. The preload log bridge forwards a single argument, so build the message as one string.
- New behaviour comes with tests; bug fixes start with a failing test.
- `openspec/` holds spec-driven change proposals and `SPEC.md` is the project spec.

---

## Roadmap

EchoVault aims to be a serious audiophile player. Playback runs through Chromium's media stack and Web Audio, which is why the gaps below exist. Compared with [foobar2000](https://www.foobar2000.org/), the main ones are:

| Area | Today | Next |
| --- | --- | --- |
| Formats | FLAC, WAV, MP3, AAC, Vorbis, Opus; native engine: ALAC, DSD (DoP) | AIFF, APE, WavPack, WMA, CUE sheets |
| Gapless / crossfade | Gapless: native engine only | Crossfade is next |
| Loudness | Per-track RMS estimate; native engine: ReplayGain tags and a library scan (EBU R128) | Automatic scanning of new tracks |
| Output | Shared system mixer; native engine: exclusive and bit-perfect | ASIO |
| DSP | 10-band EQ | Resampler, parametric EQ, crossfeed, convolution |
| Tagging | Read-only | Tag editor, album artist, track/disc, year, genre |
| Library | Folder scan, depth 3 | Unlimited depth, background scan, smart playlists, duplicate cleanup |
| Analysis | Native engine: spectrum and waveform | DR meter, ABX test, audio integrity check |
| Integration | Last.fm; Apple Music on Linux and Windows (WSL2), searched together with local files; media keys (standard player) | Apple Music on macOS, media keys with the native engine, remote control API, Discord presence, CD ripping/conversion |

Decoding and output are the parts that need a native audio engine; everything else on this list can be built in the current stack.
