# Shell and Player (Phase 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace EchoVault's shell with the new layout: titlebar with navigation, collapsible icon-rail/library sidebar, floating glass player bar with a smooth scrubber and signal-path chip, and one tabbed right panel (Now Playing / Queue / Lyrics), with animated route and panel transitions.

**Architecture:** A small `layout` Pinia store is the single source of truth for which right panel is open and whether the sidebar is expanded (bridging the existing `player.showLyricsPanel` flag so current behaviour and tests keep working). `App.vue` becomes a CSS-grid shell whose column widths animate. Existing `QueueSidebar`/`LyricsPanel` gain an `embedded` prop and are hosted by a new `RightPanel`. Existing DOM class names and test hooks in `PlayerBar`, `SideNav`, `TopBar` are preserved; the work is restyle plus targeted additions.

**Tech Stack:** Vue 3 `<script setup>`, Pinia, vue-router, vue-i18n, lucide icons, vitest + @vue/test-utils; design-system tokens/primitives from the foundation plan (`styles/*.css`, `components/ui/*`).

**Spec:** `docs/superpowers/specs/2026-12-12-ui-overhaul-design.md` §5.5, §5.6 (this plan is its Phase 3). Foundation plan: `docs/superpowers/plans/2026-12-12-ui-foundation.md` (done).

## Global Constraints

- Use semantic tokens (`--surface-*`, `--text-*`, `--border-*`, `--accent*`, `--elev-*`, `--z-*`, `--dur-*`, `--ease-*`) in all new/changed CSS. Do not add new legacy-variable uses.
- Animate only `transform`/`opacity` (plus grid column widths for the shell as the spec allows); durations from `--dur-*`; everything must stop under `data-motion="reduced"` (tokens resolve to 0ms).
- Fonts: titles/headings that are display-level use `var(--font-display)`; time codes, counters and technical chips use `var(--font-mono)` / `.t-mono`.
- All user-facing strings via vue-i18n, added to BOTH `src/locales/en.json` and `src/locales/ja.json`. Locale files are edited with regex/text replacement preserving existing formatting (never `json.dump` the whole file).
- Python text-mode writes flip line endings on Windows: when scripting edits, open files with `newline=""` or edit with the Edit tool. Keep LF for files that are LF at base.
- No `console.log`; ESM only.
- Frameless window: the titlebar stays a `-webkit-app-region: drag` region; all interactive children get `no-drag`.
- Do not touch the audio engine (`store/player.js` playback logic), DB, IPC, ImmersiveMode or MiniPlayer (those are Phase 7).
- Existing tests must stay green: run `npx vitest run --project frontend` (baseline after the foundation plan: 35 files / 373 tests). Backend project failures are pre-existing (native ABI).
- Existing test hooks that must keep working: PlayerBar `.play-btn`, `.controls button` order (shuffle, prev, play, next, repeat), `.volume-slider` (native range input), `.progress-bar` with `dragging` class and mousedown-to-seek, `.time-elapsed`/`.time-remaining`, `.player-bar` inline style containing `--cover-tint-opacity`, `.track-utils button` (lyrics button last).

## Review Focus

