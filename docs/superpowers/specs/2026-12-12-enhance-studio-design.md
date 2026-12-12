# Enhance Studio — design

Status: draft for approval · Date: 2026-12-12

## Intent
Enhancement (MP3 → FLAC via the ONNX binary) is currently buried in a per-track context menu, one track at a time, library tracks only, with no queue, cancel or ETA. Give it a first-class page — **Enhance Studio** at `/enhance` — where you drop or pick files, review a queue, press Start, watch real progress, and get the results into the Enhanced playlist (and any playlist you choose).

## Goals
- Drag-and-drop and file-picker input for MP3 files that need not be in the library; also "pick from library".
- A review-then-start queue (modelled on audioreconstruction.vercel.app), run by the main process with cancel, retry, ETA.
- Outputs go to a chosen output folder (default: first watched library folder), are scanned in as `"<title> (Enhanced)"` with `isEnhanced=1` (so they appear in the virtual Enhanced playlist), and can be auto-added to a user playlist.
- Page look follows the editorial/warm reference, expressed in EchoVault's own system.

- **Eligibility is decided up front, never by an error toast.** Today, choosing "Enhance to FLAC" on a FLAC in All Songs round-trips to main and returns an error toast ("Can't enhance a lossless file"). Instead, one shared rule `getEnhanceEligibility(track, { platformSupported })` (format comes from the file extension the scan already stores in `file_path`) drives every entry point: the context-menu item is **disabled with a reason tooltip** (not hidden) for FLAC/WAV/AIFF/ALAC/M4A and other non-MP3 tracks, for tracks that are themselves enhanced outputs (`isEnhanced=1`), while that track is already running, and on platforms with no engine. The Studio's "From library" picker greys out ineligible tracks with the same reasons, and backend intake uses the same rule as a safety net.

## Non-goals / anti-goals
- No new AI model or binary changes; the stdout/stderr contract in `enhance.js` is untouched.
- No accent glows, halos, pulsing glow animations, or per-page WebGL contexts (see ui-redesign-direction). Reference orbs are replaced by the shared `ShaderBackground`.
- Originals are never moved, modified, or imported into the library.
- No cloud processing; no upload limits like the reference's 25 MB / 5 files (local app).

## Findings that shape the design
- `enhance:track(trackId)` needs a DB row and `sourceTrack.folder_id`; output path is hard-wired next to the source. Both must be generalised (input path + output dir + target folder id).
- Renderer store runs jobs concurrently with no queue; progress is keyed by trackId (dropped files have none → key by job id).
- Electron no longer exposes `File.path`; the preload must use `webUtils.getPathForFile`.
- Reference site is pure CSS (no WebGL/canvas): oklch warm palette, Iowan/Charter display serif, glass cards, `cardIn`/`rowIn` entrance, indeterminate bar, high-contrast Start button. EchoVault already uses the same display stack.

## Approaches considered
1. **Main-process job queue + new Studio page (chosen).** New `enhanceQueue.js` owns jobs, concurrency, cancel, ETA; `enhance.js` keeps `runInference`/`addEnhancedTrack` as shared helpers. Survives navigation, one source of truth, easy to unit-test with a mocked `runInference`. Cost: new IPC surface and a refactor of `enhance:track`.
2. Renderer-driven queue calling the existing per-track IPC. Smallest change, but needs a DB row per file (forces importing originals), queue dies on navigation/reload, and cancel is impossible. Rejected.
3. Separate worker process/utility process for jobs. Robust isolation but the binary is already a child process; extra layer with no benefit. Rejected.

## Design

### Main
- `src/backend/main/enhanceQueue.js` (new): `jobs` map `{id, inputPath, title, trackId?, state: queued|running|done|error|canceled, pct, etaSec, outputPath, newTrack?, error}`; concurrency default 1 (setting 1–2); child handle kept for cancel (kill + delete partial output); `powerSaveBlocker` held while running; EMA-based ETA from progress ticks.
- `enhance.js`: export `runInference`, `addEnhancedTrack` (now takes `folderId` explicitly; source metadata optional); `enhance:track` becomes a thin wrapper that enqueues one job so the old context menu keeps working.
- New IPC (`enhance:*` module, registered in `ipcHandlers.js`): `queue-add(paths[] | trackIds[])` (validates extension, rejects lossless/dupes/already-enhanced, returns accepted + rejected-with-reason), `queue-start`, `queue-cancel(jobId|all)`, `queue-retry(jobId)`, `queue-clear-finished`, `queue-state`, `pick-files` (dialog, mp3 filter, multi), `pick-output-folder`, `get-output-folder`. Push events: `enhance:job` (job snapshot), existing `progress/done/error` kept for the legacy path.
- Output folder: persisted preference (renderer localStorage `enhanceOutputDir`). **Default: `<Music>/EchoVault Enhanced`, created (recursive mkdir) if it does not exist and registered as a library folder, scanned and watched.** `<Music>` is `app.getPath("music")` on Windows/macOS/Linux; if that path is unavailable or not writable, fall back to `<home>/EchoVault Enhanced`, then `userData/enhanced`. A user-chosen folder that is missing is recreated the same way; one that is not a library folder is registered automatically. Output naming `<base>_reconstructed.flac`, collision-safe suffix, with characters illegal on Windows (`<>:"/\|?*`) stripped from names. (Supersedes the earlier "first library folder" default.)
- Platform support: the enhancer manifest ships binaries for `win32` and `linux` only, and `downloader.js` `platformKey()` wrongly maps every non-Windows OS (including macOS) to `linux`. Add an explicit support check; on unsupported platforms the Studio shows "Enhancement isn't available on this platform yet", disables Start, and nothing is downloaded. macOS support itself needs a new binary and manifest entry (out of scope).
- First-run asset download prompt reused once per queue start, not per job.

