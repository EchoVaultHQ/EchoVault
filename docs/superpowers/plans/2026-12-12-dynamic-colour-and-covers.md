# Dynamic Colour and Cover Pipeline (Phase 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the UI take its colour from the playing album (the "Album" theme, an optional ambient glow on every theme) and make cover loading fast with on-demand cached thumbnails.

**Architecture:** The main process exposes cover pixels over IPC (`cover:pixels`, 32×32 RGBA via `nativeImage`; canvas readback of `echovault://` images is unreliable because the protocol sends no CORS headers). A pure `palette` util turns 32×32 pixel data into a palette and derives accent/surface colours with enforced contrast. A `dynamicColor` Pinia store watches the current track's cover and writes `--album-*` CSS variables on `<html>`; those variables are registered with `@property` so they tween over `--dur-hero`. The Album theme and an `AmbientBackground` layer consume them. The `echovault://` protocol handler gains a `?w=<px>` query: it resizes with Electron `nativeImage`, caches the JPEG on disk, and serves it; a small frontend `thumbUrl()` adds the query.

**Tech Stack:** Vue 3, Pinia, CSS `@property` + `color-mix`, Electron `nativeImage` (main process), vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-ui-overhaul-design.md` §5.3 (dynamic colour), §5.5 (covers), Phase 4. Prior plans: foundation, shell-and-player (done).

## Global Constraints

- Colours are derived so text/UI stay legible: accent ≥ 3:1 against `--album-s0` (WCAG non-text), `--album-accent-contrast` chosen from black/white for ≥ 4.5:1 against the accent. Album theme is a dark scheme (`data-scheme="dark"`), text tokens stay as Obsidian's.
- `--album-*` tweens use `@property` + `transition` with `var(--dur-hero)`/`var(--ease-out)`; reduced motion resolves to 0ms automatically.
- Thumbnail widths are snapped to the allowed set `[64, 96, 128, 192, 256, 384, 512]` (round **up**; larger than 512 → original). Never trust the query: non-numeric/≤0 → original file.
- Protocol handler must keep working exactly as before for URLs without a query (WSL path fixup, `decodeURIComponent`, missing file → error −6).
- No new dependencies. No DB schema changes. Do not touch the scanner, audio engine or IPC contracts.
- Logging via `electron-log` (`"<module> :: <message>"`); no `console.log`.
- All user-facing strings via vue-i18n in BOTH `src/locales/en.json` and `ja.json`. Locale files are **CRLF**; insert keys with a newline-preserving edit (never `json.dump` the whole file). Keep other files at their base line endings (LF unless the base file is CRLF); when scripting edits with Python open files with `newline=""`.
- Frontend suite must stay green: `npx vitest run --project frontend` (baseline after Phase 3: 42 files / 429 tests). Backend tests that need `better-sqlite3` fail at baseline (native ABI); new backend tests here must NOT depend on it.

## Review Focus

- Cover missing, unreadable, or not an image (corrupt JPEG, 0 bytes): palette is `null`, album vars are removed, UI falls back to Obsidian values, no throw.
- Greyscale/near-black/near-white covers: accent is still legible (contrast clamp) and not NaN; surfaces never go pure-white.
- Rapid track skipping: a slow extraction for track A must not overwrite the colours of track B (stale result discarded).
- `?w=` with garbage (`abc`, `-5`, `99999`, `0`): serve the original, never crash, never write odd cache files.
- Thumbnail requested for an image already smaller than the target: serve the original (no upscaling, no cache file).
- Thumbnail source file changes (re-scan rewrites cover): the cache key includes mtime so a stale thumb is not served.
- Album theme selected but no track playing: obsidian-equivalent colours, not a blank/unstyled app.
- User accent colour set + Album theme: Album's accent wins and the swatches are visibly disabled with an explanation.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/backend/utils/coverThumb.js` | `parseCoverRequest(url)`, `snapWidth(n)`, `getThumbPath(filePath, width, deps)` |
| `src/main.js` | Protocol handler uses the two functions above |
| `src/frontend/utils/thumbUrl.js` | `thumbUrl(url, width)` |
| `src/frontend/utils/palette.js` | `paletteFromPixels`, `ensureContrast`, `contrastRatio`, `albumColors`, `extractPalette(url)` |
| `src/frontend/store/dynamicColor.js` | Palette state, `ambientEnabled`, writes `--album-*` |
| `src/frontend/styles/album.css` | `@property` registrations + transitions |
| `src/frontend/styles/themes.css` | Album theme block consumes `--album-*` |
| `src/frontend/components/AmbientBackground.vue` | Glow layer behind the content |
| `src/frontend/components/settings/SettingsAppearance.vue` | Ambient toggle, Album/accent note |

