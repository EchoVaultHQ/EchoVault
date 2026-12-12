# Enhance Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an `/enhance` "Enhance Studio" page with drag-drop/picker input, a main-process cancellable job queue, an auto-created cross-platform output folder, and results flowing into the Enhanced playlist (and an optional chosen playlist).

**Architecture:** A new DI-friendly `enhanceQueue.js` in main owns jobs, concurrency, cancel, ETA; it reuses `runInference`/`addEnhancedTrack` from `enhance.js` (refactored to take explicit input/output/folder). A thin IPC module and preload bridge feed a Pinia store that drives the Studio page. Legacy `enhance:track` enqueues into the same queue.

**Tech Stack:** Electron (main/preload), better-sqlite3, Vue 3 + Pinia + vue-i18n, vitest (backend project = node env, frontend = jsdom).

**Spec:** `docs/superpowers/specs/2026-12-12-enhance-studio-design.md`

## Global Constraints

- ESM in `src/`; logging via `electron-log` tagged `"<module> :: <message>"`; no `console.log` in new code.
- Every user-facing string goes through vue-i18n and is added to **both** `src/locales/en.json` and `src/locales/ja.json`.
- Every new renderer capability is an `ipcRenderer.invoke/send` wrapper in `src/preload.js`; contextIsolation stays on.
- Animate only transform/opacity using `--dur-*` / `--ease-*`; honour reduced motion.
- No accent glows, halos, coloured shadows or pulsing glow; selection = 1px accent ring + faint tint. No per-instance WebGL: use `ui/ShaderBackground.vue` only. Use `--accent-contrast`, never hard-coded white on accent.
- Compose existing `components/ui/*` primitives; playlist mutations only via `store/playlists.js` (`addTrack(playlistId, track)`).
- Don't touch `vite.main.config.mjs` `closeBundle()` copy hook. No new native deps.
- Cross-platform: Windows, macOS, Linux. Build paths with `node:path` only, never hard-code separators or `C:\`; extension checks are case-insensitive; strip `<>:"/\|?*` and control chars from generated filenames; use `app.getPath("music")`, `shell.showItemInFolder`, `webUtils.getPathForFile`.
- Output suffix `_reconstructed.flac`; title suffix `" (Enhanced)"`; originals are never moved or modified.
- Commits carry no `Co-Authored-By: Claude` trailer (project owner's standing rule).

## Review Focus

- Default output folder missing, read-only, or on a drive that's unplugged → recreated, else fallback chain, never a crash (Task 2).
- macOS (no binary in manifest): must not download/run a Linux ELF; Start disabled with a clear message (Task 1).
- A FLAC/WAV/M4A or an already-enhanced track in All Songs (and Playlists, Albums, Artists, Search — every `TrackList`) must show Enhance disabled with a reason, never a click-then-error toast (Task 7b); the Studio's "From library" picker must grey the same tracks out (Task 9).
- Same file dropped twice, or a dropped folder containing hundreds of non-MP3s/nested dirs → deduped, filtered, rejected with reasons (Task 4).
- Cancel while running mid-write leaves no partial `.flac` and the queue moves on (Task 5).
- Filenames with unicode, spaces, or Windows-illegal characters, and an existing `_reconstructed.flac` → collision-safe unique output (Task 3).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/backend/main/downloader.js` (modify) | `enhancerSupport()`; fix `platformKey()` |
| `src/backend/main/enhanceOutput.js` (new) | resolve/create/register output folder with fallbacks |
| `src/backend/main/enhance.js` (modify) | cancellable `runInference`, `addEnhancedTrack` with explicit folder, `uniqueOutputPath`, legacy wrapper → queue |
| `src/backend/main/enhanceIntake.js` (new) | turn paths/trackIds into validated candidates + rejections |
| `src/backend/main/enhanceQueue.js` (new) | job state machine, concurrency, cancel, ETA (DI) |
| `src/backend/main/enhanceQueueHandlers.js` (new) | IPC + OS integration (dialogs, notification, power, taskbar) |
| `src/backend/main/ipcHandlers.js`, `src/preload.js` (modify) | register / expose |
| `src/frontend/store/enhanceQueue.js` (new) | mirrors main state; auto-add to playlist |
| `src/frontend/components/EnhanceStudio.vue` + `enhance/EnhanceDropZone.vue`, `EnhanceQueueRow.vue`, `EnhanceOutputBar.vue`, `EnhanceResults.vue` (new) | page UI |
| `router/index.js`, `SideNav.vue`, `locales/*.json`, `App.vue` (modify) | route, nav, strings, store init |

---

### Task 0: Shared eligibility rule

**Files:**
- Create: `src/shared/enhanceEligibility.js`; Test: `src/backend/utils/enhanceEligibility.test.js` (backend project; imports `../../shared/enhanceEligibility.js`)
- Modify: `src/backend/main/enhance.js` (legacy `enhance:track` uses it instead of its inline `LOSSLESS_EXTENSIONS` check, keeping the old error strings)

**Interfaces:**
- Produces: `ENHANCEABLE_EXTENSIONS: readonly string[]` (`[".mp3"]`); `getEnhanceEligibility(track: { file_path?: string, isEnhanced?: number|boolean }, opts?: { platformSupported?: boolean, busy?: boolean }): { ok: true } | { ok: false, reason: "lossless" | "unsupported-format" | "already-enhanced" | "busy" | "platform" }`. Precedence: `platform` → `busy` → `already-enhanced` → `lossless` (`.flac .wav .aiff .aif .m4a`) → `unsupported-format` (anything else not `.mp3`). Extension match is case-insensitive and uses a string `lastIndexOf(".")` (no `node:path`). `platformSupported` defaults to `true`; missing `file_path` → `unsupported-format`.

- [ ] **Step 1: Failing tests:** `.mp3`/`.MP3` ok; `.flac`, `.wav`, `.AIFF`, `.m4a` → `lossless`; `.ogg`, `.opus`, `.aac`, no extension, `undefined` path → `unsupported-format`; `isEnhanced: 1` on a `.mp3` → `already-enhanced`; `{busy:true}` → `busy`; `{platformSupported:false}` → `platform` and wins over every other reason; Windows-style path `C:\Music\a.mp3` and a dotted directory `/m.v2/track` (no ext) handled.
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/utils/enhanceEligibility.test.js` — FAIL.
- [ ] **Step 3:** Implement; replace the inline check in `enhance.js` with the helper.
- [ ] **Step 4:** Re-run — PASS; `npx vitest run --project backend src/backend/main/enhance.test.js` still PASS.
- [ ] **Step 5: Commit** `feat(enhance): shared eligibility rule for enhanceable tracks`.

---

### Task 1: Platform support gate

**Files:**
- Modify: `src/backend/main/downloader.js:28-30` (`platformKey`), export new fn; `src/backend/main/enhance.js` (`enhance:check-ready` handler adds `supported`)
- Test: `src/backend/main/downloader.test.js`

**Interfaces:**
- Produces: `enhancerSupport(platform = process.platform): { supported: boolean, reason?: "platform" }` exported from `downloader.js`. `platformKey(platform)` returns `"win32" | "linux" | null` (null for anything else). `checkReady()` result gains `supported: boolean`.

- [ ] **Step 1: Failing tests** in `downloader.test.js`: `enhancerSupport("win32")` → `{supported:true}`; `("linux")` → `{supported:true}`; `("darwin")` → `{supported:false, reason:"platform"}`; `platformKey("darwin")` is `null`.
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/main/downloader.test.js` — expect FAIL (`enhancerSupport` not exported).
- [ ] **Step 3:** Implement `enhancerSupport` and make `platformKey` return null for non-win32/linux; `checkReady`/`ensureEnhancerAssets` return/throw early with `supported:false` instead of indexing `manifest.binary[null]`. Line 178's `process.platform !== "win32"` chmod stays.
- [ ] **Step 4:** Re-run — PASS.
- [ ] **Step 5: Commit** `fix(enhance): don't treat macOS as linux when picking the enhancer binary`.

---

### Task 2: Output folder resolver

**Files:**
- Create: `src/backend/main/enhanceOutput.js`; Test: `src/backend/main/enhanceOutput.test.js`

**Interfaces:**
- Consumes: `INSERT_FOLDER_IF_NOT_EXISTS`, `GET_FOLDER_ID_BY_PATH` (`db/queries.js`); `scanFolder(db, path, onFile)`; `watchFolders(db)`; electron `app.getPath`.
- Produces: `defaultOutputCandidates(getPath): string[]` → `[<music>/EchoVault Enhanced, <home>/EchoVault Enhanced, <userData>/enhanced]` (each `getPath` call wrapped in try/catch; failures skipped). `resolveOutputFolder(db, requested: string | null, deps = { app, fs, scanFolder, watchFolders }): Promise<{ path: string, folderId: number, created: boolean, fellBack: boolean }>` — tries `requested` first (if truthy), then the candidates in order; for each: `fs.mkdirSync(p,{recursive:true})`, verify writable with `fs.accessSync(p, W_OK)`; first success wins; inserts it into `folders` if absent (then `scanFolder` + `watchFolders` only when newly inserted); throws `Error("No writable output folder")` if all fail.

- [ ] **Step 1: Failing tests** (real temp dir via `fs.mkdtempSync(os.tmpdir())`, injected `app.getPath`, fake db with `prepare().get/run`): (a) missing default is created and `created===true`; (b) existing folder → `created===false`, no rescan; (c) `requested` not writable (point at a path under a regular file) → `fellBack===true` and next candidate used; (d) music path getter throws → falls through to home candidate; (e) newly inserted folder triggers `scanFolder` and `watchFolders` once; (f) all fail → rejects `/No writable output folder/`; (g) returned path built with `path.join` (assert `path.basename(result.path) === "EchoVault Enhanced"`).
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/main/enhanceOutput.test.js` — FAIL.
- [ ] **Step 3:** Implement per the signature above.
- [ ] **Step 4:** Re-run — PASS.
- [ ] **Step 5: Commit** `feat(enhance): resolve and auto-create the cross-platform output folder`.

---

### Task 3: Refactor `enhance.js` helpers

**Files:**
- Modify: `src/backend/main/enhance.js`; Test: `src/backend/main/enhance.test.js`

**Interfaces:**
- Produces:
  - `sanitizeFileName(name: string): string` — strips `<>:"/\|?*` + control chars, trims trailing dots/spaces, falls back to `"track"` if empty.
  - `uniqueOutputPath(dir: string, inputPath: string, exists = fs.existsSync): string` → `<dir>/<sanitized base>_reconstructed.flac`, or `…_reconstructed (2).flac`, `(3)`… on collision.
  - `startInference(args: {binaryPath, modelPath, configPath, input, output}, onProgress: (pct:number)=>void): { promise: Promise<void>, cancel: () => void }` — same stdout/stderr contract as today; `cancel()` kills the child (`child.kill()`), and the promise rejects with `Error("canceled")` (`err.canceled = true`). Existing `runInference` becomes `startInference(...).promise` (keep export for compatibility).
  - `addEnhancedTrack(db, { flacPath, folderId, sourceTrack = null, sourceTitle = null, sourceArtist = null }): Promise<TrackRow>` — same upsert/`MARK_TRACK_ENHANCED` behaviour; `folderId` explicit; metadata fallbacks come from `sourceTrack` or the `source*` strings.
  - Keep `enhancedOutputPath` exported unchanged (existing test).

- [ ] **Step 1: Failing tests:** `sanitizeFileName('a<b>:"c"/d\\e|f?g*h')` → `"abcdefgh"`; `sanitizeFileName("...")` → `"track"`; `uniqueOutputPath("/o","/x/Song.mp3", () => false)` → `path.join("/o","Song_reconstructed.flac")`; with `exists` true for first only → `"Song_reconstructed (2).flac"`; unicode name `"曲 名.mp3"` preserved. Cancel test: mock `node:child_process.spawn` with an EventEmitter child whose `kill` emits `close` with null code; `cancel()` → promise rejects with `canceled === true`.
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/main/enhance.test.js` — FAIL.
- [ ] **Step 3:** Implement. Pass `windowsHide: true` as today; on cancel, remove nothing here (queue owns partial cleanup).
- [ ] **Step 4:** Re-run — PASS; run full backend project for regressions.
- [ ] **Step 5: Commit** `refactor(enhance): cancellable inference, explicit folder, collision-safe outputs`.

---

### Task 4: Intake (validation of dropped/picked inputs)

**Files:**
- Create: `src/backend/main/enhanceIntake.js`; Test: `src/backend/main/enhanceIntake.test.js`

**Interfaces:**
- Produces: `collectInputs({ paths = [], trackIds = [] }, deps): Promise<{ accepted: Candidate[], rejected: { name: string, reason: Reason }[] }>` where `Candidate = { inputPath: string, title: string, artist: string, sizeBytes: number, trackId: number | null }` and `Reason = "not-mp3" | "lossless" | "missing" | "duplicate" | "already-enhanced" | "unreadable"`. `deps = { fs, db, existingInputs: Set<string>, outputDir: string }`.
  - Format checks delegate to `getEnhanceEligibility` (Task 0): `lossless` / `unsupported-format` map to the `"lossless"` / `"not-mp3"` reasons below.
  - Directories are expanded recursively (symlinks not followed, depth ≤ 5, cap 500 files) keeping only `.mp3` (case-insensitive); explicit non-mp3 files → `"not-mp3"` (lossless extensions `.flac .wav .aiff .aif .m4a` → `"lossless"`).
  - Dedupe by `path.resolve` + case-fold on win32/darwin (case-sensitive on linux); `"duplicate"` if already in `existingInputs` or repeated.
  - `"already-enhanced"` if a library track exists at `uniqueOutputPath`'s base candidate `<base>_reconstructed.flac` in `outputDir` or in the source's directory and is in `tracks` (`GET_TRACK_BY_PATH`).
  - `trackIds` resolve through `GET_TRACK_BY_ID` to their `file_path` and keep `trackId`; title/artist from the row, else from the file name.

- [ ] **Step 1: Failing tests** (temp dir tree): mixed folder (mp3 `.MP3`, flac, txt, nested dir) → only mp3s accepted, folder files not reported as rejected noise, explicit flac → `lossless`; same path twice → one accepted + one `duplicate`; missing path → `missing`; path in `existingInputs` → `duplicate`; unicode/space file names accepted; 600-file folder truncated at 500; trackId input carries `trackId`; db hit on `_reconstructed.flac` → `already-enhanced`.
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/main/enhanceIntake.test.js` — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run — PASS.
- [ ] **Step 5: Commit** `feat(enhance): validate and dedupe dropped inputs`.

---

### Task 5: Queue engine

**Files:**
- Create: `src/backend/main/enhanceQueue.js`; Test: `src/backend/main/enhanceQueue.test.js`

**Interfaces:**
- Consumes: Task 3 `startInference`, `addEnhancedTrack`, `uniqueOutputPath`; Task 4 `Candidate`.
- Produces: `createEnhanceQueue(deps): Queue` with `deps = { startInference, addEnhancedTrack, uniqueOutputPath, getPaths: () => Promise<{binaryPath,modelPath,configPath}>, resolveOutput: () => Promise<{path, folderId}>, emit: (event: "job" | "state" | "batch-done", payload) => void, power: { start(): void, stop(): void }, rm: (p)=>void, now: () => number }`.
  - `Job = { id: string, inputPath, title, artist, trackId: number|null, state: "queued"|"running"|"done"|"error"|"canceled", pct: number, etaSec: number|null, outputPath: string|null, newTrack: TrackRow|null, error: string|null }`.
  - Methods: `add(candidates: Candidate[]): Job[]`; `start(): void` (idempotent; runs queued jobs, then emits `batch-done` with `{done, failed, canceled}`); `cancel(jobId?: string): void` (no id = all; running job → `cancel()` handle + `rm(outputPath)`; queued → `canceled`); `retry(jobId): void` (error/canceled → queued); `remove(jobId): void` (queued only); `clearFinished(): void`; `setConcurrency(n: 1|2): void`; `snapshot(): { jobs: Job[], running: boolean, concurrency: number, overallPct: number, etaSec: number|null }`.
  - ETA: per-running-job EMA of seconds-per-percent (α=0.3) → `etaSec = remainingPct * secPerPct` plus the average duration of finished jobs × queued count; `null` until ≥2 progress ticks. `power.start()` on first running job, `power.stop()` when none are running.

- [ ] **Step 1: Failing tests** with a fake `startInference` (controllable promise + progress callback + `cancel` spy): (a) FIFO order with concurrency 1; (b) concurrency 2 runs two at once, third waits; (c) progress updates `pct` and emits `job`; (d) success → `done`, `newTrack` set, `batch-done` once with counts; (e) inference rejection → `error` with message, next job still runs; (f) **cancel running** → `cancel` spy called, `rm(outputPath)` called, state `canceled`, next queued job starts; (g) cancel-all marks queued `canceled`; (h) retry puts job back and `start()` runs it; (i) `remove` ignored for running jobs; (j) `power.start/stop` balanced; (k) ETA `null` before two ticks then a finite number; (l) `start()` twice doesn't double-run.
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/main/enhanceQueue.test.js` — FAIL.
- [ ] **Step 3:** Implement as a plain closure-based state machine (no electron imports). The output path is computed with `uniqueOutputPath(outputDir, inputPath)` at job start, after `resolveOutput()` (called once per `start()`).
- [ ] **Step 4:** Re-run — PASS.
- [ ] **Step 5: Commit** `feat(enhance): main-process job queue with cancel, retry and ETA`.

---

### Task 6: IPC, OS integration, preload

**Files:**
- Create: `src/backend/main/enhanceQueueHandlers.js`; Test: `src/backend/main/enhanceQueueHandlers.test.js`
- Modify: `src/backend/main/ipcHandlers.js` (register), `src/backend/main/enhance.js` (`enhance:track` enqueues via the shared queue and returns `{success:true, queued:true}`), `src/preload.js`

**Interfaces:**
- Produces: `registerEnhanceQueueHandlers(mainWindow, db): Queue` (also used by `enhance.js` legacy wrapper — export the singleton from this module and import it there). IPC channels (all `ipcMain.handle` unless noted): `enhance:queue-add({paths?, trackIds?}) → {accepted: Job[], rejected: {name, reason}[]}`, `enhance:queue-start`, `enhance:queue-cancel(jobId?)`, `enhance:queue-retry(jobId)`, `enhance:queue-remove(jobId)`, `enhance:queue-clear-finished`, `enhance:queue-set-concurrency(n)`, `enhance:queue-state → snapshot`, `enhance:pick-files → string[]` (dialog `openFile`+`multiSelections`+`openDirectory`-less; filter `mp3`; macOS can't mix file+dir pickers so folders arrive via drag-drop), `enhance:pick-output-folder → string|null` (`openDirectory`+`createDirectory`), `enhance:resolve-output-folder(requested?: string|null) → {path, folderId, created, fellBack}` (wraps Task 2), `enhance:reveal(filePath)` (`shell.showItemInFolder`). Events pushed to renderer: `enhance:job` (Job), `enhance:state` (snapshot), `enhance:batch-done` (`{done, failed, canceled}`) — each also bumps legacy `enhance:done` with `{trackId, newTrack}` for done jobs so existing lists refresh.
- OS integration, all guarded: `powerSaveBlocker.start("prevent-app-suspension")`/`stop`; `mainWindow.setProgressBar(overallPct/100)` (−1 to clear; no-op where unsupported); on `batch-done` show `new Notification(...)` only if `Notification.isSupported()` and the window isn't focused.
- First-run asset download: before the first `start()`, if `!(await checkReady()).ready`, show the existing download `dialog.showMessageBox` once; abort start (`{success:false,canceled:true}`) if declined; when `supported===false` return `{success:false, error:"unsupported-platform"}`.
- Preload adds: `enhanceQueueAdd, enhanceQueueStart, enhanceQueueCancel, enhanceQueueRetry, enhanceQueueRemove, enhanceQueueClearFinished, enhanceQueueSetConcurrency, enhanceQueueState, pickEnhanceFiles, pickEnhanceOutputFolder, resolveEnhanceOutputFolder, revealInFolder, pathForFile(file: File): string` (via `webUtils.getPathForFile`), `onEnhanceJob/onEnhanceState/onEnhanceBatchDone(cb) → unsubscribe`.

- [ ] **Step 1: Failing tests** (electron mocked via `src/backend/test-setup.js`; extend the mock locally with `powerSaveBlocker`, `Notification`, `shell.showItemInFolder`): handler registration lists every channel above; `queue-add` returns rejected reasons for a lossless path; `queue-start` with `supported:false` returns `unsupported-platform` and never spawns; declined download prompt returns `canceled`; `batch-done` shows a notification only when the window is unfocused and `Notification.isSupported()`.
- [ ] **Step 2:** Run `npx vitest run --project backend src/backend/main/enhanceQueueHandlers.test.js` — FAIL.
- [ ] **Step 3:** Implement; wire into `ipcHandlers.js` after `registerEnhanceHandlers`; add preload wrappers following the existing `onEnhanceProgress` unsubscribe pattern.
- [ ] **Step 4:** Re-run — PASS; run the full backend project.
- [ ] **Step 5: Commit** `feat(enhance): queue IPC, OS integration and preload bridge`.

---

### Task 7: Renderer store, route, nav, i18n

**Files:**
- Create: `src/frontend/store/enhanceQueue.js`, `src/frontend/store/enhanceQueue.test.js`
- Modify: `router/index.js` (`{ path: "/enhance", component: EnhanceStudio }`), `SideNav.vue` (nav item `{ to: "/enhance", labelKey: "nav.enhance", icon: Sparkles }` from lucide), `App.vue` (call `useEnhanceQueueStore().init()` on mount), `src/locales/en.json` + `ja.json`, `src/frontend/test-setup.js` (stub the new `window.api` methods)
- Create placeholder `src/frontend/components/EnhanceStudio.vue` (full page in Tasks 8–9)

**Interfaces:**
- Produces `useEnhanceQueueStore()` (setup store): state `jobs, running, concurrency, overallPct, etaSec, outputDir, playlistId (number|null), engine ({ready, supported, totalBytes}), rejected`; actions `init()`, `refreshEngine()`, `addFiles(files: File[])` (maps via `window.api.pathForFile`), `pickFiles()`, `addLibraryTracks(trackIds)`, `start()`, `cancel(jobId?)`, `retry(id)`, `remove(id)`, `clearFinished()`, `setConcurrency(n)`, `chooseOutputFolder()`, `ensureOutputFolder()`. `outputDir` and `playlistId` persist in `localStorage` keys `enhanceOutputDir`, `enhancePlaylistId`.
- On each `enhance:job` event for a job reaching `done`: bump `useEnhanceStore().completedCount`, and if `playlistId` is set call `usePlaylistsStore().addTrack(playlistId, job.newTrack)`.
- i18n keys (both locales): `nav.enhance`, `enhanceStudio.{title,subtitle,dropTitle,dropHint,chooseFiles,fromLibrary,outputFolder,addToPlaylist,enhancedOnly,parallel,start,cancelAll,clearFinished,retry,reveal,compare,eta,engineReady,engineMissing,engineDownload,unsupported,states.*,reasons.*,notify.*}`.

- [ ] **Step 1: Failing tests:** `init()` wires listeners once; `addFiles` calls `pathForFile` per file then `enhanceQueueAdd` and stores `rejected`; job event updates the matching job (and inserts unknown ids); `done` job triggers `playlists.addTrack` only when `playlistId` set; `ensureOutputFolder()` stores the resolved path; localStorage persistence round-trips; `en.json`/`ja.json` have identical `enhanceStudio` key sets (add a small test).
- [ ] **Step 2:** Run `npx vitest run --project frontend src/frontend/store/enhanceQueue.test.js` — FAIL.
- [ ] **Step 3:** Implement store, route, nav, strings, test stubs.
- [ ] **Step 4:** Re-run — PASS; full frontend project green.
- [ ] **Step 5: Commit** `feat(enhance): studio store, route, nav entry and strings`.

---

### Task 7b: Disable Enhance for ineligible tracks in existing views

**Files:**
- Modify: `src/frontend/components/TrackList.vue` (`buildMenuItems` ~line 183; menu template ~lines 66-70 to render a `title` tooltip from `item.disabledReason`); `src/frontend/store/enhance.js` (`enhance(track)` early-returns without a toast if ineligible); `src/locales/en.json` + `ja.json` (`enhance.disabled.{lossless,unsupportedFormat,alreadyEnhanced,busy,platform}`)
- Test: `src/frontend/components/TrackList.test.js` (extend), `src/frontend/store/enhance.test.js` (extend)

**Interfaces:**
- Consumes: `getEnhanceEligibility` (Task 0); `useEnhanceQueueStore().engine.supported` (Task 7, treat `undefined` as supported until `refreshEngine()` resolves).
- Produces: the `enhance` menu item gets `disabled: !elig.ok` and `disabledReason: t("enhance.disabled.<reason>")` where `busy = enhanceStore.isEnhancing(track.id)`; a disabled item never calls `onClick` (template already guards with `!item.disabled`); native `title` attribute shows the reason. Reason → key map: `lossless`→`lossless`, `unsupported-format`→`unsupportedFormat`, `already-enhanced`→`alreadyEnhanced`, `busy`→`busy`, `platform`→`platform`. Copy (en): "Already lossless — nothing to enhance", "Only MP3 files can be enhanced", "This is already an enhanced track", "Enhancing…", "Enhancement isn't available on this platform yet".

- [ ] **Step 1: Failing tests** in `TrackList.test.js`: open the context menu for a `.flac` track in the All Songs list → the Enhance item has class `disabled`, a `title` equal to the lossless copy, and clicking it does **not** call `enhanceStore.enhance`; a `.mp3` track's item is enabled and does call it; `isEnhanced: 1` track disabled with `alreadyEnhanced` copy; with `engine.supported=false` an `.mp3` is disabled with the platform copy. In `store/enhance.test.js`: `enhance({id:1,file_path:"/a.flac"})` makes no `window.api.enhanceTrack` call and no `showToast` call.
- [ ] **Step 2:** Run `npx vitest run --project frontend src/frontend/components/TrackList.test.js src/frontend/store/enhance.test.js` — FAIL.
- [ ] **Step 3:** Implement. Keep the backend rejection in `enhance:track` as a safety net (unreachable from the UI).
- [ ] **Step 4:** Re-run — PASS; full frontend project green.
- [ ] **Step 5: Commit** `fix(enhance): disable Enhance for lossless and ineligible tracks instead of toasting an error`.

---

### Task 8: Studio building blocks

**Files:**
- Create under `src/frontend/components/enhance/`: `EnhanceDropZone.vue`, `EnhanceQueueRow.vue`, `EnhanceOutputBar.vue` (+ `*.test.js` for each)

**Interfaces:**
- Consumes: store from Task 7; primitives `BaseButton`, `Chip`, `IconButton`, `Meter`, `Cover`, `EmptyState`.
- Produces: `EnhanceDropZone` — props `disabled: boolean`; emits `files(File[])`, `pick`, `library`; accepts drops anywhere on the page via a `dragenter/leave` counter on `window` (prevents flicker), sets `data-dragover` (1px accent ring + faint tint, no glow); is keyboard-activatable (`Enter`/`Space` → `pick`), `role="button"` with an aria-label. `EnhanceQueueRow` — props `job`; shows title/artist, size, state `Chip`, `Meter` + ETA, buttons cancel (queued/running) / retry (error/canceled) / remove (queued); `rowIn` entrance (transform/opacity). `EnhanceOutputBar` — props `outputDir, playlists, playlistId, concurrency`; emits `choose-folder`, `update:playlistId`, `update:concurrency`.

- [ ] **Step 1: Failing tests:** dropzone emits `files` with dropped `File`s and ignores drops when `disabled`; dragenter/leave counter sets/clears `data-dragover`; `Enter` emits `pick`; queue row renders each state with correct action buttons and no retry on `running`; row emits `cancel`/`retry`/`remove` with the job id; output bar emits `update:concurrency` with `1|2`.
- [ ] **Step 2:** Run `npx vitest run --project frontend src/frontend/components/enhance` — FAIL.
- [ ] **Step 3:** Implement components using tokens from `styles/`, mono labels, hairline cards.
- [ ] **Step 4:** Re-run — PASS.
- [ ] **Step 5: Commit** `feat(enhance): drop zone, queue row and output bar components`.

---

### Task 9: Studio page, results tray, A/B audition

**Files:**
- Modify: `src/frontend/components/EnhanceStudio.vue`; Create: `components/enhance/EnhanceResults.vue` (+ tests)

**Interfaces:**
- "From library" picker lists library tracks via `getEnhanceEligibility`: ineligible rows are visible but disabled and unselectable, each with its reason as tooltip/subtitle; eligible ones feed `store.addLibraryTracks(trackIds)`. Add a test that a `.flac` row is `aria-disabled` and cannot be selected.
- Consumes: Task 7 store, Task 8 components, `usePlaylistPickerStore().show(track)`, `usePlayerStore()` (`playTrack(filePath)`, `seekTo(t)`, `currentTime`).
- Produces: page layout per the spec sketch (PageHeader serif title + mono meta line "engine ready · N queued", drop zone, output bar, queue list, Start button, results tray). Start button disabled unless `engine.ready || engine.supported` and ≥1 queued job; when `engine.supported === false` shows the `enhanceStudio.unsupported` message instead and disables the drop zone's Start only (queue can still be built). When the engine isn't downloaded, a status card shows size and a "Download" action (calls `start()` which triggers the main-process prompt). `EnhanceResults` — props `jobs` (done only); per result: play, **A/B toggle** (remember `player.currentTime`, `playTrack` the other file — source `inputPath` vs `outputPath` — then `seekTo(saved)`), add to playlist (picker), reveal (`window.api.revealInFolder(outputPath)`). A/B toggle is disabled when the player can't open the source path.

- [ ] **Step 1: Failing tests:** Start disabled with empty queue and when `supported:false` (message shown); Start calls `store.start()`; results render only `done` jobs; A/B toggle calls `playTrack(inputPath)` then `seekTo(previousTime)` and toggles label; "Add to playlist" opens the picker with `newTrack`; reveal calls the preload method with `outputPath`; rejected inputs render a dismissible list with localized reasons.
- [ ] **Step 2:** Run `npx vitest run --project frontend src/frontend/components/EnhanceStudio.test.js src/frontend/components/enhance/EnhanceResults.test.js` — FAIL.
- [ ] **Step 3:** Implement. Verify against `store/player.js` that `playTrack` followed by `seekTo` is honoured once metadata loads (wait for `canplay`/duration before seeking); adjust if not.
- [ ] **Step 4:** Re-run — PASS; run the full frontend project.
- [ ] **Step 5: Commit** `feat(enhance): Enhance Studio page with results tray and A/B audition`.

---

### Task 10: Visual language and motion

**Files:**
- Modify: `EnhanceStudio.vue` and the `enhance/*` components (scoped styles only); optional small additions to `styles/aesthetic.css`

- [ ] **Step 1:** Add `ShaderBackground` (`variant="aurora"`, low `intensity`, `fade`) behind the hero; serif `--font-display` headline (matching Home heroes), mono meta line, hairline cards with `backdrop-filter: blur()` (guard with `@supports`), `cardIn`/`rowIn` keyframes (transform/opacity, `--dur-*`/`--ease-*`), an indeterminate bar for the download/"starting" state, `data-scheme="light"` overrides, `@media (prefers-reduced-motion: reduce)` disabling entrance animation.
- [ ] **Step 2:** Run the app (`npm run start`), open `/enhance` in dark and light themes, drag a file over (ring appears, no glow), and capture a screenshot of each state (empty, queued, running, done, unsupported); fix any overflow of the three-card grid (`box-sizing` is global).
- [ ] **Step 3:** `npx vitest run --project frontend` — PASS (no snapshot churn).
- [ ] **Step 4: Commit** `style(enhance): editorial Studio look on the shared shader background`.

---

### Task 11 (stretch, ship separately): Before/after spectrogram

**Files:** Create `src/frontend/utils/spectrogram.js` (+ test), `components/enhance/SpectrogramCompare.vue`

**Interfaces:** `computeSpectrogram(samples: Float32Array, sampleRate: number, { fftSize = 2048, columns = 240 }): { magnitudes: Float32Array[], nyquist: number }` — pure function, FFT in JS, no WebGL.

- [ ] **Step 1: Failing tests:** a 1 kHz sine at 44.1 kHz peaks in the bin nearest 1 kHz; silence yields all-zero magnitudes; `columns` bounds the output length.
- [ ] **Step 2–4:** Run `npx vitest run --project frontend src/frontend/utils/spectrogram.test.js` (FAIL), implement, run again (PASS); render two 2D canvases (source vs enhanced, decoded with `AudioContext.decodeAudioData` from `echovault://` bytes read through existing `player:play` IPC), lazily on "Compare" click.
- [ ] **Step 5: Commit** `feat(enhance): before/after spectrogram`.

---

### Task 12: Cross-platform verification

- [ ] **Step 1:** `npx vitest run --project frontend` and `npx vitest run --project backend` (the latter needs a Node-ABI `better-sqlite3`; if unavailable, run only the new DB-free specs listed above and note it).
- [ ] **Step 2:** Manual pass on Windows (dev): fresh profile → open `/enhance` → default folder `Music\EchoVault Enhanced` is created and appears under Library folders; drop 3 MP3s plus a FLAC and a folder; FLAC rejected with reason; Start → download prompt once; progress/ETA move; cancel one mid-run leaves no partial `.flac`; results appear in Playlists → Enhanced and in the chosen playlist; A/B swap keeps position; delete the output folder externally, start again → recreated.
- [ ] **Step 3:** Linux check (VM/CI container with the packaged AppImage/deb or `npm run start`): same flow; confirm `chmod +x` binary runs, Music folder missing → falls back to `~/EchoVault Enhanced`; file picker mp3 filter works.
- [ ] **Step 4:** macOS check: `/enhance` shows the unsupported message, Start disabled, **no download is attempted**, drag-drop and picker still queue files, nothing crashes. Record that macOS enhancement needs a new binary + manifest entry as a follow-up.
- [ ] **Step 5:** Fix findings; commit `test(enhance): cross-platform verification fixes` if any.