- Right panel state: opening queue while lyrics is open (and vice versa) must show exactly one panel, and closing returns to a consistent state (no stuck-open empty panel).
- `player.showLyricsPanel` toggled directly by the PlayerBar lyrics button must be reflected by the panel tabs.
- Seek bar with `duration` 0 / NaN (nothing loaded): `--p` is 0, never `NaN`; clicking does not seek to NaN.
- Sidebar expanded state persists across restart, defaults sensibly (expanded) when nothing stored or the stored value is garbage.
- Signal chip with no current track, unknown format, or output device id no longer in `outputDevices`: renders nothing/“System default” without throwing.
- Back/forward buttons when there is no history: disabled, not erroring.
- Route transition when navigating rapidly or to the same route: no blank content area left behind.
- Japanese UI: every new key exists in `ja.json`.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/frontend/store/layout.js` | `panel`, `sidebarExpanded`, panel actions; bridges `player.showLyricsPanel` |
| `src/frontend/utils/signalPath.js` | `buildSignalPath(track, { eqEnabled, outputName })` → ordered stages |
| `src/frontend/components/ui/SignalChip.vue` | Format chip in the player bar + popover with the path |
| `src/frontend/components/NowPlayingPanel.vue` | Big cover, title/artist, format + path, up-next |
| `src/frontend/components/RightPanel.vue` | Tabs + hosts NowPlaying / Queue / Lyrics |
| `src/frontend/components/PlayerBar.vue` | Restyle: floating glass, transform-driven scrubber, chip |
| `src/frontend/components/SideNav.vue` | Rail ↔ expanded library pane, sliding active indicator |
| `src/frontend/components/TopBar.vue` | Titlebar: back/forward, search pill, window controls |
| `src/frontend/App.vue` | Grid shell, route transitions, layout-store wiring |
| `QueueSidebar.vue`, `LyricsPanel.vue` | Add `embedded` prop (strip own chrome) |

---

### Task 1: Layout store

**Files:**
- Create: `src/frontend/store/layout.js`, `src/frontend/store/layout.test.js`

**Interfaces:**
- Consumes: `usePlayerStore()` fields `showLyricsPanel: boolean`, action `toggleLyricsPanel()`.
- Produces `useLayoutStore()` returning:
  - `panel: ComputedRef<null|"now"|"queue"|"lyrics">` (`"lyrics"` when `player.showLyricsPanel`, else the stored base panel)
  - `sidebarExpanded: Ref<boolean>` (localStorage `sidebarExpanded`, `"0"` = collapsed, anything else/absent = expanded)
  - `setPanel(name: "now"|"queue"|"lyrics"|null): void` (for `"lyrics"` sets `player.showLyricsPanel = true` and base `null`; for other names sets `player.showLyricsPanel = false` and base = name)
  - `togglePanel(name): void` (closes if `panel === name`, else `setPanel(name)`)
  - `closePanel(): void`
  - `toggleSidebar(): void`

- [ ] **Step 1: Failing tests** in `layout.test.js` (pinia + player store, mock audio as other store tests do via `import "./player.audio-mocks.js"`):
  - initial `panel` is `null`, `sidebarExpanded` is `true`
  - `setPanel("queue")` → `panel === "queue"`, `player.showLyricsPanel === false`
  - `setPanel("lyrics")` → `panel === "lyrics"`, `player.showLyricsPanel === true`
  - with queue open, `setPanel("lyrics")` then `panel === "lyrics"`; `setPanel("queue")` → `panel === "queue"` and `showLyricsPanel === false` (exactly one panel)
  - `player.toggleLyricsPanel()` called directly while queue is open → `panel === "lyrics"`; toggling again → `panel === "queue"`
  - `togglePanel("queue")` twice → `panel === null`
  - `closePanel()` → `null` and `showLyricsPanel === false`
  - `toggleSidebar()` flips and writes `"0"`/`"1"` to localStorage; stored `"0"` → starts collapsed; stored `"garbage"` → expanded
- [ ] **Step 2: Run to verify failure:** `npx vitest run --project frontend src/frontend/store/layout.test.js` → FAIL (module missing).
- [ ] **Step 3: Implement** `store/layout.js` per the interface block (setup-store, `panel` is `computed`).
- [ ] **Step 4: Run tests → PASS; run full frontend suite → green.**
- [ ] **Step 5: Commit** `feat(ui): layout store for right panel and sidebar`

---

### Task 2: Signal path util and chip

**Files:**
- Create: `src/frontend/utils/signalPath.js`, `src/frontend/utils/signalPath.test.js`, `src/frontend/components/ui/SignalChip.vue`, `src/frontend/components/ui/SignalChip.test.js`
- Modify: `src/locales/en.json`, `src/locales/ja.json` (keys below)

**Interfaces:**
- Consumes: `describeFormat(track)` from `utils/audioFormat.js` (returns `{ label, tier, detail, codec }`); `usePlayerStore()` fields `currentTrack`, `eqEnabled`, `outputDeviceId`, `outputDevices` (`[{deviceId,label,...}]`).
- Produces:
  - `buildSignalPath(track, { eqEnabled: boolean, outputName: string }): Array<{ id: "source"|"eq"|"output", labelKey: string, value: string }>` — `source` value = `"<codec> <detail>"` trimmed (omit stage if codec unknown → returns `[]` for unknown/null track); `eq` stage present only when `eqEnabled`; `output` value = `outputName`.
  - `<SignalChip />` (no props; reads the player store): button showing `codec` + tier colour; clicking toggles a `Popover` listing stages. Renders nothing when `buildSignalPath` is empty.
- i18n keys: `signal.title` ("Signal path" / 「シグナルパス」), `signal.source` ("Source" / 「ソース」), `signal.eq` ("Equalizer" / 「イコライザー」), `signal.output` ("Output" / 「出力」), `signal.defaultDevice` ("System default" / 「システム既定」).

- [ ] **Step 1: Failing tests:**
  - `buildSignalPath({file_path:"a.flac",bitDepth:24,sampleRate:96000},{eqEnabled:false,outputName:"DAC"})` → ids `["source","output"]`, source value `"FLAC 24-bit / 96 kHz"`, output value `"DAC"`
  - same with `eqEnabled:true` → ids `["source","eq","output"]`
  - `buildSignalPath(null, …)` and `{file_path:"a.xyz"}` → `[]`
  - SignalChip: with a FLAC `currentTrack` mounts a button containing `FLAC`; clicking opens the popover showing the three stage values (stub teleport); with no `currentTrack` the root renders nothing (`html()` is `<!--v-if-->`); output name is the matching `outputDevices[].label`, falls back to the `signal.defaultDevice` string when `outputDeviceId` is `""` or not in the list.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement** both files; chip styling uses `FormatBadge`-like tier colours and `font-mono`.
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): signal path util and chip`