---

### Task 1: Thumbnail generation in the protocol handler

**Files:**
- Create: `src/backend/utils/coverThumb.js`, `src/backend/utils/coverThumb.test.js`
- Modify: `src/main.js` (protocol handler, `electron` import adds `nativeImage`)

**Interfaces:**
- Produces:
  - `ALLOWED_WIDTHS = [64, 96, 128, 192, 256, 384, 512]`
  - `snapWidth(n: unknown): number | null` — smallest allowed ≥ n; `null` for non-finite, ≤ 0, or > 512
  - `parseCoverRequest(url: string): { filePath: string, width: number | null }` — strips the `echovault://` scheme (same `substring(11)` convention), splits off `?query`, applies WSL `/C/…` → `C:/…` fixup, `path.normalize` then `decodeURIComponent` exactly as today, `width = snapWidth(Number(query.get("w")))`
  - `async getThumbPath(filePath: string, width: number, deps: { fs, nativeImage, cacheDir: string }): Promise<string>` — returns the thumb path (creating it) or `filePath` when no thumb is needed/possible. Cache name `sha1(filePath|mtimeMs|width).jpg` in `cacheDir`; writes via temp file + rename; never throws (returns `filePath` on any error).
- Consumes (in `main.js`): `app.getPath("userData")` for `cacheDir = path.join(userData, "covers", "thumbs")`.

- [ ] **Step 1: Failing tests** (`coverThumb.test.js`, node env, fake `fs` via an in-memory object or `vi.fn`s, fake `nativeImage` with `createFromBuffer` returning `{ isEmpty, getSize, resize, toJPEG }`):
  - `snapWidth(100) === 128`, `(64) === 64`, `(512) === 512`, `(513) === null`, `(0)`, `(-5)`, `(NaN)`, `("abc")`, `(undefined)` → `null`
  - `parseCoverRequest("echovault:///C:/m/a%20b.jpg?w=200")` → `{ filePath: "C:/m/a b.jpg"` (normalised for the platform) `, width: 256 }`
  - WSL form `echovault:///c/Users/x/a.jpg` → filePath starts with `C:`
  - no query → `width === null`; `?w=abc` → `null`
  - `getThumbPath`: image 1000px wide, width 256 → resize called with `{ width: 256 }`, `toJPEG(82)` written, returned path ends with `-256.jpg` and is inside `cacheDir`; second call with the file already cached → no `createFromBuffer` call (cache hit)
  - image 200px wide, width 256 → returns original `filePath`, nothing written
  - `createFromBuffer` returns `isEmpty() === true` → returns `filePath`
  - `fs.readFileSync` throws → returns `filePath` (no throw)
  - different `mtimeMs` → different cache filename