### Preload
`enhanceQueueAdd/Start/Cancel/Retry/ClearFinished/State`, `pickEnhanceFiles`, `pickEnhanceOutputFolder`, `getEnhanceOutputFolder`, `onEnhanceJob`, `pathForFile(file)` (via `webUtils`).

### Renderer
- Route `/enhance`, nav entry in `SideNav.vue` rail, i18n keys in `en.json` and `ja.json`.
- `store/enhanceQueue.js` mirrors main state from `enhance:job` events; exposes totals (done/total, overall pct, ETA), `addPaths`, `start`, `cancel`, etc. Existing `store/enhance.js` `completedCount` is bumped on each done so Playlists/AllSongs keep refreshing.
- `components/EnhanceStudio.vue` (page) composed from existing primitives (`PageHeader`, `Chip`, `BaseButton`, `IconButton`, `Meter`, `EmptyState`, `StatTile`, `Cover`, `ShaderBackground`).

Page layout:
```
 PageHeader: serif "Restore your lossy music to lossless."  mono meta: engine ready · 4 queued
 ┌ Drop zone (whole page accepts drops; dashed hairline ring, accent ring on dragover) ┐
 │  Drag MP3s here · Choose files · From library                                      │
 └─────────────────────────────────────────────────────────────────────────────────────┘
 Output: [📁 /Music/Library ▾]   Add finished to: [Enhanced only ▾ / playlist…]   Parallel: [1|2]
 Queue (rowIn stagger)       title · artist · size · state chip · progress/ETA · ✕/retry
 [ Start reconstruction ]  (high-contrast, disabled until engine ready & queue non-empty)
 Finished tray: per result → ▶ play, A/B compare, Add to playlist, Reveal in folder
```

### Features (all in scope unless marked stretch)
Drag-drop (files and folders, recursive MP3 filter) · file picker · pick from library (multi-select) · review-then-Start · per-job and global cancel · retry failed · remove queued · overall progress + ETA · concurrency 1/2 · skip lossless/duplicates/already enhanced with clear reasons · output-folder picker · auto-add to chosen playlist · play result / **A/B audition** (swap source vs enhanced at the same position) · reveal in folder · OS notification + taskbar progress when the batch ends · prevent sleep during run · engine/model status card with one-click download (uses `enhance:check-ready`) · reduced-motion respected. **Stretch:** before/after spectrogram showing the restored >16 kHz band.

### Visual language
Dark: warm near-black canvas via shared `ShaderBackground` (slow, no glow), serif display headline, mono meta line, hairline glass cards (`backdrop-filter` blur), 1px accent ring + faint tint for selection and dragover, `cardIn`/`rowIn` entrance and an indeterminate bar for download/starting states, animating only transform/opacity with `--dur-*`/`--ease-*`. Light themes keyed on `data-scheme`.

### Errors and edge cases
Missing/unreadable file, binary crash (existing `ERROR <CODE>` mapping), output folder not writable, disk full, app closed mid-run (partial outputs removed on next start), file removed between add and start, same file dropped twice, enhance triggered from context menu while the Studio queue is running (goes into the same queue).

### Testing
Vitest: queue (ordering, concurrency, cancel kills child and removes partial, ETA, retry, dedupe/reject reasons) with mocked `runInference`; store reducer tests; component tests for drop zone and queue rows following existing `*.test.js` patterns. Manual check in the Electron app with a real MP3 batch.

## Left to the builder
Exact ETA smoothing, row/animation timings, copy text, spectrogram implementation (if pursued), and whether `queue-add` accepts folder paths directly or the renderer expands them.

## Eligibility rule (shared)
`src/shared/enhanceEligibility.js`, pure JS (no node/electron imports) so main and renderer import the same file. `ENHANCEABLE_EXTENSIONS = [".mp3"]` (the model is MP3-trained, matching the reference site's "MP3 only"). Result: `{ ok: true } | { ok: false, reason: "lossless" | "unsupported-format" | "already-enhanced" | "busy" | "platform" }`. The old backend `LOSSLESS_EXTENSIONS` list stays only to pick the more specific `lossless` reason. This tightens current behaviour, which also let `.ogg/.aac/.opus` through.

## Calls I made (change any)
Only MP3 is enhanceable (was: anything not in a lossless list). Ineligible items are disabled with a tooltip, not hidden.
Concurrency default 1; output default = first library folder; originals not imported; legacy context-menu path routed through the new queue; spectrogram is stretch.
