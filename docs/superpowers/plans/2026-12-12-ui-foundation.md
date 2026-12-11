# UI Foundation (Phases 1–2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build EchoVault's design-system foundation (tokens, fonts, six themes, motion system, shared UI primitives) without changing any screen's layout, so later plans can rebuild the shell and screens on top of it.

**Architecture:** New CSS layers in `src/frontend/styles/` define semantic tokens and per-theme values; an alias layer maps every legacy variable (`--bg-color`, `--text-color`, …) onto the new tokens so all existing components keep working untouched. The theme store gains a `themeId` and migrates the old `dark`/`light` value. Primitives live in `src/frontend/components/ui/` and are showcased on a dev-only `/dev/ui` route.

**Tech Stack:** Vue 3 `<script setup>`, Pinia, vue-i18n, vitest + jsdom + `@vue/test-utils`, `@fontsource/*` packages, plain CSS (`oklch`, `color-mix`).

**Spec:** `docs/superpowers/specs/2026-12-12-ui-overhaul-design.md` (this plan covers its Phase 1 and Phase 2 only. Shell/player, dynamic colour, screens, flows and polish get their own plans, written after this one lands.)

## Global Constraints

- Fonts are bundled locally via `@fontsource/*` (strict CSP, no remote origins): display **Instrument Serif**, UI **Geist Sans**, technical **Geist Mono**. Every font stack ends with `"Noto Sans JP", "Yu Gothic UI", "Meiryo", system-ui, sans-serif`.
- Themes (ids): `obsidian` (default dark), `paper` (light), `amber`, `midnight`, `oled`, `album` (dynamic; in this plan it only falls back to Obsidian values).
- Motion durations: instant 90ms, fast 160ms, base 240ms, slow 420ms, hero 600ms. Animate only `transform`/`opacity` (plus `clip-path`/`filter` sparingly). Honour `prefers-reduced-motion` and an in-app "Reduce motion" setting.
- All user-facing strings via vue-i18n; add every key to BOTH `src/locales/en.json` and `src/locales/ja.json`.
- No `console.log`; logging via `electron-log` tagged `"<module> :: <message>"` (renderer: `electron-log/renderer`).
- ESM in `src/`. Tests are colocated `*.test.js`, run with `npx vitest run --project frontend` (the `backend` project fails at baseline because `better-sqlite3` is built for Electron's ABI; ignore it).
- Do not change the audio engine, DB schema, IPC contracts or enhance pipeline.
- The frontend test project must be green at the end of every task (baseline: all frontend tests pass).

## Review Focus

- Existing users have `localStorage.theme` = `"dark"` or `"light"`: they must land on `obsidian`/`paper`, not a blank/unstyled app.
- `localStorage.theme` holds an unknown value (e.g. `"neon"` or a removed theme): fall back to the default, never leave `data-theme` unset.
- `index.html`/`renderer.js` pre-mount script sets `data-theme` before Vue mounts; it must use the new ids so there is no flash of wrong theme or white scrollbars.
- The OS has "reduce motion" on, or the user toggles it in-app: durations resolve to 0 and `withViewTransition` runs its callback synchronously (no hang waiting on a transition that never happens).
- Japanese UI: all new strings exist in `ja.json` (a missing key shows the raw key path).
- `Slider` receives `value` outside 0–1 or `NaN` (e.g. `duration` = 0 gives `0/0`): renders 0%, never `NaN%`.
- `Cover` gets a missing/broken `src`: shows the fallback, not a broken-image icon.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/frontend/styles/tokens.css` | Primitive scales (space, radius, elevation, z-index, type scale, font stacks) |
| `src/frontend/styles/themes.css` | Semantic colour tokens per `[data-theme]` |
| `src/frontend/styles/legacy-aliases.css` | Maps old variable names to new tokens |
| `src/frontend/styles/motion.css` | Duration/easing tokens, reduced-motion rules, shared keyframes |
| `src/frontend/styles/typography.css` | `@font-face`-free (fontsource) font application, type utility classes |
| `src/frontend/styles/base.css` | Resets, scrollbars, focus ring, `.icon-btn`/`.accent-btn` (moved from `index.css`) |
| `src/frontend/utils/themes.js` | Theme registry (ids, labels, scheme, preview colours) and `normalizeThemeId()` |
| `src/frontend/utils/motion.js` | `prefersReducedMotion()`, `withViewTransition()` |
| `src/frontend/store/theme.js` | Theme store (rewritten) |
| `src/frontend/store/motion.js` | `reduceMotion` setting store |
| `src/frontend/components/ui/*` | Primitives (Task 9–13) |
| `src/frontend/components/dev/UiGallery.vue` | Dev-only showcase at `/dev/ui` |

`assets/index.css` is reduced to imports of the files above.

---

### Task 1: Baseline check

**Files:** none modified.

- [ ] **Step 1: Run the frontend tests and record the result**

Run: `npx vitest run --project frontend`
Expected: all test files pass (note the exact test count; later tasks must not reduce passing tests).

- [ ] **Step 2: Commit the spec and this plan**

```bash
git add docs/superpowers
git commit -m "docs: UI overhaul design spec and foundation plan"
```

---

### Task 2: Theme registry and theme store

**Files:**
- Create: `src/frontend/utils/themes.js`, `src/frontend/utils/themes.test.js`
- Modify: `src/frontend/store/theme.js`, `src/frontend/store/theme.test.js`, `src/renderer.js:1-3`

**Interfaces:**
- Produces:
  - `THEMES: Array<{ id, labelKey, scheme: "dark"|"light", preview: { bg, surface, accent, text } }>` in order `obsidian, paper, amber, midnight, oled, album`
  - `DEFAULT_THEME_ID = "obsidian"`
  - `normalizeThemeId(value: unknown): string`: maps `"dark"`→`"obsidian"`, `"light"`→`"paper"`, any valid id → itself, anything else → `DEFAULT_THEME_ID`
  - `schemeOf(id: string): "dark"|"light"`
  - Store `useThemeStore()` returns `{ themeId, theme, scheme, setTheme(id), toggleTheme() }`. `theme` is kept as a computed alias of `scheme` (`"dark"|"light"`) so `TopBar.vue` and `ImmersiveMode.vue` keep working.
- DOM contract: `<html data-theme="<id>" data-scheme="dark|light">`. localStorage key `theme` stores the id.

- [ ] **Step 1: Write failing tests** in `utils/themes.test.js`:
  - `normalizeThemeId("dark") === "obsidian"`, `("light") === "paper"`, `("amber") === "amber"`, `("neon") === "obsidian"`, `(null) === "obsidian"`
  - `schemeOf("paper") === "light"`, `schemeOf("oled") === "dark"`
  - `THEMES.map(t => t.id)` equals the six ids in order; every entry has a `labelKey` starting `settings.appearance.themes.`.

  Rewrite `store/theme.test.js` cases: stored `"dark"` → `themeId` `"obsidian"` and `data-theme="obsidian"`, `data-scheme="dark"`; stored `"light"` → `"paper"`; stored `"neon"` → `"obsidian"`; no stored value + `matchMedia` dark → `"obsidian"`, light/absent → `"paper"`; `setTheme("amber")` updates `themeId`, localStorage `theme === "amber"`, both DOM attributes; `setTheme("bogus")` is ignored (state unchanged); `toggleTheme()` flips scheme: from `obsidian` → `paper`, from `paper` → `obsidian`, from `amber` → `paper`.

- [ ] **Step 2: Run to verify failure.** `npx vitest run --project frontend src/frontend/utils/themes.test.js src/frontend/store/theme.test.js` → FAIL (module missing / old behaviour).
- [ ] **Step 3: Implement** `utils/themes.js` per the interface block (preview colours: use the same hex as the Task 3 theme backgrounds/accents; copy from there when writing). Rewrite `store/theme.js` using it; `applyDom()` sets both attributes. Update the pre-mount snippet at the top of `renderer.js` to `normalizeThemeId(localStorage.getItem("theme"))` and also set `data-scheme`. Keep the matchMedia fallback behaviour from the old store.
- [ ] **Step 4: Run tests.** Expected: PASS, then `npx vitest run --project frontend` fully green (TopBar/other tests relying on `theme` still pass).
- [ ] **Step 5: Commit** `feat(ui): theme registry and themeId store with legacy migration`

---

### Task 3: Token, theme and alias stylesheets

**Files:**
- Create: `src/frontend/styles/{tokens,themes,legacy-aliases,motion,base}.css`, `src/frontend/styles/themes.test.js`
- Modify: `src/frontend/assets/index.css` (reduce to `@import` of the five files + nothing else), `src/renderer.js` (import order unchanged; still imports `index.css`)

**Interfaces:**
- Produces semantic tokens (defined per `[data-theme]` in `themes.css`): `--surface-0`, `--surface-1`, `--surface-2`, `--surface-3`, `--surface-glass`, `--text-primary`, `--text-secondary`, `--text-tertiary`, `--border-subtle`, `--border-strong`, `--accent`, `--accent-contrast`, `--accent-hover`, `--accent-soft`, `--focus-ring`, `--danger`, `--success`, `--meter-low`, `--meter-mid`, `--meter-peak`.
- `legacy-aliases.css` (on `:root`): `--bg-color: var(--surface-0)`, `--content-bg: var(--surface-0)`, `--side-nav-bg: var(--surface-1)`, `--footer-bg: var(--surface-1)`, `--topbar-bg: var(--surface-1)`, `--search-bar-color: var(--surface-2)`, `--text-color: var(--text-primary)`, `--muted-text: var(--text-secondary)`, `--border-color: var(--border-subtle)`, `--hover-bg: var(--accent-soft)`; `--accent`/`--accent-hover` are real tokens, not aliases.
- `tokens.css` keeps every existing scale name (`--space-*`, `--radius-*`, `--shadow-*`, `--font-size-*`, `--glass-*`) with the same values, and adds `--z-bar`, `--z-panel`, `--z-overlay`, `--z-toast` and `--elev-1..3` (layered shadow + inner 1px highlight).
- Theme values (oklch; pick exact numbers, constraints below):
  - obsidian: `--surface-0` L≈0.16 warm neutral; text-primary L≥0.93; accent default `#3498db`.
  - paper: warm off-white surfaces, ink text; accent default `#6c5ce7`.
  - amber: dark, default accent `#ff9f1c`, meter colours amber→red.
  - midnight: dark blue-black, default accent `#22d3ee`.
  - oled: `--surface-0: #000`.
  - album: copy of obsidian (placeholder until the dynamic-colour plan).
- Accent: `--accent` is set inline by the accent store when the user picks one; the theme CSS value is the default. `--accent-hover: color-mix(in oklch, var(--accent), white 15%)` (dark schemes) / `black 10%` (light), `--accent-soft: color-mix(in srgb, var(--accent) 20%, transparent)`, `--accent-contrast` chosen per theme (`#fff`, or near-black for amber).

- [ ] **Step 1: Write failing test** `styles/themes.test.js` (vitest, node fs read of `themes.css` and `legacy-aliases.css`):
  - for every `THEMES` id there is a `:root[data-theme="<id>"]` block in `themes.css` defining every semantic token listed above;
  - every legacy variable name found by grepping `src/frontend/**/*.{vue,css}` for `var\(--(bg-color|content-bg|side-nav-bg|footer-bg|topbar-bg|search-bar-color|text-color|muted-text|border-color|hover-bg)\b` is defined in `legacy-aliases.css`.
- [ ] **Step 2: Run to verify failure** (files missing).
- [ ] **Step 3: Implement** the five CSS files. Move the scrollbar rules, `.icon-btn`, `.accent-btn`, `img.icon` invert filter and `fadeIn` keyframes from `index.css` into `base.css`/`motion.css` unchanged in behaviour, but switch the scrollbar and filter selectors from `[data-theme="dark"|"light"]` to `[data-scheme="dark"|"light"]`. Grep the codebase for `data-theme="light"` / `data-theme="dark"` selectors in component styles (`ImmersiveMode.vue`, `TopBar.vue`, others) and change each to `data-scheme`. Add a `:focus-visible` ring using `--focus-ring` in `base.css`.
- [ ] **Step 4: Run** `npx vitest run --project frontend` → green. Then run `npm run start`, confirm the app renders in obsidian and, after `localStorage.theme="paper"` + reload, in paper with no unstyled areas (report what you saw).
- [ ] **Step 5: Commit** `feat(ui): semantic tokens, six themes, legacy alias layer`

---

### Task 4: Accent store on CSS colour math

**Files:**
- Modify: `src/frontend/store/accent.js`, `src/frontend/store/accent.test.js`

**Interfaces:**
- Consumes: Task 3 tokens (`--accent-hover`, `--accent-soft` derive from `--accent` in CSS).
- Produces: `useAccentStore()` returns `{ accentColor, accentColors, setAccent(hex) }` (unchanged API). `accentColors` becomes 10 entries (add `{key:"amber", value:"#ff9f1c"}`, `{key:"cyan", value:"#22d3ee"}`). Store only sets `--accent` on `documentElement`; `hexToRgba`/`adjustBrightness` are deleted.

- [ ] **Step 1: Update tests**: `setAccent("#27ae60")` sets `--accent` to `#27ae60` and localStorage; `--accent-hover` and `--hover-bg` are NOT set inline (`getPropertyValue(...) === ""`); `accentColors` has length 10 and contains the `green` entry; default remains `#3498db`; stored value is respected.
- [ ] **Step 2: Run, verify failure** (inline hover props still set; length 8).
- [ ] **Step 3: Implement.** Also add `accentNames.amber` / `accentNames.cyan` to `en.json` and `ja.json` (`settings.appearance.accent.accentNames`).
- [ ] **Step 4: Run** frontend suite → green.
- [ ] **Step 5: Commit** `refactor(ui): derive accent hover/soft in CSS`

---

### Task 5: Fonts and typography

**Files:**
- Modify: `package.json` (deps), `src/renderer.js:11-15` (font imports), `src/frontend/styles/tokens.css`
- Create: `src/frontend/styles/typography.css`, `src/frontend/styles/typography.test.js`

**Interfaces:**
- Produces tokens `--font-display`, `--font-ui`, `--font-mono` (stacks per Global Constraints) and classes `.t-display-xl`, `.t-display-lg`, `.t-title`, `.t-body`, `.t-caption`, `.t-mono` (the last with `font-variant-numeric: tabular-nums`). `html, body, #app` use `--font-ui`.

- [ ] **Step 1: Install**: `npm i @fontsource/instrument-serif @fontsource/geist-sans @fontsource/geist-mono` and `npm rm @fontsource/inter` only after grepping that nothing else imports it. Report any package name that does not resolve and use `@fontsource-variable/geist` / `@fontsource-variable/geist-mono` instead; for the display face fall back to `@fontsource/fraunces` if Instrument Serif is unavailable (spec §5.2).
- [ ] **Step 2: Failing test** `typography.test.js`: reads `renderer.js` source and asserts it imports no `@fontsource/inter`; reads `tokens.css` and asserts all three font tokens exist and each contains `"Noto Sans JP"`; asserts `typography.css` defines the six classes.
- [ ] **Step 3: Implement** the imports (display 400 + italic, UI 400/500/600/700, mono 400/500) in `renderer.js`, the tokens, and `typography.css`; change the global font-family in `base.css` to `var(--font-ui)`.
- [ ] **Step 4: Run** frontend suite green; `npm run start` and confirm Geist renders and Japanese (switch language) falls back without layout break (report what you saw).
- [ ] **Step 5: Commit** `feat(ui): bundle Instrument Serif, Geist, Geist Mono`

---

### Task 6: Motion system and reduce-motion setting

**Files:**
- Create: `src/frontend/utils/motion.js`, `src/frontend/utils/motion.test.js`, `src/frontend/store/motion.js`, `src/frontend/store/motion.test.js`
- Modify: `src/frontend/styles/motion.css`, `src/renderer.js` (apply `data-motion` pre-mount)

**Interfaces:**
- Produces:
  - `utils/motion.js`: `prefersReducedMotion(): boolean` (true if `matchMedia("(prefers-reduced-motion: reduce)")` matches OR `document.documentElement.dataset.motion === "reduced"`); `withViewTransition(update: () => void | Promise<void>): Promise<void>` (uses `document.startViewTransition` when available and motion is not reduced, otherwise runs `update` directly and resolves after it).
  - `store/motion.js`: `useMotionStore()` → `{ reduceMotion: Ref<boolean>, setReduceMotion(v: boolean) }`; persists localStorage `reduceMotion` (`"1"`/`"0"`); sets `data-motion="reduced"` / removes it on `<html>`.
  - `motion.css`: tokens `--dur-instant|fast|base|slow|hero`, `--ease-out`, `--ease-in-out`, `--ease-spring` (a `linear(...)` spring curve), and `:root[data-motion="reduced"] { --dur-*: 0ms }` plus the `@media (prefers-reduced-motion: reduce)` equivalent; keyframes `rise-in`, `fade-in`, `shimmer`, `meter-bounce`; utility classes `.anim-rise`, `.anim-fade`.

- [ ] **Step 1: Failing tests:** `prefersReducedMotion()` false by default, true when `data-motion="reduced"` set, true when matchMedia stub matches; `withViewTransition` calls `document.startViewTransition` (stubbed) exactly once and awaits `update` when motion is normal; with reduced motion it never calls `startViewTransition`, runs `update` once; with no `startViewTransition` support it runs `update` once; it resolves even if `update` throws (rejects with the error, no hang); store: default false, `setReduceMotion(true)` sets attribute + localStorage `"1"`, initial read from localStorage `"1"` sets attribute.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement.** Pre-mount snippet in `renderer.js` applies `data-motion` from localStorage.
- [ ] **Step 4: Run** frontend suite green.
- [ ] **Step 5: Commit** `feat(ui): motion tokens, reduced-motion setting, view-transition helper`

---

### Task 7: Appearance settings: theme cards and motion toggle

**Files:**
- Modify: `src/frontend/components/settings/SettingsAppearance.vue`, `src/locales/en.json`, `src/locales/ja.json`
- Create: `src/frontend/components/settings/SettingsAppearance.test.js`

**Interfaces:**
- Consumes: `THEMES`, `useThemeStore`, `useMotionStore`, `useAccentStore`, `ToggleSwitch` (existing component; check its props before use).
- i18n keys added: `settings.appearance.themes.{obsidian,paper,amber,midnight,oled,album}` (labels), `settings.appearance.themeMode.title/description` reworded to "Theme" / "Choose a look for the whole app", `settings.appearance.motion.title`, `.description`, `.reduce`.

- [ ] **Step 1: Failing tests** (mount with pinia + i18n like `Playlists.test.js` does): renders 6 theme cards; clicking the `amber` card calls `setTheme("amber")` (assert store `themeId`); the active card has class `active`; toggling the reduce-motion switch sets `useMotionStore().reduceMotion` true; each card shows its `preview` colours as inline background.
- [ ] **Step 2: Run, verify failure.**
- [ ] **Step 3: Implement** a grid of `ThemeCard` buttons (mini mock: preview bg, a surface bar, an accent dot, label) replacing the light/dark buttons; add the Motion `SettingCard`. Add en + ja strings (Japanese: Obsidian=オブシディアン, Paper=ペーパー, Amber=アンバー, Midnight=ミッドナイト, OLED=OLED, Album=アルバム; motion title=モーション, reduce=視覚効果を減らす).
- [ ] **Step 4: Run** frontend suite green; `npm run start`, open Settings → Appearance, switch all six themes and the language, report what you saw.
- [ ] **Step 5: Commit** `feat(ui): theme picker cards and reduce-motion toggle`

---

### Task 8: Format badge util and component

**Files:**
- Create: `src/frontend/utils/audioFormat.js`, `src/frontend/utils/audioFormat.test.js`, `src/frontend/components/ui/FormatBadge.vue`, `src/frontend/components/ui/FormatBadge.test.js`

**Interfaces:**
- Produces: `describeFormat(track): { label: string, tier: "hires"|"lossless"|"lossy"|"unknown", detail: string }` reading existing track fields. **First** inspect a track row from `src/backend/db/schema.sql` / `scanner.js` to find the real field names (codec/format, bitDepth/`bits_per_sample`, sampleRate, bitrate); if bit depth or sample rate aren't stored, `detail` falls back to what is (and report this gap). Rules: FLAC/WAV/ALAC/AIFF → lossless; lossless with bit depth ≥ 24 or sample rate > 48000 → `hires` with label `Hi-Res`; MP3/AAC/OGG → lossy; else unknown. `detail` e.g. `"24-bit / 96 kHz"` or `"320 kbps"`.
- `<FormatBadge :track />`: renders `label` + mono `detail`, class `tier-<tier>`.

- [ ] **Step 1: Failing tests:** FLAC 24/96 → `hires`, label `Hi-Res`, detail `24-bit / 96 kHz`; FLAC 16/44.1 → `lossless`, detail `16-bit / 44.1 kHz`; MP3 320 → `lossy`, detail `320 kbps`; track with no codec info → `unknown`, empty detail, component renders nothing; `null` track doesn't throw.
- [ ] **Step 2: Run, verify failure.** **Step 3: Implement.** **Step 4: Run, pass.**
- [ ] **Step 5: Commit** `feat(ui): FormatBadge and describeFormat`

---

### Task 9: Buttons and chips

**Files:**
- Create: `ui/BaseButton.vue`, `ui/IconButton.vue`, `ui/Chip.vue` and a `ui/buttons.test.js`

**Interfaces:**
- `BaseButton` props `variant: "primary"|"secondary"|"ghost"|"danger"` (default `secondary`), `size: "sm"|"md"|"lg"`, `loading: boolean`, `disabled: boolean`; default slot; emits native `click` only when neither `disabled` nor `loading`. Press feedback: `transform: scale(.97)` using `--ease-spring`/`--dur-fast`.
- `IconButton` props `label: string` (required → `aria-label` and `title`), `active: boolean`, `size: number` (default 20); slot for the icon.
- `Chip` props `selected: boolean`, `removable: boolean`; emits `click`, `remove`; `role="button"`, `aria-pressed` = `selected`.

- [ ] **Step 1: Failing tests:** primary variant has class `variant-primary`; click emits when enabled, not when `disabled` or `loading`; `IconButton` renders `aria-label`; `Chip` Enter/Space triggers click, `aria-pressed` reflects `selected`, remove button emits `remove` and not `click`.
- [ ] **Step 2–4: Fail, implement, pass.** Styles use only semantic tokens.
- [ ] **Step 5: Commit** `feat(ui): BaseButton, IconButton, Chip`

---

### Task 10: Cover and Skeleton

**Files:**
- Create: `ui/Cover.vue`, `ui/Skeleton.vue`, `ui/Cover.test.js`

**Interfaces:**
- `Cover` props `src?: string`, `alt: string` (default `""`), `size?: number|string` (CSS size; omitted = fills container), `radius: "sm"|"md"|"lg"|"full"` (default `md`), `sharedName?: string` (sets inline `view-transition-name`). Square via `aspect-ratio: 1`; `<img decoding="async" loading="lazy">`; shimmer skeleton shown until `load`; on `error` or no `src` shows `assets/images/default-cover.svg`.
- `Skeleton` props `width`, `height`, `radius`; shimmer via `--dur-*`/`shimmer` keyframes; static when motion reduced.

- [ ] **Step 1: Failing tests:** no `src` → fallback image rendered; `error` event on img swaps to fallback; `load` event removes the skeleton; `sharedName="cover-7"` → style contains `view-transition-name: cover-7`; `img` has `decoding="async"` and `loading="lazy"`.
- [ ] **Step 2–4: Fail, implement, pass. Step 5: Commit** `feat(ui): Cover and Skeleton`

---

### Task 11: Slider (transform-driven scrubber)

**Files:**
- Create: `ui/Slider.vue`, `ui/Slider.test.js`

**Interfaces:**
- Props: `modelValue: number` (0–1), `disabled`, `ariaLabel: string`, `step: number` (keyboard step, default `0.05`), `showThumb: "hover"|"always"` (default `hover`). Emits `update:modelValue` (continuous during drag), `change` (on release), `hover(fraction|null)`.
- Rendering: the fill is a full-width element with `transform: scaleX(var(--p))`, `transform-origin: left`; `--p` set via a CSS variable on the root element (not a reactive `width`). Value is clamped to [0,1], `NaN` → 0. `role="slider"`, `aria-valuemin/max/now` (0–100), arrow keys ±`step`, Home/End → 0/1. Pointer events with `setPointerCapture` for drag (works when the cursor leaves the bar).

- [ ] **Step 1: Failing tests:** `modelValue=0.5` → root style `--p` is `0.5`; `NaN`, `-1`, `2` → `0`, `0`, `1`; ArrowRight emits `update:modelValue` with `0.55` (from 0.5), Home emits `0`; pointerdown at 25% of the bar's `getBoundingClientRect` (stub width 200, left 0, clientX 50) emits `0.25`; `disabled` suppresses all emits; the fill element has no `style.width`.
- [ ] **Step 2–4: Fail, implement, pass. Step 5: Commit** `feat(ui): transform-driven Slider`

---

### Task 12: Structural primitives

**Files:**
- Create: `ui/Popover.vue`, `ui/Tabs.vue`, `ui/EmptyState.vue`, `ui/Meter.vue`, `ui/structural.test.js`

**Interfaces:**
- `Popover`: props `open: boolean`, `anchor?: HTMLElement|null`, `placement: "top"|"bottom"` (default `top`); emits `update:open` (false on Escape or outside click); teleports to `body`; rises in with `.anim-rise`; focus returns to anchor on close.
- `Tabs`: props `modelValue: string`, `items: Array<{ id: string, label: string }>`; emits `update:modelValue`; `role="tablist"`/`tab`, arrow-key navigation; an indicator element moves with `transform: translateX()` + width var.
- `EmptyState`: props `title`, `description?`; slots `icon`, `actions`.
- `Meter`: props `active: boolean`, `bars: number` (default 5); bars animate with `meter-bounce`, paused (class `paused`) when `!active` or motion reduced.

- [ ] **Step 1: Failing tests:** Popover emits `update:open=false` on Escape and on outside `mousedown`, not on inside; Tabs ArrowRight moves selection to next item and wraps; `aria-selected` correct; EmptyState renders title and named slots; Meter renders `bars` children and has class `paused` when `active=false`.
- [ ] **Step 2–4: Fail, implement, pass. Step 5: Commit** `feat(ui): Popover, Tabs, EmptyState, Meter`

---

### Task 13: Dev gallery and final verification

**Files:**
- Create: `src/frontend/components/dev/UiGallery.vue`
- Modify: `src/frontend/router/index.js` (add `{ path: "/dev/ui", component: () => import("../components/dev/UiGallery.vue") }` only when `import.meta.env.DEV`), `CLAUDE.md` (note: tokens in `styles/`, primitives in `components/ui/`, `/dev/ui` gallery; fix the stale "no tests" line to say `npm test` runs vitest and backend tests need an ABI-matching `better-sqlite3`)

**Interfaces:** Consumes every primitive from Tasks 8–12, `THEMES`, and the stores from Tasks 2/4/6. Gallery has a theme switcher row and renders each primitive in its states.

- [ ] **Step 1: Failing test:** `UiGallery.test.js` mounts the gallery and asserts it renders one `Cover`, one `Slider`, one `FormatBadge` per tier (`hires`, `lossless`, `lossy`), and 6 theme-switch buttons.
- [ ] **Step 2–3: Fail, implement.**
- [ ] **Step 4: Verify.** Run `npx vitest run --project frontend` (all green, count ≥ baseline from Task 1). Run `npm run start`; open `#/dev/ui`; cycle all six themes and both languages; toggle Reduce motion and confirm animations stop. Report what you saw, including anything off.
- [ ] **Step 5: Commit** `feat(ui): dev gallery and docs for the design system`

---

## Self-review notes

- Spec coverage: §5.1 tokens → T3/T4; §5.2 fonts → T5; §5.3 themes → T2/T3/T7 (Album dynamic extraction deferred to the dynamic-colour plan; stub only); §5.4 motion → T6; §5.9 primitives → T8–T12 (`TrackRow`, `EntityCard`, `Shelf`, `ContextMenu`, `Modal/Sheet` deliberately deferred to the screen/flows plans where their real usage defines them); §5.5/5.6/5.7/5.8, Phases 3–7 → later plans.
- Type consistency: `themeId`/`theme`/`scheme`, `normalizeThemeId`, `describeFormat`, `withViewTransition` named identically everywhere they're used.
- Not covered here (by design): scanner thumbnails, palette extraction, floating player bar, onboarding. Each gets a plan after this lands.
