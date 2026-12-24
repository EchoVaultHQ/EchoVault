# Engine Library Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bundle the audio engine with the app and use it to scan libraries of any depth quickly, without freezing the app.

**Architecture:** A new engine command, `library_scan`, walks, hashes and reads tags in parallel and streams events. The app runs it in a separate engine process and applies results to SQLite with the existing dedupe rules, in batched transactions.

**Tech Stack:** Rust (engine repo: `walkdir`, `sha2`, Symphonia 0.6, `std::thread`), Node 24, better-sqlite3, vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-engine-library-scan-design.md`

**Repos and branches:**
- `ENGINE` = `../Echovault-Engine`, branch `feat/library-scan` (Tasks 1-4)
- `APP` = this repository, branch `feat/engine-library-scan`, renamed from `feat/rust-scan-helper` (Tasks 5-10)

## Global Constraints

- Platforms: Windows x64, macOS arm64, Linux x64.
- A failed macOS engine build never blocks Windows or Linux. That release has no macOS installer, and macOS users are not offered it.
- Chromium playback stays the default player.
- `content_hash` stays the lowercase hex SHA-256 of the whole file.
- The database is written only by JavaScript.
- The protocol change is additive: `PROTOCOL_VERSION` stays 1. Engine version becomes `0.1.0-beta.1`.
- Logging in the app through `electron-log`, `"<module> :: <message>"`; no `console.log`. Engine logs go to stderr.
- ESM in `src/`; `forge.config.js` stays CommonJS.
- No new npm dependencies. No Rust build in app CI.
- Backend tests: `npm rebuild better-sqlite3` first; rebuild for Electron afterwards (`npx electron-rebuild -f -w better-sqlite3`).
- While developing the app, point `ECHOVAULT_ENGINE_PATH` at `../Echovault-Engine/target/release/echovault-engine`.

## Protocol (shared by Tasks 2-7)

Request:

```json
{"id":1,"cmd":"library_scan","roots":["/music"],"extensions":[".flac",".mp3"],"cover_dir":"/data/covers",
 "known":[{"path":"/music/a.flac","size":123,"mtime_ms":1700000000000}]}
