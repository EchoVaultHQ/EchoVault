# EchoVault UI Overhaul: Design

Date: 2026-12-12 · Status: approved. Phases 1–4, 5a/5b and 5c (shell polish: pure black, floating cards, sidebar dock) implemented on `feat/ui-overhaul`; Playlists body restructure, command palette (Phase 6) and Phase 7 pending

## 1. Intent

EchoVault looks like a beginner's app: generic dark/light themes, one font (Inter), flat accent swatches, scattered one-off styling, almost no motion, and no identity. Motion and responsiveness are not smooth. The goal is a player that feels as premium as Spotify, Apple Music and Tidal, with its own identity.

**Identity: "Audiophile × Cinematic".**
- *Cinematic:* large cover art, album-tinted ambient backgrounds, a display serif for titles, slow confident motion.
- *Audiophile:* precise, instrument-like details. Monospace for technical data (format, bit depth, sample rate, bitrate), a visible signal path, VU/meter-style motifs, tight alignment. "Lossless" is EchoVault's real differentiator, so the UI should show it.

## 2. Goals / non-goals / anti-goals

**Goals**
- A shared design system (tokens, type, motion, primitives) that every screen uses.
- 6 full themes plus dynamic album-art colour; new fonts; a new shell layout; new flows.
- Motion that feels physical (springs, shared-element transitions) and a UI that stays at 60fps with large libraries.
- Everything ships incrementally; the app works after every phase.

**Non-goals**
- No changes to the audio engine, DB schema, IPC contracts or the enhance pipeline.
- No new streaming/cloud features, no new playback features (except surfacing existing signal info).
- No framework swap (stay Vue 3 + Pinia + vue-i18n; no Tailwind/UI kit).

**Anti-goals (a failure even if it "works")**
- A themed re-skin that still looks generic.
- Motion that is decorative but janky, or that adds latency to clicks.
- Per-screen visual drift (each screen styled differently again).
- Regressions in keyboard shortcuts, i18n (en/ja), mini player, or existing tests.

## 3. Constraints

- Electron renderer (Chromium): View Transitions API, `linear()` easing, `@property`, `color-mix`, `oklch` are all available. No need for polyfills.
- Strict CSP: fonts must be bundled locally (use `@fontsource/*` packages, woff2). No remote font or image origins.
- All user-facing strings go through vue-i18n; add keys to `src/locales/en.json` and `ja.json`. Japanese needs a CJK fallback in every font stack.
- Logging via `electron-log`, no `console.log`.
- Frameless window: TopBar doubles as the drag region; keep that working.
- Existing tests (vitest component/store tests, playwright e2e) must stay green. Note: CLAUDE.md says "no tests wired up". That is stale; `npm test` runs vitest.
- Large libraries: lists must stay virtualised (`vue3-virtual-scroller` is already used).

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Polish pass on existing layout | Cheap, but leaves structure and inconsistency; would still look beginner |
| **B** | **Design-system foundation, then rebuild screens one by one** | Longest, but gives identity and consistency; ships incrementally |
| C | Full big-bang redesign | Most freedom, highest regression risk, nothing ships until the end |

**Chosen: B** (agreed with the user), with the identity "audiophile blended with cinematic".

## 5. Design

### 5.1 Tokens (foundation)

Replace the ad-hoc variables in `assets/index.css` with layered tokens, split into files under `src/frontend/styles/`: `tokens.css`, `themes.css`, `typography.css`, `motion.css`, `base.css`.

- **Primitive scales:** space (4px grid), radius, elevation (layered shadows + 1px inner highlight), z-index map, blur levels.
- **Semantic roles** (what components use, never raw colours): `--surface-0..3`, `--surface-glass`, `--text-primary/secondary/tertiary`, `--border-subtle/strong`, `--accent`, `--accent-contrast`, `--accent-soft`, `--focus-ring`, `--danger`, `--success`, `--meter-low/mid/peak`.
- Colours in `oklch()`. Accent tints, hover and pressed states derived with `color-mix` rather than JS (retire `hexToRgba` / `adjustBrightness` in `store/accent.js`).
- Density token (`--row-h`) for compact/comfortable lists.