- [ ] **Step 2: Run to verify failure:** `npx vitest run --project backend src/backend/utils/coverThumb.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement** `coverThumb.js`; rewrite the protocol handler in `main.js` as `async (request, callback)`: `parseCoverRequest` → exists check (error −6 as today) → `const served = width ? await getThumbPath(filePath, width, { fs, nativeImage, cacheDir }) : filePath` → read and respond with mime from `served`'s extension (`.jpg` for thumbs). Ensure `cacheDir` is created lazily inside `getThumbPath` (`fs.mkdirSync(cacheDir, { recursive: true })`).
- [ ] **Step 4: Run tests → PASS;** then full backend project (record which files fail — must be only the pre-existing better-sqlite3 ones) and the frontend suite.
- [ ] **Step 5: Commit** `feat(covers): on-demand cached thumbnails via ?w= on the cover protocol`

---

### Task 2: Frontend thumbnail URLs

**Files:**
- Create: `src/frontend/utils/thumbUrl.js`, `src/frontend/utils/thumbUrl.test.js`
- Modify: `src/frontend/components/ui/Cover.vue` (+ `Cover.test.js`), `PlayerBar.vue`, `QueueSidebar.vue`, `NowPlayingPanel.vue`, `SideNav.vue` (call sites)

**Interfaces:**
- Produces: `thumbUrl(url: string | null | undefined, width: number): string` — returns `url` unchanged when falsy, when it is not an `echovault://` URL (e.g. `data:`/`blob:`/`http`), or when it already has a `?`; otherwise `${url}?w=${width}`.
- `Cover` gains prop `thumbWidth: Number` (default `0` = off); when `> 0` it displays `thumbUrl(src, thumbWidth)` and falls back to the **full** `src` if the thumbnail errors before using the default cover.
- Call sites: PlayerBar cover → 128; QueueSidebar thumbs → 96; NowPlaying up-next `Cover` → `:thumb-width="96"` and the big cover keeps the full image; SideNav playlist thumbs → 96.

- [ ] **Step 1: Failing tests:** `thumbUrl("echovault:///a.jpg", 96) === "echovault:///a.jpg?w=96"`; `thumbUrl("data:image/png;base64,xx", 96)` unchanged; `thumbUrl("echovault:///a.jpg?w=64", 96)` unchanged; `thumbUrl("", 96) === ""`, `(null)`, `(undefined)` → returned as-is (`""`/`null`/`undefined` respectively returns `""` for falsy: assert `thumbUrl(null, 96) === ""`). Cover: with `thumbWidth=96` and `src="echovault:///a.jpg"` the img `src` is `…?w=96`; after an `error` event the img shows the original `src`; after a second `error` it shows the default cover; `thumbWidth` omitted → src unchanged (existing tests stay green). PlayerBar/Queue/SideNav: existing tests stay green (assert nothing new beyond one PlayerBar test that the cover `img` src contains `?w=128` when `coverDataUrl` is an `echovault://` URL).
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** Failure ladder in `Cover`: a `stage` ref `0 → thumb, 1 → full src, 2 → fallback`; reset on `src` change.
- [ ] **Step 4: Run tests → PASS; full frontend suite green.**
- [ ] **Step 5: Commit** `feat(ui): use cover thumbnails in player bar, queue, sidebar and now-playing`

---

### Task 2b: Cover pixels over IPC

**Files:**
- Create: `src/backend/utils/coverPixels.js`, `src/backend/utils/coverPixels.test.js`, `src/backend/main/covers.js`
- Modify: `src/backend/main/ipcHandlers.js` (register), `src/backend/test-setup.js` (add `nativeImage` to the electron mock), `src/preload.js` (`getCoverPixels`), `src/frontend/test-setup.js` (`getCoverPixels: vi.fn()`)

**Interfaces:**
- Produces: `readCoverPixels(coverPath: string, { fs, nativeImage, coversDir: string, size?: number = 32 }): Uint8Array | null` — returns `size*size*4` RGBA bytes (converted from `toBitmap()` BGRA), or `null` when: the path is outside `coversDir` (after `path.resolve`), the file is missing, the image is empty, or anything throws. `registerCoverHandlers()` registers `ipcMain.handle("cover:pixels", (e, coverPath) => readCoverPixels(...))` with `coversDir = path.join(app.getPath("userData"), "covers")`. Preload: `window.api.getCoverPixels(coverPath) => ipcRenderer.invoke("cover:pixels", coverPath)`.