---

### Task 3: Player bar restyle

**Files:**
- Modify: `src/frontend/components/PlayerBar.vue` (template: scrubber fill + chip slot; style: full restyle), `src/frontend/components/PlayerBar.test.js` (add cases)

**Interfaces:**
- Consumes: `SignalChip` (Task 2), `useProgressBar`/`useVolumeControl` from `utils/playerUtils.js` (unchanged), `player.progress`.
- Produces: same emitted events (`toggle-queue`, `toggle-immersive-mode`, `open-equalizer`) and DOM hooks listed in Global Constraints.

- [ ] **Step 1: Failing tests** added to `PlayerBar.test.js`:
  - `.progress-fill` has no inline `width`; the `.progress-bar` root exposes `--p` equal to `player.progress` (set `player.progress = 0.25` → style contains `--p: 0.25`)
  - `player.progress = NaN` → `--p: 0`; `player.duration = 0` then mousedown on bar does **not** call `seekTo` with `NaN` (spy asserts every call arg is finite or no call)
  - a `.signal-chip` is rendered when `player.currentTrack = { file_path: "/a.flac", title: "t" }` and absent when `currentTrack` is null
  - the `.player-bar` still carries `--cover-tint-opacity` (existing test) and has class `floating`
- [ ] **Step 2: Run, verify failure** (inline width present; no `--p`; no chip).
- [ ] **Step 3: Implement.**
  - Scrubber: `.progress-bar` gets `:style="{ '--p': safeProgress }"` (`safeProgress` = finite clamp of `player.progress`); `.progress-fill` becomes a full-width element with `transform: scaleX(var(--p)); transform-origin: left; transition: transform 220ms linear` (transition removed while `.dragging`). Thumb moves with `translateX(calc(var(--p) * 100cqw))` using `container-type: inline-size` on `.progress-track`. Guard `useProgressBar.seek/seekToClientX` in `utils/playerUtils.js`: when `!(player.duration > 0)` return without seeking (add a test in `playerUtils.test.js`).
  - Chip: place `<SignalChip class="signal-chip" />` inside `.song-info` after `.song-details` (not inside `.controls` or `.track-utils`).
  - Style: `.playerbar-wrapper` floats (`margin: 0 var(--space-4) var(--space-4)`, `class floating` on `.player-bar`), `border-radius: var(--radius-xl)`, `background: var(--glass-bg)`, `backdrop-filter: var(--glass-blur)`, `box-shadow: var(--elev-3)`, `border: 1px solid var(--border-subtle)`; cover art 52px with `--radius-md` and `--elev-2`; title uses `--font-ui` weight 600, artist `--text-secondary`; time labels `font-mono`; play button 44px circle `background: var(--text-primary); color: var(--surface-0)` with spring press; cover-tint overlay retained; volume slider restyled (track `--border-strong`, filled `--accent`) via `--range-progress`; replace ad-hoc colours with tokens.