```

`known` holds every path in the database under the roots. `size: null` means "process again". `mtime_ms: null` matches any time.

Events:

```json
{"event":"library_total","id":1,"total":2}
{"event":"library_dir","id":1,"path":"/music"}
{"event":"library_file","id":1,"path":"/music/a.flac","dir":"/music","size":123,"mtime_ms":1700000000000,"unchanged":true}
{"event":"library_file","id":1,"path":"/music/b.flac","dir":"/music","size":9,"mtime_ms":1700000000000,"unchanged":false,"hash":"<sha256>",
 "tags":{"title":null,"artist":null,"album":null,"duration":1.0,"bit_depth":16,"sample_rate":44100,"bitrate":0,"cover":null}}
{"event":"library_error","id":1,"path":"/music/locked","message":"permission denied"}
{"event":"library_done","id":1}
```

A scan without `library_done` is a failed scan. All `library_dir` and walk `library_error` events come before the first `library_file`; files are in sorted path order.

## Review Focus

- A directory that cannot be read: its tracks must survive the scan.
- An engine that crashes or is cancelled midway: nothing is deleted.
- A library imported by the old scanner (no stored mtime): first launch must not re-hash it, and must not change likes, play counts or playlists.
- An MP3 whose duration Symphonia cannot tell: it must not be stored with duration 0.
- A file added by the watcher while a scan is running: the scan must not delete it.

---

### Task 1 (ENGINE): macOS release build

**Files:**
- Modify: `.github/workflows/release.yml`, `.github/workflows/ci.yml` as the cause requires

The `aarch64-apple-darwin` job of run `51124037655` (tag `v0.1.0-alpha.4`) was cancelled, so `publish` was skipped.

- [ ] **Step 1:** Find the cause in the run and job logs (superpowers:systematic-debugging).
- [ ] **Step 2:** Fix it and add `workflow_dispatch` to `release.yml` so the build can run without a tag; `publish` runs only for tags. Give the macOS job `timeout-minutes: 15`, and let `publish` run when the Linux and Windows builds succeed even if macOS fails (the manifest then has no `darwin-arm64`).
- [ ] **Step 3:** Run it. Expected: all three build jobs succeed.
- [ ] **Step 4:** Commit `fix(ci): build the engine on macOS again`.

### Task 2 (ENGINE): `library_scan` walk and unchanged detection

**Files:**
- Create: `crates/engine-core/src/library.rs`
- Modify: `crates/engine-protocol/src/lib.rs`, `crates/engine-core/src/lib.rs`, `crates/engine-core/Cargo.toml`, `docs/PROTOCOL.md`
- Test: tests in `library.rs` and `engine-protocol/src/lib.rs`

**Interfaces:**
- Produces: `Command::LibraryScan { roots: Vec<String>, extensions: Vec<String>, cover_dir: String, known: Vec<Known> }`; `Event::LibraryTotal | LibraryDir | LibraryFile | LibraryError | LibraryDone` as in the protocol; `library::run(req, emit: &mut dyn FnMut(Event), cancel: &AtomicBool)`. It runs on its own thread and stops when `cancel` is set.

- [ ] **Step 1: Write failing tests** (temp dirs):
  - `finds_files_at_depth_six`: `a/b/c/d/e/f/x.flac` appears; `total == 1`.
  - `ignores_other_extensions_unless_known`: `notes.txt` is absent; `old.dsf` listed in `known` is present. Extension match ignores case.
  - `marks_unchanged`: matching size and mtime, and matching size with `mtime_ms: null`, give `unchanged: true` with no `hash`; `size: null` or a different mtime gives `false`.
  - `reports_unreadable_dir` (unix only): a `chmod 000` subfolder gives `library_error` with its path, and `library_done` still arrives.
  - `survives_symlink_loop` (unix only): with a link back to the root, each file appears once.
  - `library_scan_request_round_trips` in the protocol crate.
- [ ] **Step 2:** `cargo test --workspace` — expect FAIL.
- [ ] **Step 3: Implement** with `walkdir` and `follow_links(true)`; do not report loop errors. Skip non-UTF-8 names with a stderr log.
- [ ] **Step 4:** `cargo test --workspace` — expect PASS.
- [ ] **Step 5:** Commit `feat(engine): library_scan walk`.

### Task 3 (ENGINE): hash, tags and covers, in parallel

**Files:**
- Modify: `crates/engine-core/src/library.rs`, `crates/engine-core/Cargo.toml`
- Test: tests in `library.rs`, fixtures (tiny FLAC with title, artist, album and cover; tiny MP3; generated with `ffmpeg`)

**Interfaces:**
- Produces: `hash` and `tags` as in the protocol. `tags.cover` is `<cover_dir>/<hash>.jpg` or null. `tags` is null when Symphonia cannot read the file or cannot tell its duration; `hash` is still sent.

- [ ] **Step 1: Write failing tests:**
  - `hash_is_sha256_of_file`: equals a known digest.
  - `reads_tags_and_writes_cover`: fixture values; the cover file holds the embedded bytes.
  - `mislabelled_file_parses_by_content`: the MP3 fixture renamed `.m4a` still has tags.
  - `unreadable_tags_are_null`: a garbage `.flac` gives `tags: null` and a `hash`.
  - `unknown_duration_gives_null_tags`.
  - `output_is_sorted`: 50 files arrive in path order.
- [ ] **Step 2:** `cargo test --workspace` — expect FAIL.
- [ ] **Step 3: Implement.** Process sorted paths in chunks of 64 across scoped threads; emit each chunk in order. Threads: `ECHOVAULT_SCAN_THREADS`, else `min(4, cores)`. Hash by streaming.
- [ ] **Step 4:** `cargo test --workspace` — expect PASS.
- [ ] **Step 5:** Commit `feat(engine): library_scan hashing and tags`.

### Task 4 (ENGINE): release `0.1.0-beta.1`

**Files:**
- Modify: `Cargo.toml` (version), `THIRD_PARTY_LICENSES.md`

- [ ] **Step 1:** Open the engine PR, merge after CI passes, tag `v0.1.0-beta.1`.
- [ ] **Step 2:** The release is created as a draft. **The user publishes it.**
- [ ] **Step 3:** Confirm the release has the Linux and Windows binaries, the macOS one if its build passed, and `engine-manifest.json`.

Merging, tagging and publishing happen only when the user says so. Tasks 5-9 can proceed with a local engine build meanwhile.

### Task 5 (APP): bundle the engine, remove the download

**Files:**
- Create: `scripts/fetch-engine.mjs`
- Modify: `src/backend/main/engineManifest.js`, `engineInstall.js`, `engine.js` (`resolveEnginePath`), `engineHandlers.js`, `loudnessHandlers.js`, `src/preload.js`, `src/frontend/store/loudness.js`, `src/frontend/store/player.js` (~line 1135), `forge.config.js`, `package.json` (`prestart`), `.gitignore` (`resources/engine/`), `src/locales/en.json`, `ja.json`
- Test: `engineInstall.test.js`, `engine.test.js`, `engineHandlers.test.js`, `loudnessHandlers.test.js`, affected store tests

**Interfaces:**
- Produces:
  - `bundledEnginePath({ env, resourcesPath, appPath, platform, exists }): string | null` — `ECHOVAULT_ENGINE_PATH`, then `<resources>/engine/`, then `<appPath>/resources/engine/`; `.exe` on `win32`.
  - `engineStatus()` keeps its shape; `installed` means the bundled file exists.
  - `installEngine`, the `engine:install` channel and `engine.install` / `onInstallProgress` in preload are removed.

- [ ] **Step 1: Write failing tests:** resolver order and `.exe`; status with and without the file; the fetch script rejects a checksum mismatch and leaves no file; turning on the native engine or a loudness scan makes no download.
- [ ] **Step 2:** `npx vitest run` — expect FAIL.
- [ ] **Step 3: Implement.** `fetch-engine.mjs <platform> <arch>` reads `ENGINE_MANIFEST`, skips a file whose sha256 already matches, and writes `resources/engine/echovault-engine[.exe]` (mode 755). Call it from `prestart` and a forge `prePackage` hook. Add `./resources/engine` to `extraResource` on every OS; the file says not to touch `packagerConfig`, and this edit is required. On startup delete `<userData>/engine/`. Remove strings that only the download used.
- [ ] **Step 4:** `npx vitest run` — expect PASS.
- [ ] **Step 5:** Commit `feat(engine): ship the engine inside the app`.

Do not merge until `engineManifest.js` pins beta.1 (Task 10). With no `darwin-arm64` entry, `fetch-engine.mjs` must fail, so the macOS release job produces no installer.

### Task 6 (APP): scan client

**Files:**
- Create: `src/backend/main/engineScan.js`, `engineScan.test.js`

**Interfaces:**
- Consumes: `bundledEnginePath` (Task 5).
- Produces: `runLibraryScan({ roots, extensions, coverDir, known }, { onMessage, signal, binaryPath, spawn }): Promise<void>` — spawns its own engine; `onMessage` receives `{ type: "total"|"dir"|"file"|"error", ... }` with camelCase fields, may be async and is awaited in order; rejects on spawn failure, an `error` reply (engine too old), non-zero exit, abort, or missing `library_done`.

- [ ] **Step 1: Write failing tests** with a fake `spawn`: lines split across chunks (including inside a multi-byte character) arrive whole; async `onMessage` calls do not overlap; missing done, error reply and abort reject; abort kills the child.
- [ ] **Step 2:** `npx vitest run --project backend engineScan` — expect FAIL.
- [ ] **Step 3: Implement** with `readline` over `child.stdout` and `for await`. Send `shutdown` after `library_done`.
- [ ] **Step 4:** same command — expect PASS.
- [ ] **Step 5:** Commit `feat(library): add engine scan client`.

### Task 7 (APP): scanner uses the engine

**Files:**
- Modify: `src/backend/main/scanner.js`, `library.js` (`runScan`), `watcher.js`, `trackDedupe.js` (comment), `src/backend/db/index.js`, `migrations.js`, `queries.js`
- Test: `scanner.test.js`, `library.test.js`, `library.scan.test.js`, `migrations.test.js`

**Interfaces:**
- Consumes: `runLibraryScan` (Task 6).
- Produces:
  - `syncRoots(db, roots: string[], { onTotal(total), onFile({ filePath }), signal } = {}): Promise<void>`
  - `scanFolder(db, folderPath, onFile)` — unchanged signature, calls `syncRoots` (used by `enhanceOutput.js`).
  - `extractMetadata(filePath, coverName = path.basename(filePath))`; the watcher passes the hash.
  - Column `file_mtime INTEGER` on `tracks` and `track_locations`.
  - `countAudioFiles` is removed.

- [ ] **Step 1: Write failing tests** (mock `engineScan.js`):
  - a new file inserts track, artist, audio columns, mtime, and a `folders` row for its `dir`;
  - two paths with one hash give one track and one location;
  - `unchanged` with NULL `file_mtime` backfills it and changes nothing else;
  - changed content updates tags and keeps `noOfPlays` and `isLiked`;
  - `tags: null` falls back to `parseAudioFile`; if that throws, the file is skipped;
  - a database path not reported and gone from disk is removed (or promoted);
  - a database path not reported but still on disk is kept;
  - tracks under an `error` path are kept;
  - a rejected or aborted scan deletes nothing;
  - `runScan` reports the engine's total, cancel aborts the signal, and the result has `canceled: true`.
- [ ] **Step 2:** `npx vitest run --project backend` — expect FAIL.
- [ ] **Step 3: Implement.** Keep the per-file decision logic now in `readTracksFromFoldersAndSetInDB`, taking hash and tags from the message. Buffer 100 messages, apply them in one `db.transaction` inside `serialized()`, then `await setImmediate`. The apply step must be synchronous, so do the `tags: null` fallback parse before the transaction. `known.size` is null for rows with no hash or NULL `sampleRate`. Delete only after the scan resolves, and only paths that fail `fs.existsSync`. Delete the JavaScript walk.
- [ ] **Step 4:** same command — expect PASS.
- [ ] **Step 5:** Commit `feat(library)!: scan through the engine at any depth`.

### Task 8 (APP): Settings shows top-level folders

**Files:**
- Modify: `src/backend/main/library.js`
- Test: `src/backend/main/library.test.js`

**Interfaces:**
- Produces: `rootFolders(paths: string[]): string[]` (paths not inside another, using `relation`). `getFolders` returns one entry per root with `trackCount`, `totalSize`, `losslessCount`, `lossyCount`, `alacCount` and `loudnessScanned` summed over its subfolders.

- [ ] **Step 1: Write failing tests:** nested rows collapse with summed counts; `/music/FLAC` and `/music/FLAC-songs` stay separate; `removeFolder(root)` removes all descendant rows and their tracks; removal impact counts descendants; `rescanLibrary` passes only roots to `syncRoots`; a subfolder deleted from disk loses its row and tracks on rescan, while an unreachable root keeps everything.
- [ ] **Step 2:** `npx vitest run --project backend library` — expect FAIL.
- [ ] **Step 3: Implement.** Aggregate in JavaScript; no schema change. `runScan` calls `syncRoots` once with all reachable roots. `syncRoots` drops `folders` rows that no longer exist on disk and hold no tracks.
- [ ] **Step 4:** same command — expect PASS.
- [ ] **Step 5:** Commit `feat(library): roll subfolders up into their top folder`.

### Task 9 (APP): fast launch and live subfolders

**Files:**
- Modify: `src/backend/main/watcher.js`, `src/main.js:272-276`
- Test: `src/backend/main/watcher.test.js`, `src/main.test.js`

**Interfaces:**
- Consumes: `rootFolders`, `syncRoots`, `folderHealth`.

- [ ] **Step 1: Write failing tests:** chokidar starts with `ignoreInitial: true`; `add` for a file in an unregistered subfolder of a root registers the folder and inserts the track; launch calls `syncRoots` with reachable roots only, without blocking window startup, then `mergeMetadataDuplicates`; a rejected scan is logged and does not crash.
- [ ] **Step 2:** `npx vitest run --project backend watcher main` — expect FAIL.
- [ ] **Step 3: Implement.** The startup scan sends no progress events.
- [ ] **Step 4:** same command — expect PASS.
- [ ] **Step 5:** Commit `perf(library): sync in the background on launch`.

### Task 10 (APP): do not offer macOS an update it cannot install

**Files:**
- Modify: `src/backend/main/updateCheck.js`
- Test: `src/backend/main/updateCheck.test.js`

**Interfaces:**
- Produces: `checkForUpdates()` keeps its shape. On `darwin`, a newer release with no `.dmg` asset is `{ available: false }`.

- [ ] **Step 1: Write failing tests:** darwin without a `.dmg` asset is not available; darwin with one is; Linux and Windows are unaffected.
- [ ] **Step 2:** `npx vitest run --project backend updateCheck` — expect FAIL.
- [ ] **Step 3: Implement** using `release.assets[].name`.
- [ ] **Step 4:** same command — expect PASS.
- [ ] **Step 5:** Commit `fix(update): skip releases without a macOS installer`.

### Task 11 (APP): pin, verify, measure, PR

**Files:**
- Modify: `src/backend/main/engineManifest.js`, `CLAUDE.md`

- [ ] **Step 1:** Paste the beta.1 manifest into `engineManifest.js`. Document scanning and bundling in `CLAUDE.md`.
- [ ] **Step 2:** `npm test` passes; `npm run package`, then `out/*/resources/engine/echovault-engine --version` prints `0.1.0-beta.1`.
- [ ] **Step 3:** With a copy of the user-data folder, time first import, relaunch and rescan of the same library on `main` and on the branch, with the same file-cache state for both.
- [ ] **Step 4:** In the running app: import a folder nested more than three deep, cancel a scan, add and delete a subfolder while running, confirm the UI stays responsive and playback starts on the standard player.
- [ ] **Step 5:** Commit, push, and open a PR to `main` with the timings.