### 5.2 Typography

All bundled via `@fontsource`, subset to Latin, `font-display: swap`; preload the two critical files.

| Role | Font | Use |
|---|---|---|
| Display | **Instrument Serif** (fallback: Fraunces) | Page titles, album/artist heroes, greeting, now-playing title |
| UI | **Geist Sans** (replaces Inter) | Everything else |
| Technical | **Geist Mono** | Time codes, format/bit-depth/sample-rate chips, track numbers, counters (tabular figures) |

Stacks end with `"Noto Sans JP", "Yu Gothic UI", "Meiryo", system-ui`. Defined type scale (display-xl/lg, title, body, caption, mono-sm) with tuned line-height and letter-spacing. Builder to confirm Instrument Serif's weight/italic coverage before committing; Fraunces is the fallback if it feels too thin at small sizes.

### 5.3 Themes

Theme = full token set, selected via `data-theme`. Theme store (`store/theme.js`) gains `themeId`, migrates the old `dark`/`light` value, and applies a short cross-fade when switching.

1. **Obsidian** (default dark): warm near-black, subtle noise, soft white text.
2. **Paper** (light): warm off-white, ink text, restrained accent.
3. **Amber** (VU meter): dark with amber/orange glow, analog-hi-fi feel.
4. **Midnight**: deep blue-black, cool cyan accent.
5. **OLED**: true black surfaces for OLED displays.
6. **Album** (dynamic): surfaces and accent derived live from the current cover.

Accent stays user-selectable (curated 10 swatches, shown as proper chips) except in Album mode. **Dynamic colour:** extract a palette from the cover on a canvas (downscaled to ~32px, quantised, pick vibrant + muted + dark), cache by track id, tween CSS variables over ~600ms. Contrast is enforced (clamp lightness so text meets WCAG AA).

### 5.4 Motion system

`motion.css` + a small `utils/motion.js`:
- **Tokens:** durations (instant 90ms, fast 160, base 240, slow 420, hero 600) and easings (`--ease-out-expo`, `--ease-spring` via CSS `linear()` spring curves, `--ease-in-out`).
- **Rules:** animate only `transform` and `opacity` (plus `clip-path`/`filter` sparingly); never width/height/top/left. `will-change` only during the animation. Everything honours `prefers-reduced-motion` and an in-app "Reduce motion" setting.
- **Set pieces:**
  - Route transitions: crossfade + 8px rise via `<router-view v-slot>` + `<Transition mode="out-in">`.
  - Shared-element: mini cover → expanded Now Playing → Immersive, via the View Transitions API (`view-transition-name` per cover).
  - Staggered entrance for shelves/grids (index-based delay, capped at ~12 items).
  - Press feedback (scale 0.97 spring) and hover lift on cards; play button morph (play↔pause).
  - Cover art crossfade on track change; ambient background crossfade.
  - Live meter: refine the existing `eq-bars` into a proper bouncing level meter tied to playback state.
  - Panels (queue, lyrics, now-playing) slide with spring; sidebar collapse animates width via `grid-template-columns` transition.
  - Skeleton shimmer for loading shelves/covers; toasts with spring in/out.

### 5.5 Responsiveness / performance