- [ ] **Step 4: Run tests → PASS; full suite green;** run `npx vite build -c vite.renderer.config.mjs --outDir <scratch>` → built OK.
- [ ] **Step 5: Commit** `feat(ui): floating glass player bar with smooth scrubber and signal chip`

---

### Task 4: Sidebar rail and library pane

**Files:**
- Modify: `src/frontend/components/SideNav.vue`, `src/locales/en.json`, `src/locales/ja.json`
- Create: `src/frontend/components/SideNav.test.js`

**Interfaces:**
- Consumes: `useLayoutStore()` (`sidebarExpanded`, `toggleSidebar`), `usePlaylistsStore()` (`playlists`, `loadPlaylists`), vue-router.
- Produces: `<SideNav />` (the old `collapsed` prop is removed; App no longer passes it). Root `aside.side-nav` has class `expanded` or `rail`; each nav link has `:title` (tooltip) and `aria-label`; an `.active-indicator` element moves via `transform: translateY()` to the active link; a `.collapse-toggle` button toggles the sidebar.
- i18n keys: `nav.collapse` ("Collapse sidebar" / 「サイドバーを閉じる」), `nav.expand` ("Expand sidebar" / 「サイドバーを開く」), `nav.filter.all` ("All" / 「すべて」), `nav.filter.playlists` ("Playlists" / 「プレイリスト」), `nav.yourLibrary` ("Your Library" / 「ライブラリ」).

- [ ] **Step 1: Failing tests** (`SideNav.test.js`, router with the real route paths, pinia, `window.api.getPlaylists` mock as `Playlists.test.js` does):
  - default mounts `expanded` and shows link labels; with `localStorage.sidebarExpanded = "0"` mounts `rail` and every `.nav-item` has a non-empty `title`
  - clicking `.collapse-toggle` flips `rail`/`expanded` and updates `useLayoutStore().sidebarExpanded`
  - on route `/songs` the link for `/songs` has `router-link-active`; `.active-indicator` exists; at `/` only the Home link is active (not all links)
  - playlists render in the library pane when expanded and are hidden in rail mode
  - filter chips: clicking the "Playlists" chip keeps playlists and hides nothing else here, i.e. it sets `aria-pressed="true"` on that chip and `"false"` on "All"
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** Expanded width 248px, rail width 72px (export both as CSS vars on `.side-nav`: `--sidebar-w`); sections become a flat primary nav (Home, All Songs, Artists, Library, Media) then a "Your Library" header with filter `Chip`s and the scrolling playlist list; remove collapsible section headers; icon + label `nav-item` with spring hover; `.active-indicator` is an `absolute` pill whose `translateY` is computed from the active link's `offsetTop` after `nextTick` on route change (measure in `onMounted` and a `watch(() => route.path)`); in rail mode labels are visually hidden and playlists show only thumbnails.
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): collapsible icon-rail sidebar with library pane`

---

### Task 5: Titlebar

**Files:**
- Modify: `src/frontend/components/TopBar.vue`, `src/locales/en.json`, `src/locales/ja.json`
- Create: `src/frontend/components/TopBar.test.js`

**Interfaces:**
- Consumes: vue-router (`router.back/forward`), existing search store and theme store.
- Produces: `<TopBar />` with `.nav-back` and `.nav-forward` buttons (`aria-label` from i18n, `disabled` when no history in that direction), a `.search-bar` pill with a `.kbd-hint` ("Ctrl K" / "⌘ K" by platform) that hides while focused or non-empty, existing `#global-search-input`, theme toggle, profile badge, settings, window controls (non-mac) unchanged in behaviour.
- i18n keys: `topbar.back` ("Back" / 「戻る」), `topbar.forward` ("Forward" / 「進む」).