- [ ] **Step 1: Failing tests:** a 2×2 fake bitmap `[b,g,r,a …]` with `size: 2` returns the same pixels as `[r,g,b,a …]`; the fake image's `resize` is called with `{ width: 2, height: 2 }`; a path outside `coversDir` (e.g. `/etc/passwd`, or `coversDir + "/../x.jpg"`) returns `null` without touching `fs`; missing file → `null`; `isEmpty() === true` → `null`; throwing `createFromPath` → `null`.
- [ ] **Step 2: Run, verify failure** (`npx vitest run --project backend src/backend/utils/coverPixels.test.js`).
- [ ] **Step 3: Implement** the util, the handler module and the wiring.
- [ ] **Step 4: Run tests → PASS; frontend suite green; backend project: only the pre-existing better-sqlite3 files fail.**
- [ ] **Step 5: Commit** `feat(covers): cover pixels IPC for palette extraction`

---

### Task 3: Palette extraction and contrast

**Files:**
- Create: `src/frontend/utils/palette.js`, `src/frontend/utils/palette.test.js`

**Interfaces:**
- Produces (all colours are `{ r, g, b }` with integer 0–255 channels):
  - `contrastRatio(a: RGB, b: RGB): number` (WCAG 2.x)
  - `ensureContrast(fg: RGB, bg: RGB, min: number): RGB` — nudges `fg` toward white if `bg` is dark (toward black if `bg` is light) in steps until `contrastRatio ≥ min` or the extreme is reached
  - `paletteFromPixels(data: Uint8ClampedArray | number[]): { vibrant: RGB, muted: RGB, dark: RGB, avg: RGB } | null` — RGBA input; ignores pixels with alpha < 128; returns `null` for empty/fully transparent input. `vibrant` = weighted mean of the best 12-bucket hue group (pixel weight `saturation × (1 − |2·lightness − 1|)`); falls back to `avg` when total weight < 0.5 (greyscale); `muted` = 50% mix of `vibrant` and `avg`; `dark` = mean of the darkest quarter by luminance.
  - `albumColors(palette): { accent: RGB, accentContrast: RGB, s0: RGB, s1: RGB, s2: RGB, s3: RGB }` — surfaces use the vibrant hue at saturation 0.22 and lightness 0.075/0.105/0.14/0.18 (s0..s3); `accent = ensureContrast(vibrant, s0, 3)`; `accentContrast` = white or near-black (`#0b0b0b`), whichever has the higher contrast with `accent`, and that ratio is ≥ 4.5 (else pick the better one).
  - `async extractPalette(coverPath: string | null | undefined): Promise<ReturnType<typeof paletteFromPixels>>` — calls `window.api.getCoverPixels(coverPath)` (Task 2b), passes the RGBA bytes to `paletteFromPixels`; caches by path (including `null` results); resolves `null` when the path is falsy, the IPC returns `null`, or it rejects.

