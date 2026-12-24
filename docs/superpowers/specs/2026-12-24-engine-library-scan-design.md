# Library scanning in the bundled audio engine: design

## Why

A ~10 GB library is slow to import and slow on every launch and rescan. Scanning runs on the main process, reads and parses one file at a time, and only looks three folders deep.

## Goals

- First import is much faster; launch and rescan of an unchanged library only stat files.
- The app stays responsive while scanning.
- No folder depth limit.
- The engine ships inside every installer (Windows x64, macOS arm64, Linux x64). Users never download or install it.

## Non-goals

- Changing the default player. Chromium playback stays the default; the native engine stays a setting.
- Moving the engine repository into this one.
- Moving the database into Rust.
- Replacing chokidar.
- Lazy or partial content hashing.
- Re-reading tags or re-naming covers for files already imported.

## Anti-goals

- Losing tracks, likes, play counts or playlist entries because a scan failed, was cancelled or could not read a directory.

## Approaches

1. **`library_scan` command in the existing engine (chosen).** No new crate and no Rust build in app CI. Needs an engine release for each scanner change.
2. **New `scan-helper/` crate in this repository.** One-repository changes, but adds a second Rust binary and a three-OS build to CI.
3. **Node worker thread.** Stops the freezes with no Rust, but keeps the JavaScript hashing and parsing cost.

## Design

- `EchoVaultHQ/Echovault-Engine` gains `library_scan`: parallel walk, hash and tag reading (Symphonia), streamed as events. JavaScript keeps all database writes.
- A scan runs in its own engine process, separate from playback. Cancelling kills that process.
- A file whose size and modification time match the database is reported as unchanged and is not opened.
- Changed or new files are SHA-256 hashed (same value as today). If the engine cannot read the tags or the duration (for example DSD), JavaScript parses that one file with `music-metadata`.
- Packaging downloads the pinned engine release, checks its sha256 and puts it in `resources/engine/`. The in-app download is removed.
- The list in Settings shows only top-level folders; subfolder rows stay in the database, with counts rolled up.
- On launch the watcher no longer replays every file (`ignoreInitial: true`); a background scan picks up changes made while the app was closed.
- A new subfolder created while the app runs is registered by the watcher.

## Constraint

Engine `v0.1.0-alpha.4` has no macOS binary. The engine moves to beta with `v0.1.0-beta.1`. If its macOS build fails, Windows and Linux still ship; that app release has no macOS installer, and the update check does not offer it to macOS users.

Apps already installed on macOS predate that check. They may announce such a release, but there is no installer to download.

## Calls made without asking (change any of these)

- No JavaScript fallback scanner. On machines with no engine build, `ECHOVAULT_ENGINE_PATH` is required.
- New covers are named by content hash, which also closes the roadmap item about two files with the same name sharing one cover.
- Hashing uses at most 4 threads by default so hard disks are not thrashed; `ECHOVAULT_SCAN_THREADS` overrides it.
- Previously downloaded engines in the user-data folder are deleted.