- [ ] **Step 1: Failing tests:** back/forward buttons exist; with no history both are `disabled` (use `createMemoryHistory` router and navigate once → back disabled; after a second navigation back enabled; after `router.back()` forward enabled); clicking calls `router.back()`/`router.forward()` (spy); typing in `#global-search-input` hides `.kbd-hint`; `window.api.platform = "darwin"` → hint text contains `⌘`, otherwise `Ctrl`; pressing `Ctrl+K` (keydown on `document`) focuses `#global-search-input`.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** Track history position with `window.history.state?.position` (vue-router sets `position`) or an internal counter updated in `router.afterEach`; ensure `-webkit-app-region: no-drag` on all interactive elements; restyle with tokens (pill search `border-radius: var(--radius-full)`, `--surface-2`), window-control row unchanged. Add the Ctrl/Cmd+K handler in `onMounted` (cleaned up on unmount); App.vue's shortcut system (`focusSearch`) remains and must not double-fire (the new handler only handles the literal `Ctrl/Cmd+K` and calls `preventDefault`).
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): titlebar with history navigation and search pill`

---

### Task 6: Now Playing panel and right panel

**Files:**
- Create: `src/frontend/components/NowPlayingPanel.vue`, `src/frontend/components/RightPanel.vue`, `src/frontend/components/RightPanel.test.js`
- Modify: `src/frontend/components/QueueSidebar.vue`, `src/frontend/components/LyricsPanel.vue` (add `embedded` prop), `src/locales/en.json`, `src/locales/ja.json`

**Interfaces:**
- Consumes: `useLayoutStore()` (`panel`, `setPanel`, `closePanel`), `Tabs` (`modelValue: string`, `items: [{id,label}]`), `Cover`, `FormatBadge`, `SignalChip`, `usePlayerStore()`.
- Produces:
  - `QueueSidebar` and `LyricsPanel` accept `embedded: Boolean` (default `false`); when `true` they drop their own width/border/shadow/header close button and fill the container. Default behaviour is unchanged (existing `LyricsPanel.test.js` stays green). `QueueSidebar` stays driven by its `showQueue` prop; `LyricsPanel` by `player.showLyricsPanel`. In embedded mode `LyricsPanel` ignores `showLyricsPanel` and always renders its body (the tab decides visibility).
  - `NowPlayingPanel` (no props): large `Cover` (shared name `now-playing-cover`), title (display font), artist, `FormatBadge`, `SignalChip`, and "Up next" (next 3 queue tracks via `player.queue`/`player.currentIndex`, empty hint when none).
  - `RightPanel` (no props): renders when `layout.panel` is non-null; `Tabs` with ids `now|queue|lyrics` (labels i18n); selecting a tab calls `layout.setPanel(id)`; a close button calls `closePanel()`; body shows `NowPlayingPanel`, `<QueueSidebar embedded :show-queue="true" />`, or `<LyricsPanel embedded />` according to `layout.panel`.
- i18n keys: `panel.nowPlaying` ("Now Playing" / 「再生中」), `panel.queue` ("Queue" / 「キュー」), `panel.lyrics` ("Lyrics" / 「歌詞」), `panel.upNext` ("Up next" / 「次に再生」), `panel.nothingNext` ("Nothing queued" / 「キューは空です」), `panel.close` ("Close panel" / 「パネルを閉じる」).

- [ ] **Step 1: Failing tests** (`RightPanel.test.js`, shallow-mount children as other tests do):
  - `layout.panel === null` → root renders nothing
  - `layout.setPanel("queue")` → Tabs `modelValue` is `"queue"` and the QueueSidebar stub is rendered, not LyricsPanel/NowPlayingPanel
  - clicking the lyrics tab → `layout.panel === "lyrics"` and `player.showLyricsPanel === true`
  - `player.toggleLyricsPanel()` called externally → Tabs reflect `"lyrics"`
  - close button → `layout.panel === null`
  - NowPlayingPanel (separate describe, full mount): with `currentTrack` and queue of 5 shows title and exactly 3 up-next rows; with no next track shows the `panel.nothingNext` text; with null track renders without throwing
  - `LyricsPanel` with `embedded` and `showLyricsPanel=false` still renders its body (add to `LyricsPanel.test.js`); default unchanged.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** RightPanel root width fills its grid column (set by App); inner `.panel-inner` is fixed 380px wide so the column-width animation reveals it without reflowing contents; body scrolls.
- [ ] **Step 4: Run tests → PASS; full suite green.**
- [ ] **Step 5: Commit** `feat(ui): tabbed right panel with Now Playing`

---

### Task 7: Grid shell, route transitions, wiring

**Files:**
- Modify: `src/frontend/App.vue`, `src/frontend/components/PlayerBar.vue` (queue button toggles via layout store), `src/frontend/styles/motion.css` (route transition classes)
- Create: `src/frontend/App.test.js`

**Interfaces:**
- Consumes: `SideNav`, `TopBar`, `PlayerBar`, `RightPanel`, `useLayoutStore`, `ImmersiveMode`/`MiniPlayer`/`Toast`/`UpdateBanner` (unchanged).
- Produces: `.main-layout` is a CSS grid: `grid-template-columns: var(--sidebar-w, 248px) minmax(0, 1fr) var(--panel-w)` where `--panel-w` is `0px` when `layout.panel === null` else `380px`, with `transition: grid-template-columns var(--dur-slow) var(--ease-out)`; `--sidebar-w` follows `layout.sidebarExpanded` (248px / 72px). `PlayerBar`'s `toggle-queue` event now calls `layout.togglePanel("queue")` (App keeps listening to the event; remove `showQueue` ref and the old `QueueSidebar`/`LyricsPanel` mounts from App). `<router-view>` is wrapped in `<Transition name="route" mode="out-in">` (opacity 0↔1 and `translateY(8px)` over `var(--dur-fast)`/`var(--dur-base)`).
- Keyboard: `focusSearch` and `goToLibrary` shortcuts unchanged.

- [ ] **Step 1: Failing tests** (`App.test.js`; stub heavy children with `global.stubs`, real pinia/router/i18n; mount `App`):
  - with `layout.panel === null`, `.main-layout` style has `--panel-w: 0px`; after `layout.setPanel("queue")` it is `380px`
  - `sidebarExpanded=false` → `--sidebar-w: 72px`; true → `248px`
  - the PlayerBar stub emitting `toggle-queue` toggles `layout.panel` between `"queue"` and `null`
  - no `.queue-panel`/`.lyrics-panel` are mounted by App itself (RightPanel stub present once)
  - navigating from `/` to `/songs` renders the `/songs` component after the transition (use `Transition` stub `{ template: "<slot />" }` in tests) and never leaves `.content-area` empty
  - immersive mode toggle still hides `.main-layout` (class `immersive-active` on `#app`)
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** Remove App's duplicate scrollbar CSS (now in `base.css`); `.content-area` gets `padding: var(--space-5)` and `overflow-y: auto`; add `route-enter-active/leave-active` etc. classes to `motion.css`; the mobile `max-width: 768px` queue-dim rule is replaced by a single rule that overlays the panel (`position: absolute; right: 0`) at ≤ 900px.
- [ ] **Step 4: Run tests → PASS; full suite green; renderer build OK.**
- [ ] **Step 5: Commit** `feat(ui): grid shell with animated panels and route transitions`