- [ ] **Step 1: Failing tests** (pure functions with synthetic pixel arrays):
  - 1024 solid red pixels `[220,30,30,255]` → `vibrant` red-dominant (`r > g && r > b`), not null
  - half blue / half grey → `vibrant` is blue-dominant (saturation weighting beats grey)
  - all-grey pixels → `vibrant` equals `avg` (greyscale fallback)
  - all-transparent / empty array → `null`
  - `contrastRatio({0,0,0},{255,255,255}) ≈ 21`; `ensureContrast` on a dark navy against near-black bg with min 3 returns colour with ratio ≥ 3; on a light bg moves darker
  - `albumColors` for red palette: `contrastRatio(accent, s0) ≥ 3`, `contrastRatio(accentContrast, accent) ≥ 4.5`, `s0` lightness ≪ `s3` (compare luminance `s0 < s1 < s2 < s3`); for pure-white-cover palette the result has no `NaN` and `s3` luminance < 0.1
  - `extractPalette(null)` → `null`; IPC mock returning `null` → `null`; IPC mock rejecting → `null`; two calls with the same path call the IPC once (cache)
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** Lightness/saturation via standard RGB↔HSL helpers (private).
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): palette extraction with enforced contrast`

---

### Task 4: Dynamic colour store, CSS properties and Album theme

**Files:**
- Create: `src/frontend/store/dynamicColor.js`, `src/frontend/store/dynamicColor.test.js`, `src/frontend/styles/album.css`
- Modify: `src/frontend/styles/themes.css` (album block), `src/frontend/assets/index.css` (import `album.css` after `themes.css`), `src/frontend/styles/themes.test.js` (album assertions), `src/frontend/App.vue` (instantiate the store)

**Interfaces:**
- Consumes: `extractPalette`, `albumColors` (Task 3); `usePlayerStore().currentTrack?.cover` (the cover file path).
- Produces `useDynamicColorStore()` → `{ palette: Ref<Palette|null>, ambientEnabled: Ref<boolean>, setAmbient(v: boolean): void }`. localStorage `ambient` (`"0"` = off, anything else/absent = on). On every change of `currentTrack?.cover` (immediate): extract the palette (stale results discarded via a monotonically increasing token) then write on `document.documentElement.style`: `--album-accent`, `--album-accent-contrast`, `--album-s0`, `--album-s1`, `--album-s2`, `--album-s3` as `rgb(r, g, b)`; when the palette is `null` remove all six.
- `album.css`: `@property` for the six variables (`syntax: "<color>"`, `inherits: true`, `initial-value` = Obsidian equivalents: accent `#3498db`, contrast `#ffffff`, s0 `#141311`, s1 `#1a1917`, s2 `#22201d`, s3 `#2b2925`), and `:root { transition: --album-accent var(--dur-hero) var(--ease-out), … all six }`.
- `themes.css` album block: `--surface-0..3: var(--album-s0..s3)`, `--surface-glass: color-mix(in srgb, var(--album-s0) 62%, transparent)`, `--accent: var(--album-accent) !important`, `--accent-contrast: var(--album-accent-contrast)`, other tokens unchanged from the current album block.

- [ ] **Step 1: Failing tests** (`dynamicColor.test.js`, mock `../utils/palette.js` `extractPalette` with a controllable promise; player store with audio mocks):
  - setting `player.currentTrack = { cover: "/c/a.jpg" }` with a red palette → after `flushPromises` the root style has all six `--album-*` set (accent string matches `^rgb\(`)
  - palette `null` → the six properties are removed
  - **stale result:** track A's extraction resolves *after* track B's → final root style reflects B
  - changing track to one without a cover removes the vars
  - `ambientEnabled` defaults true; `setAmbient(false)` stores `"0"`; stored `"0"` starts false
  - `themes.test.js`: album block contains `var(--album-s0)` and `--accent: var(--album-accent) !important`; `album.css` contains six `@property` declarations (`--album-accent`, `--album-accent-contrast`, `--album-s0`..`s3`)
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** In `App.vue` call `useDynamicColorStore()` for its side effect next to `useAccentStore()`.
- [ ] **Step 4: Run tests → PASS; full suite green; renderer build OK.**
- [ ] **Step 5: Commit** `feat(ui): album-driven dynamic colour and Album theme`

---

### Task 5: Ambient background

**Files:**
- Create: `src/frontend/components/AmbientBackground.vue`, `src/frontend/components/AmbientBackground.test.js`
- Modify: `src/frontend/App.vue` (mount inside `.main-layout`; make `.content-area` background transparent), `src/frontend/App.test.js`