- **Progress bar:** drive with `transform: scaleX()` / a CSS variable updated in `requestAnimationFrame`, not reactive `width` bound to `currentTime` (this is the likely source of jank). Throttle store-driven re-renders of anything showing time.
- **Covers:** generate small thumbnails (e.g. 96/256px) in the scanner (`main/scanner.js`) next to the full image; grids use thumbs, heroes use full. `decoding="async"`, `loading="lazy"`, fixed aspect-ratio boxes to prevent layout shift.
- **Lists:** keep virtualisation; add `content-visibility: auto` on long non-virtual sections; stable keys.
- **Backdrop blur:** restrict `backdrop-filter` to small chrome (player bar, panels), not full-screen layers; pre-blurred cover for ambient backgrounds.
- **Perceived speed:** optimistic UI for like/queue/play; instant visual press state; skeletons instead of empty flashes; route components lazy-loaded where heavy (Settings, MediaManagement, Immersive).
- **Budget:** interactions respond in <100ms; scrolling a 10k-track list holds ≥55fps; verify with the Performance panel before/after (record baseline in Phase 0).

### 5.6 Layout (new shell)

```
┌ Titlebar (drag region · back/forward · ⌘K search pill · window controls) ┐
├────┬──────────────────────────────────────────────┬───────────────────┤
│Rail│ Content (ambient tinted bg, display-serif    │ Right panel:      │
│ +  │ headings, shelves, grids)                    │ Now Playing /     │
│Lib │                                              │ Queue / Lyrics    │
│    │                                              │ (tabs, one panel) │
├────┴──────────────────────────────────────────────┴───────────────────┤
│ Floating glass player bar: cover · title/artist · transport ·         │
│ [FLAC 24/96 · 2304kbps] signal chip · volume · queue · immersive      │
└──────────────────────────────────────────────────────────────────────┘
```

- **Sidebar:** replace collapsible text sections with a Spotify-style two-state sidebar: icon rail (always) that expands to a "Your Library" pane with pinned playlists, albums, artists, filter chips and sort. Active-item indicator slides between items.
- **Right panel:** merge `QueueSidebar`, `LyricsPanel` and a new Now Playing view into one tabbed, animated panel.
- **Player bar:** floating, rounded, glass, inset from the window edges; thicker scrubber on hover with a thumb; **signal-path chip** (format · bit depth/sample rate · output device) that opens a popover showing the path (source → EQ → output). Uses existing track metadata and the existing audio output info; no engine changes.
- **Immersive:** keep, restyle with display type, ambient colour, and shared-element entry; add lyrics-focused variant.

### 5.7 Screens

- **Home:** time-based greeting in display serif; shelves: *Jump back in*, *Recently added*, *Most played*, *Hi-Res library* (24-bit+), *Playlists*. Replace the current "now playing hero" (the player bar and right panel cover that).
- **Album / Artist detail pages:** large cover/hero with ambient tint, metadata line in mono (year · tracks · duration · format), play/shuffle/like, numbered track list with format badge. Library album grid links here.
- **Library / Songs / Artists / Playlists:** shared `Cover`, `TrackRow`, `ShelfRow`, `EntityCard` primitives; grid/list toggle; sticky sort/filter header; hover play overlay.
- **Search:** command palette (Ctrl/Cmd+K): tracks, albums, artists, playlists, and actions ("Go to Settings", "Switch theme", "Scan library"). Existing search page stays for full results.
- **Settings:** two-pane layout with a live theme preview; theme cards (mini mockups) instead of swatches; reduce-motion and density toggles.
- **Media management and Enhance:** adopt primitives; enhancement shows progress as a meter-style bar with before/after format chips.

### 5.8 New flows

1. First-run onboarding: welcome → pick folder → scanning progress with live cover mosaic → choose theme → Home.
2. Context menu on every track/album/artist (play next, add to queue, add to playlist, like, show in folder, enhance, edit info).
3. Command palette (above).
4. Drag-and-drop tracks onto sidebar playlists and into the queue (with drop-target animation).
5. Empty/error/loading states designed for every screen (illustrated, actionable).
6. Keyboard-first: visible focus ring, `?` shortcut overlay (data from `store/shortcuts.js`).

### 5.9 Shared primitives (`src/frontend/components/ui/`)