---

### Task 8: Final verification and docs

**Files:**
- Modify: `CLAUDE.md` (architecture note on layout store/shell), `docs/superpowers/specs/2026-12-12-ui-overhaul-design.md` (mark Phase 3 done in a status line)

- [ ] **Step 1:** Run `npx vitest run --project frontend` (all green, count ≥ baseline 373 + new) and the renderer build.
- [ ] **Step 2:** Grep for leftovers: no remaining references to the removed `collapsed` prop or `showQueue` ref in `App.vue`; no new `console.log`; every new i18n key present in both locale files (a script that diffs the key sets of `en.json` and `ja.json` under `nav`, `topbar`, `panel`, `signal`).
- [ ] **Step 3:** Update CLAUDE.md and the spec status; commit `docs: shell and player phase notes`.

---

## Self-review notes

- Spec coverage (§5.5/5.6): floating glass player bar with signal chip and transform-driven scrubber → T2/T3; icon-rail + library pane sidebar with sliding indicator → T4; merged right panel with Now Playing/Queue/Lyrics → T1/T6; titlebar with history nav + search pill → T5 (command palette itself is Phase 6; the pill focuses the existing search); route transitions, panel springs/column animation → T7. Not here by design: shared-element transition into Immersive and Immersive restyle (Phase 7), `content-visibility`/thumbnail work (Phase 4).
- Consistency: `useLayoutStore` names (`panel`, `setPanel`, `togglePanel`, `closePanel`, `sidebarExpanded`, `toggleSidebar`) are used identically in T4, T6, T7; `buildSignalPath` signature identical in T2 and its consumers; `SignalChip` has no props everywhere.
- Risk: PlayerBar and SideNav DOM changes can break existing tests; each task lists the hooks that must be preserved and adds tests before changing markup.
