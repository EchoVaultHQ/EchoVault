# EchoVault

[![License](https://img.shields.io/github/license/ACS-lessgo/EchoVault)](LICENSE)
[![Release](https://img.shields.io/github/v/release/ACS-lessgo/EchoVault)](https://github.com/ACS-lessgo/EchoVault/releases)
[![Downloads](https://img.shields.io/github/downloads/ACS-lessgo/EchoVault/total)](https://github.com/ACS-lessgo/EchoVault/releases)
[![Stars](https://img.shields.io/github/stars/ACS-lessgo/EchoVault)](https://github.com/ACS-lessgo/EchoVault)

A modern, high-fidelity music player built with **Electron**, **Vite**, and **Vue**.
EchoVault is designed to provide a clean, responsive interface and rich playback features for local lossless audio collections.

## Related Projects

- **EchoVault CLI** — Official command-line interface for EchoVault.

---

## Table of Contents

1. [Overview](#overview)
2. [Features](#features)
3. [Screenshots](#screenshots)
4. [Architecture](#architecture)
   - [Roadmap](#roadmap)
5. [Installation (Development)](#installation-development)
6. [Available Commands](#available-commands)
7. [Testing](#testing)
8. [Build & Distribution](#build--distribution)
9. [Project Structure](#project-structure)
10. [Contribute](#fork-this-repository)

---

## Overview

EchoVault is a desktop music player for lossless audio (FLAC/WAV) and everyday formats (MP3/M4A-AAC/OGG/Opus), built on Electron + Vite + Vue 3. Apple Lossless (ALAC) files import but cannot be played yet (see [Format support](#format-support)).

Everything runs on your machine. The library is a local SQLite database built by scanning your folders, audio is streamed straight from disk to the browser engine's own decoder, and the only network calls are the ones you opt into (synced-lyrics lookup, Last.fm, update check, the one-time downloads of the AI enhancer and the native audio engine, and, on Linux and Windows with WSL2, Apple Music streaming if you sign in).

---

## Features

### Playback & Audio Engine

- FLAC, WAV, MP3, M4A (AAC), AAC, OGG, Opus. ALAC and other formats are not playable yet (see [Format support](#format-support))
- Byte-range audio streaming with real seek support — no full-file decode before playback
- 10-band graphic equalizer with 9 presets (Flat, Bass/Treble Booster & Reducer, Vocal Booster, Rock, Pop, Jazz, Classical, Electronic, Acoustic) plus manual per-band override
- Adaptive loudness normalization (live RMS-based gain, peak-capped so it can't clip)
- Output device selection, persisted across restarts, with automatic fallback when a device is unplugged
- Playback at the output device's native sample rate
- Perceptual (cubic) volume taper, remembered between launches
- Experimental **native audio engine** (off by default, Settings > Audio): gapless playback, ReplayGain, ALAC and a separate-process decoder; see [Native engine](#native-engine-experimental)
- Not yet supported: crossfade, bit-perfect/exclusive output, APE/DSD, and on the standard player gapless, ReplayGain and ALAC (see the [Roadmap](#roadmap))

### AI Audio Enhancement

- **Enhance Studio** (`/enhance`, in the sidebar and the Ctrl+K menu): drag and drop MP3 files or folders, pick files, or choose tracks from your library, then press Start
- A real queue with cancel, retry, overall progress and ETA, running 1 to 4 tracks at once (lane picker)
- Finished tracks are written to a default `EchoVault Enhanced` folder in your Music folder (created for you, on Windows, macOS and Linux) or any folder you choose, and are added to the Enhanced playlist automatically
- Optionally add every finished track to one of your playlists, using a cover strip that also lets you create a new playlist on the spot
- A collapsible **Finished** list with Play, A/B compare against the original, add to playlist and show in folder
- A clear engine status card: one-time download size, live download progress, and "runs on your device, nothing is uploaded"
- One-click MP3 → FLAC upscaling from any track's context menu still works, and now goes through the same queue
- The Enhance action is disabled, with a reason, for tracks that can't benefit (FLAC/WAV/AIFF/M4A, already-enhanced tracks, or a track that is currently enhancing) instead of failing with an error toast
- Originals are never moved or modified
- Fixed: choosing Enhance on a lossless track used to show an error toast, and macOS builds would try to download and run the Linux enhancer binary. macOS now reports that enhancement isn't available yet instead

### Library

- Automatic recursive folder scanning
- Live folder watching — new/removed files are picked up automatically, no manual rescan
- Metadata + embedded cover art indexing, plus bit depth, sample rate and bitrate per track
- Cached, downscaled cover thumbnails and a colour palette sampled from the playing cover
- Duplicate-file detection by content hash
- Instant startup through local SQLite caching
- Listening stats: recently played, top played tracks & artists

### Now Playing / Immersive Mode

- Full-screen now-playing view with synced, scrolling lyrics
- Lyrics from a sidecar `.lrc` file, embedded tags, or an online lookup
- Like/unlike, shuffle, repeat, and queue controls built in

### Player Bar & Queue

- Floating glass player bar with a color tint sampled from the current cover art
- Quick-access equalizer, queue, immersive mode, and mini player toggles
- Resizable queue panel with per-track thumbnails and now-playing highlight

### Mini Player

- Compact fixed-size (350 × 500) layout of the main window for playback on the side
- System-tray menu with play/pause, next/previous, shuffle and volume controls

### Playlists

- Create, delete, and manage playlists
- Add or remove tracks from any song list

### Apple Music (Linux x86_64 and Windows x86_64 via WSL2)

- Optional: sign in with your Apple ID in Settings > Connectors > Apple Music (2FA supported) and browse and play your subscription's catalog next to your local files
- Lossless and Hi-Res streams, with a quality preference (Hi-Res, Lossless or AAC) in settings
- Home, search with suggestions, albums, playlists, artists, your library, radio, synced lyrics and favourites
- Runs through a separate helper process; Apple's FairPlay libraries (about 65 MB) are never bundled and are downloaded and checksum-verified from Settings on first use
- Not available on macOS yet, and it needs an active Apple Music subscription; see [Apple Music](#apple-music-linux--wsl2)

### Last.fm

- Connect your account and scrobble what you listen to; failed scrobbles are queued and retried

### Personalization

- Six themes (Obsidian, Paper, Amber, Midnight, OLED and Album, which follows the playing cover) with 8 accent colors
- English and Japanese interface
- Customizable keyboard shortcuts
- Local user profile with avatar
- First-run welcome tour
- Install the [EchoVault CLI](#related-projects) from Settings
- Only one running instance of the app at a time

### Platform Support

- Windows
- macOS
- Linux

#### macOS first launch

The macOS build is Apple Silicon only and is not yet signed or notarized by Apple, so macOS may say the app is "damaged" or from an unidentified developer the first time you open it. The app is fine; this is Gatekeeper reacting to an unsigned download.

1. Open `EchoVault.dmg` and drag **EchoVault** into **Applications**.
2. Right-click (or Control-click) EchoVault in Applications, choose **Open**, then click **Open** again.
3. If macOS still says it is damaged, run this once in Terminal and open the app again:

```bash
xattr -cr /Applications/EchoVault.app
```

If the app then closes right after opening, sign it locally and clear the flag again:

```bash
codesign --force --deep --sign - /Applications/EchoVault.app
xattr -cr /Applications/EchoVault.app
```

---

## Screenshots

<details>

#### Home Page

![Home](screenshots/home.png)

#### Library

![Library](screenshots/library.png)

#### Artists

![Artists](screenshots/artists.png)

#### Playlists

![Playlists](screenshots/playlists.png)

#### Enhance Studio

![Enhance Studio](screenshots/enhance.png)

![Enhance Studio queue](screenshots/enhance-queue.png)

#### Search

![Search](screenshots/search.png)

#### Media Management

![Media Management](screenshots/media.png)

#### Now Playing (Immersive Mode)

![Now Playing](screenshots/now-playing.png)

#### Synced Lyrics

![Lyrics](screenshots/lyrics.png)

#### Queue

![Queue](screenshots/queue.png)

#### Mini Player

![Mini Player](screenshots/mini-player.png)

#### Settings

![Settings](screenshots/settings.png)

</details>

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
- `main/enhanceQueue.js` is the main-process batch queue (up to 4 concurrent jobs, cancel/retry, reserved output paths, temp-file output moved into place on success). `main/enhanceIntake.js` validates dropped files and folders, `main/enhanceOutput.js` resolves and creates the output folder, and `src/shared/enhanceEligibility.js` is the single rule the UI and backend share for which tracks can be enhanced. `platformKey()` returns no binary on unsupported platforms such as macOS.
- The model and binary are built in `onnx/` and released by the `Build Audio Enhancer` workflow.

### Apple Music (Linux & WSL2)

Apple Music is an optional source of tracks, played through the same player bar, queue and EQ as local files. It is only available on **Linux x86_64** and **Windows x86_64 with WSL2**; the helper needs glibc 2.38 or newer (Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch, WSL2). Anywhere else the settings card says why it is unavailable.

**Why a helper.** Apple's lossless and Hi-Res streams are FairPlay-protected. The design (derived from [Lyra](https://github.com/vekhyat/lyra); full write-up in [`docs/superpowers/specs/2026-12-20-apple-music-design.md`](docs/superpowers/specs/2026-12-20-apple-music-design.md)) runs Apple's Android FairPlay libraries through `libhybris-core.so` in a separate Rust process, `echovault-apple-helper` (`apple-helper/`, a Cargo workspace: `ev-apple-core`, `ev-apple-fairplay`, `ev-apple-stream`, `helper`). The helper speaks JSON lines on stdin/stdout (`protocol_version: 1`); its logs go to stderr with secrets redacted.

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
- Releases are tag-driven (`v<version>`); the steps, and the proposed improvements, are in [`docs/superpowers/specs/2026-12-21-hotfix-release-process-design.md`](docs/superpowers/specs/2026-12-21-hotfix-release-process-design.md).
- Logging with `electron-log`, tagged `"<module> :: <message>"`, no `console.log` in new code. The preload log bridge forwards a single argument, so build the message as one string.
- New behaviour comes with tests; bug fixes start with a failing test.
- `openspec/` holds spec-driven change proposals and `SPEC.md` is the project spec.

---

## Roadmap

EchoVault aims to be a serious audiophile player. Playback runs through Chromium's media stack and Web Audio, which is why the gaps below exist. Compared with [foobar2000](https://www.foobar2000.org/), the main ones are:

| Area | Today | Next |
| --- | --- | --- |
| Formats | FLAC, WAV, MP3, AAC, Vorbis, Opus | ALAC, AIFF, APE, WavPack, DSD, WMA, CUE sheets |
| Gapless / crossfade | Gapless: native engine only | Crossfade is next |
| Loudness | Per-track RMS estimate; native engine: ReplayGain tags and a library scan (EBU R128) | Automatic scanning of new tracks |
| Output | Shared system mixer, resampled to the device rate | Exclusive/bit-perfect output (WASAPI, CoreAudio, ALSA) and ASIO |
| DSP | 10-band EQ | Resampler, parametric EQ, crossfeed, convolution |
| Tagging | Read-only | Tag editor, album artist, track/disc, year, genre |
| Library | Folder scan, depth 3 | Unlimited depth, background scan, smart playlists, duplicate cleanup |
| Analysis | None | Spectrum/waveform, DR meter, ABX test, audio integrity check |
| Integration | Last.fm; Apple Music on Linux and Windows (WSL2) | Apple Music on macOS, remote control API, Discord presence, CD ripping/conversion |

Decoding and output are the parts that need a native audio engine; everything else on this list can be built in the current stack.

---

## Installation (Development)

Follow these steps to clone the repository and set up your development environment.

### 1. Clone the repository

```bash
git clone https://github.com/ACS-lessgo/EchoVault.git
cd EchoVault
```

### 2. Install dependencies

Make sure you have Node.js **v24** installed (see `.nvmrc`), then run:

```bash
npm install
```

### 3. Start the development environment

This will start the Vite renderer and Electron main process:

```bash
npm run start
```

After the build completes, an Electron window should open automatically.

### Available Commands

```bash
npm run start         | Run EchoVault in development mode using Vite + Electron
npm run make          | Build and package the app for your current platform
npm run publish       | Package and publish to GitHub Releases (requires GITHUB_TOKEN)
npm run package       | Create a distributable package without publishing
npm test              | Run all unit and component tests once
npm run test:watch    | Run tests in watch mode
npm run test:coverage | Run tests with a coverage report
npm run test:e2e      | Run Playwright end-to-end tests (no specs yet)
```

`npm run lint` is currently a no-op.

## Testing

```bash
npm test
```

`better-sqlite3` is rebuilt against Electron on install, but Vitest runs under plain Node. If the database tests fail to load the native module, rebuild it for Node first:

```bash
npm rebuild better-sqlite3
```

## Build & Distribution

To create a packaged release version for your OS:

```bash
npm run make
```

Output builds are generated in:

```bash
out/make/
```

Typical build outputs:

- Windows: `.exe` installer
- macOS: `.dmg`
- Linux: `.AppImage` and `.deb`

If you want to publish directly to GitHub Releases:

```bash
export GITHUB_TOKEN=your_token_here
npm run publish
```

## Project Structure

```bash
EchoVault/
├── src/
│   ├── main.js                  # Electron main process: window, protocols, startup
│   ├── preload.js               # Renderer <-> main bridge (window.api.*)
│   ├── renderer.js              # Renderer entry: Vue app, router, Pinia, i18n
│   ├── logger.js                # electron-log setup
│   ├── locales/                 # en.json, ja.json
│   ├── frontend/
│   │   ├── App.vue
│   │   ├── router/              # Routes
│   │   ├── store/               # Pinia stores (player, search, theme, ...)
│   │   ├── components/          # Views, player bar, queue, equalizer, lyrics, ...
│   │   │   ├── settings/        # Settings pages
│   │   │   └── ui/              # Small shared controls
│   │   └── utils/               # Playback errors, EQ presets, sorting, formatting
│   ├── shared/                  # Code used by both processes (enhance eligibility)
│   └── backend/
│       ├── db/                  # schema.sql, queries.js, migrations.js, SQLite setup
│       ├── main/                # IPC handlers, scanner, watcher, enhance, lastfm, tray, updates
│       └── utils/               # Audio streaming, FLAC header rebuild, format list,
│                                #   Range parsing, LRC/LRCLIB, Last.fm client
│
├── apple-helper/                # Rust workspace for the Apple Music helper process (FairPlay, HLS streaming)
├── resources/                   # Packaged extras (Apple helper stubs and linker shims)
├── onnx/                        # Enhancement model export, inference script, PyInstaller spec
├── e2e/                         # Playwright tests (none yet)
├── docs/                        # Landing page and changelog (GitHub Pages); design specs in docs/superpowers/
├── openspec/                    # Spec-driven change proposals
├── .github/workflows/           # test, release, changelog, linux-build, build-enhancer
│
├── forge.config.js              # Electron Forge configuration
├── vite.main.config.mjs         # Vite configuration for main process
├── vite.preload.config.mjs      # Vite configuration for preload
├── vite.renderer.config.mjs     # Vite configuration for renderer
├── vitest.config.mjs            # Test projects (backend, frontend)
├── playwright.config.js         # End-to-end test configuration
├── enhancer-manifest.json       # Pinned AI enhancement model/binary manifest
├── apple-fairplay-manifest.json # Pinned Apple FairPlay library hashes (downloaded on first use)
├── package.json
├── CHANGELOG.md
└── README.md
```

## License

This project is licensed under the MIT License.

## Fork this repository

Create a feature branch:

```bash
git checkout -b feature/your-feature-name
```

Commit your changes:

```bash
git commit -m "Added new feature: your description"
```

Push the branch and open a Pull Request :)