`BaseButton`, `IconButton`, `Chip`, `FormatBadge`, `Cover` (with fallback + skeleton + shared-element name), `TrackRow`, `EntityCard`, `Shelf`, `Slider` (scrubber/volume), `Popover`, `ContextMenu`, `Modal`/`Sheet`, `Tabs`, `Skeleton`, `EmptyState`, `Meter`. Existing `SettingCard`, `ToggleSwitch` migrate to tokens.

## 6. Phases (each independently shippable)

**Phase 0: Baseline (½ day).** Record Performance baselines (scrub, scroll 10k tracks, route change), screenshot every screen/theme for before/after, confirm `npm test` green.

**Phase 1: Foundation (2–3 days).** Add `styles/` token files, bundle fonts, rewrite theme store (`themeId`, migration, cross-fade), motion tokens + reduced-motion setting, map old variables to new semantic ones so existing screens keep working. Retire JS colour math. *Exit:* all screens render unchanged-but-themed; 6 themes selectable (Album stub).

**Phase 2: Primitives (3–4 days).** Build section 5.9 components with unit tests; replace icon-btn / accent-btn global classes; docs page (a hidden `/dev/ui` route) showing every primitive in every theme.

**Phase 3: Shell + player (4–5 days).** New titlebar, sidebar rail/library pane, floating player bar with transform-driven scrubber and signal chip, unified right panel (Now Playing/Queue/Lyrics), route transitions, panel springs. Update `PlayerBar.test.js` and related tests. *Highest-impact phase for "feels premium".*

**Phase 4: Dynamic colour + cover pipeline (2–3 days).** Palette extraction and cache, Album theme, ambient backgrounds, scanner thumbnails (backfill on startup for existing covers), `Cover` uses thumbs.

**Phase 5: Screens (6–8 days).** In order: Home → Album/Artist detail pages → Library/Songs/Artists → Playlists → Search results + command palette → Settings → Media management/Enhance.

**Phase 6: Flows (3–4 days).** Context menu, drag-and-drop, onboarding, empty/error states, shortcut overlay.

**Phase 7: Immersive + MiniPlayer + polish (3 days).** Restyle both, shared-element transitions, skeletons everywhere, motion audit, a11y pass (contrast, focus order, ARIA), perf re-measure against Phase 0, i18n completeness check (en/ja), update CLAUDE.md/SPEC.md.

Rough total: 4–5 weeks of focused work.

## 7. Testing and verification

- Unit tests for primitives, theme store (migration, apply), palette extraction (contrast clamp), motion util.
- Update existing component tests (PlayerBar, TrackList, Playlists, Home, Immersive, Lyrics) as markup changes; keep them green each phase.
- Playwright e2e smoke per phase: launch, navigate every route, play a track, switch each theme, toggle reduced motion.
- Visual check: screenshot matrix (screens × themes × en/ja) compared to Phase 0.
- Perf gate in Phase 7 against Phase 0 numbers.

## 8. Risks

- **Big scoped CSS files** (Playlists, MiniPlayer, Library) are costly to migrate; mitigate with the old→new variable alias layer so migration is incremental.
- **View Transitions + virtual scroller** can conflict (elements recycled); fall back to a plain crossfade when the source element is not mounted.
- **Dynamic colour contrast** on bright covers; enforce clamping and test with extreme covers.
- **Font weight/size** for Japanese; verify the CJK fallback does not break line-height.
- **Scope creep**: new flows (onboarding, drag-and-drop) can be cut in Phase 6 without affecting the rest.

## 9. Left to the builder

Exact palette values per theme, exact spring curves, final accent swatch set, whether Instrument Serif or Fraunces wins after in-app testing, scanner thumbnail sizes, and how to split Phase 5 into PRs.

## 10. Calls I made (not yet confirmed with the user)

- Geist replaces Inter; Instrument Serif for display.
- Six themes, named above, plus dynamic Album mode.
- Replacing the Home "now playing hero" with shelves.
- Floating player bar and merged right panel.
- Signal-path chip uses existing metadata only.