**Interfaces:**
- Consumes: `useDynamicColorStore()` (`palette`, `ambientEnabled`).
- Produces: `<AmbientBackground />` — root `.ambient` (absolute, `inset: 0`, `pointer-events: none`, `aria-hidden`); class `on` only when `ambientEnabled && palette`. Two radial gradients built from `var(--album-accent)` via `color-mix` (≈ 26% top-right, ≈ 12% bottom-left); `opacity` transition `var(--dur-hero)`; sits below content (`z-index: 0`, content/sidebar above it).

- [ ] **Step 1: Failing tests:** palette null → no `on`; palette set + enabled → `on`; palette set + `setAmbient(false)` → no `on`; root has `aria-hidden="true"`. App: `.main-layout` contains exactly one `.ambient`.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** In `App.vue` CSS: `.content-area { background-color: transparent; position: relative; z-index: 1 }`, `.main-layout > .side-nav { position: relative; z-index: 1 }`.
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): ambient glow behind the content`

---

### Task 6: Appearance settings for ambient and Album mode

**Files:**
- Modify: `src/frontend/components/settings/SettingsAppearance.vue`, `src/frontend/components/settings/SettingsAppearance.test.js`, `src/locales/en.json`, `src/locales/ja.json`

**Interfaces:**
- Consumes: `useDynamicColorStore()` (`ambientEnabled`, `setAmbient`), `useThemeStore().themeId`.
- i18n keys: `settings.appearance.ambient.title` ("Ambient glow" / 「アンビエントグロー」), `.description` ("Tint the background with colours from the playing album" / 「再生中のアルバムの色で背景を彩ります」), `.toggle` ("Show ambient glow" / 「アンビエントグローを表示」), `settings.appearance.accent.albumNote` ("The Album theme uses colours from the current album, so the accent colour is set automatically." / 「アルバムテーマでは現在のアルバムの色が自動的に使われます。」).

- [ ] **Step 1: Failing tests:** an ambient switch exists and toggling it updates `useDynamicColorStore().ambientEnabled`; with theme `album` the accent grid has class `disabled`, the note is shown, and clicking a swatch does NOT change `accentStore.accentColor`; with another theme the note is absent and swatch clicks work.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement** (second `SettingCard` for ambient before motion; `.color-grid.disabled { opacity .4; pointer-events: none }`).
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): ambient glow setting and Album-theme accent note`

---

### Task 7: Final verification and docs

**Files:**
- Modify: `CLAUDE.md`, `docs/superpowers/specs/2026-12-12-ui-overhaul-design.md` (status line)

- [ ] **Step 1:** Run frontend suite, `npx vitest run --project backend` (list failing files; all must be the pre-existing better-sqlite3 ones), and the renderer build.
- [ ] **Step 2:** Grep: no leftover `extractCoverColor` regressions (PlayerBar tint still uses it); every new i18n key exists in both locales (key-set diff script); no `console.log` in new code.
- [ ] **Step 3:** CLAUDE.md: document `?w=` thumbnails, the `--album-*` variables and the Album theme; mark Phase 4 done in the spec status line; commit `docs: dynamic colour and cover pipeline notes`.

---

## Self-review notes

- Spec coverage (Phase 4): palette extraction + cache → T3; Album theme + tweening → T4; ambient backgrounds → T5; `Cover` uses thumbs and generated thumbnails → T1/T2; user control → T6. **Deviation (ledgered):** thumbnails are generated lazily in the protocol handler instead of in the scanner with a startup backfill — same result, works for existing libraries with no migration or startup scan, and is testable without the native SQLite module. Deferred: persisting bit depth/sample rate (needs a DB migration) so the Hi-Res badge can fire.
- Consistency: `--album-*` names, `extractPalette`/`albumColors`, `useDynamicColorStore` fields, `thumbUrl(url, width)` and `ALLOWED_WIDTHS` are used identically wherever referenced.
- Risk: `@property` + transition on `:root` repaints the app during the 600ms tween (acceptable; only on track change and only in Album theme/ambient). `!important` on the Album accent is deliberate so it beats the inline user accent.
