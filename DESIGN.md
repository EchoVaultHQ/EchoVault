---
name: EchoVault
description: Cross-platform desktop lossless audio player with an obsidian listening-room aesthetic, editorial serif titles, and technical signal-path telemetry.
colors:
  crisp-white: "#ededed"
  zero-black: "#000000"
  chassis-dark: "#0a0a0a"
  chassis-mid: "#141414"
  chassis-raised: "#1a1a1a"
  muted-slate: "#a0a0a0"
  dim-slate: "#828282"
  hairline-dim: "#232323"
  hairline-strong: "#333333"
  meter-green: "#3fb67a"
  signal-live: "#3fcf6e"
  meter-amber: "#e5b84a"
  peak-coral: "#e5594a"
typography:
  display-xl:
    fontFamily: "Iowan Old Style, Charter, Georgia, Noto Serif, Noto Sans JP, Yu Gothic UI, Meiryo, serif"
    fontSize: "clamp(2.75rem, 5vw, 4.5rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.02em"
  display-lg:
    fontFamily: "Iowan Old Style, Charter, Georgia, Noto Serif, Noto Sans JP, Yu Gothic UI, Meiryo, serif"
    fontSize: "clamp(2rem, 3.4vw, 3rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Geist Sans, -apple-system, Segoe UI, Noto Sans JP, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.005em"
  body:
    fontFamily: "Geist Sans, -apple-system, Segoe UI, Noto Sans JP, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "Geist Sans, -apple-system, Segoe UI, Noto Sans JP, Yu Gothic UI, Meiryo, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.02em"
  mono:
    fontFamily: "Geist Mono, ui-monospace, SF Mono, Consolas, Noto Sans JP, Yu Gothic UI, Meiryo, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.01em"
    fontFeature: "tnum"
rounded:
  sm: "6px"
  md: "10px"
  lg: "16px"
  xl: "22px"
  full: "999px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.5rem"
  "6": "2rem"
  "8": "3rem"
  gutter: "8px"
components:
  button-primary:
    backgroundColor: "{colors.crisp-white}"
    textColor: "{colors.zero-black}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "9px 18px"
  button-primary-hover:
    backgroundColor: "#f6f6f6"
    textColor: "{colors.zero-black}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.crisp-white}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "9px 18px"
  button-secondary-hover:
    backgroundColor: "{colors.chassis-raised}"
    textColor: "{colors.crisp-white}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.muted-slate}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "9px 18px"
  button-danger:
    backgroundColor: "rgba(229, 89, 74, 0.16)"
    textColor: "{colors.peak-coral}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "9px 18px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.muted-slate}"
    rounded: "{rounded.full}"
    padding: "8px"
  chip:
    backgroundColor: "{colors.chassis-mid}"
    textColor: "{colors.muted-slate}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "6px 14px"
  chip-selected:
    backgroundColor: "{colors.crisp-white}"
    textColor: "{colors.zero-black}"
  search-input:
    backgroundColor: "{colors.chassis-mid}"
    textColor: "{colors.crisp-white}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    padding: "8px 16px"
  entity-card:
    backgroundColor: "{colors.chassis-mid}"
    textColor: "{colors.crisp-white}"
    rounded: "{rounded.lg}"
    padding: "12px"
  signal-chip:
    backgroundColor: "transparent"
    textColor: "{colors.meter-green}"
    typography: "{typography.mono}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  toggle-switch:
    backgroundColor: "{colors.chassis-raised}"
    rounded: "{rounded.full}"
    width: "52px"
    height: "28px"
    padding: "3px"
---

# Design System: EchoVault

## Overview

**Creative North Star: "The Hi-Fi Listening Room"**

EchoVault is built around the stillness and tactile precision of a dedicated listening room. Its interface recedes into a pure-black obsidian acoustic floor so album artwork, lossless audio telemetry, and editorial liner-note headings take center stage. Every region of the desktop shell—the fixed navigation rail, the scrolling library canvas, and the collapsible right-hand drawer—floats as a hairline-edged module separated by disciplined gutters, giving the workspace architectural calm without feeling sterile.

The system balances editorial warmth with instrument-grade discipline. Display headlines are set in classic serif typography (`Iowan Old Style`), while controls, track tables, and signal-path indicators rely on crisp `Geist Sans` and tabular `Geist Mono` readouts. Interactions feel spring-loaded and mechanical: active pills glide across rails, sliders expand on contact, and theme transitions bloom from the point of interaction while honoring reduced-motion preferences.

EchoVault explicitly rejects loud neon streaming clutter, heavy diffuse drop shadows, and promotional banners. Color is earned—reserved for album artwork, active playback states, and real audio-quality indicators rather than decorative chrome.

**Key Characteristics:**
- Pure-black (`#000000`) canvas hosting hairline-bordered floating shell modules separated by `8px` gutters.
- Monochrome default (`obsidian`) palette where high-contrast white (`#ededed`) leads interactive focus and color is reserved for audio meters, status states, and cover art.
- Editorial serif display titles paired with `Geist Sans` UI controls and tabular-nums `Geist Mono` signal telemetry.
- Ambient lifted elevation built from 1px hairline rings, subtle top-edge inner highlights, and deep grounded shadows.
- Spring-loaded instrument controls (`--ease-spring`) animating strictly `transform` and `opacity`.

## Colors

The default `obsidian` palette pairs a zero-light black canvas with stepped dark-chassis neutrals, crisp monochrome accents, and calibrated VU-meter semantics for audio quality and system status.

### Primary
- **Crisp White** (`#ededed`, `--accent`, `--text-primary`): Primary text, active navigation icons, selected chips, and primary action button fills on dark surfaces; pairs with Zero Black (`#000000`, `--accent-contrast`) for foreground contrast.

### Secondary
- **Meter Green** (`#3fb67a`, `--meter-low`): Lossless audio tier badges (`FLAC`, `ALAC`, `WAV`) and nominal audio-meter range.
- **Signal Live** (`#3fcf6e`, `--success`, `--live`): Active live status dots, completion confirmations, and healthy engine indicators.
- **Meter Amber** (`#e5b84a`, `--meter-mid`): Hi-Res audio tier badges (`24-bit` / `>48 kHz`) and mid-range meter thresholds.
- **Peak Coral** (`#e5594a`, `--danger`, `--meter-peak`): Destructive actions, error states, and peak/clipping audio-meter warnings.

### Neutral
- **Zero Black** (`#000000`, `--surface-0`, `--accent-contrast`): Pure-black application canvas behind the floating shell cards and contrast ink on Crisp White fills.
- **Chassis Dark** (`#0a0a0a`, `--surface-1`): Primary floating shell cards (content area, side rail, right panel) and subtle glass surfaces.
- **Chassis Mid** (`#141414`, `--surface-2`): Raised cards, search bar, filter chips, keyboard keycaps, and hovered entity cards.
- **Chassis Raised** (`#1a1a1a`, `--surface-3`): Active sliding tab/rail indicators, secondary button hover fills, and tooltip surfaces.
- **Muted Slate** (`#a0a0a0`, `--text-secondary`): Secondary metadata, artist subtitles, inactive icon buttons, and resting chip labels.
- **Dim Slate** (`#828282`, `--text-tertiary`): Section counters, uppercase eyebrows, placeholders, and hairline technical captions.
- **Hairline Dim** (`#232323`, `--border-subtle`): Default 1px borders framing shell modules, list dividers, and resting chips.
- **Hairline Strong** (`#333333`, `--border-strong`): Interactive borders on secondary buttons, keycaps, slider tracks, scrollbars, and hovered cards.

*Multi-theme architecture:* All components consume semantic CSS custom properties (`--surface-*`, `--text-*`, `--border-*`, `--accent*`, `--meter-*`) switched via `:root[data-theme]` and `:root[data-scheme="dark"|"light"]`. Sibling themes include `paper` (warm light `#f6f3ee` / `#6c5ce7`), `amber` (warm tube-amp dark `#0d0906` / `#e8a24a`), `midnight` (deep slate `#0a0e17` / `#22d3ee`), `oled` (true-black `#000000` / `#3498db`), and dynamic `album` (smoothly tweened via CSS `@property --album-*` from the currently playing cover).

### Named Rules
- **The Earned Color Rule.** Keep chrome neutral across all surfaces and reserve chromatic hues for album artwork, active playback states, and audio-tier telemetry (`--meter-low`, `--meter-mid`, `--meter-peak`). Audit: removing cover art from any primary view should leave a calm monochrome composition punctuated only by audio-status badges.
- **The Semantic Token Rule.** Never hardcode hex values or branch on theme IDs inside components; always reference `--surface-*`, `--text-*`, `--border-*`, and `--accent*`, keying light/dark adjustments strictly on `:root[data-scheme]`.

## Typography

**Display Font:** `Iowan Old Style` (falling back to `Charter`, `Georgia`, CJK system faces, `serif`) — brings the warmth and authority of archival vinyl liner notes to page titles and hero headers.
**Body / UI Font:** `Geist Sans` (bundled via `@fontsource/geist-sans`) — clean neo-grotesque legibility for track rows, controls, and dense metadata.
**Label / Telemetry Font:** `Geist Mono` (bundled via `@fontsource/geist-mono`) — fixed-width technical clarity with `tabular-nums` for durations, bitrates, sample rates, counters, and keyboard hints.

### Hierarchy
- **Display XL** (`400`, `clamp(2.75rem, 5vw, 4.5rem)`, line-height `1.02`, tracking `-0.02em`, `.t-display-xl`): Full-bleed hero titles and immersive displays.
- **Display LG / Page Title** (`400`, `clamp(2rem, 3.4vw, 3rem)` or `clamp(2.25rem, 3.6vw, 3.25rem)` in `PageHeader`, line-height `1.05–1.08`, tracking `-0.015em` to `-0.02em`, `.t-display-lg`): Primary screen titles and settings section headers.
- **Title** (`600`, `1.125rem` / `18px`, line-height `1.3`, tracking `-0.005em`, `.t-title`): Shelf headings, panel headers, and modal titles.
- **Body** (`400`, `0.875rem` / `14px`, line-height `1.5`, `.t-body`): Track names, descriptions (constrained to `56ch` max measure in settings), button labels, and chip text.
- **Caption** (`500`, `0.75rem` / `12px`, line-height `1.4`, tracking `0.02em`, `.t-caption`): Supporting labels, section eyebrows, and popover titles.
- **Mono Telemetry** (`400–600`, `0.68rem–0.75rem`, line-height `1.4`, tracking `0.01em–0.06em`, `font-variant-numeric: tabular-nums`, `.t-mono`, `.label-mono`): Timestamps, `section / 02` counters, codec badges, keycap hints (`11px`), and stat-tile numerals (`1.75rem` / `28px`, weight `600`).

### Named Rules
- **The Liner-Note Pairing Rule.** Pair every serif `PageHeader` title (`--font-display`, weight `400`) with a lowercase or structured mono metadata line (`--font-mono`, `0.75rem`, `--text-tertiary`) so editorial warmth is immediately anchored by technical precision.

## Layout

EchoVault uses a three-column desktop shell (`App.vue`) floating over the Zero Black (`--surface-0`) canvas:

- **Shell Grid:** `grid-template-columns: calc(var(--sidebar-w, 64px) + 8px) minmax(0, 1fr) calc(var(--panel-w, 0px) + var(--panel-gap, 0px))`. The `8px` (`--gutter`) separation lives inside the tracks so opening or closing the `380px` right panel (`Now Playing`, `Queue`, `Lyrics`) animates smoothly over `420ms` (`--dur-slow`, `--ease-out`).
- **Fixed Icon Rail:** `SideNav` holds a constant `64px` width (`--sidebar-w`)—a top group of route icons, a `22px` horizontal hairline divider, a vertically scrolling playlist-cover stack with soft edge masking, and a pinned link to all playlists.
- **Content Scroll Container:** `.content-area` uses `24px` (`--space-5`) internal padding and serves as the single main vertical scroll container; `box-sizing: border-box` is enforced globally so shell cards never overflow their grid tracks.
- **Spacing Rhythm (4px base grid):** `4px` (`--space-1`), `8px` (`--space-2` / `--gutter`), `12px` (`--space-3`), `16px` (`--space-4`), `24px` (`--space-5`), `32px` (`--space-6`), `48px` (`--space-8`).
- **Layering Stack:** Player/top bar (`--z-bar: 20`), side/right panels (`--z-panel: 30`), tooltips (`40`), overlays/dialogs (`--z-overlay: 100`), and toasts (`--z-toast: 200`).
- **Observed Breakpoints:** `640px` (compact engine card stacking), `700px` (immersive mode compact layout), `760px` (settings sidebar collapse), `768px` (media, playlists, queue, and lyrics compact views), `900px` (narrow shell & library grid compaction), and `1024px` (immersive split-pane threshold).

## Elevation & Depth

Depth in EchoVault is **Ambient Lifted**: surfaces sit dark and quiet at rest, separated by crisp 1px hairline rings and subtle top-edge inner highlights rather than heavy drop shadows. Hovering or floating a module lifts it cleanly (`translateY(-2px)` to `-3px`) and deepens its ambient shadow.

### Shadow Vocabulary
- **Raised Hairline (`--shadow-raised`):** `0 0 0 1px rgba(255, 255, 255, 0.07), 0 1px 2px rgba(0, 0, 0, 0.4), 0 6px 16px -6px rgba(0, 0, 0, 0.6)` — resting state for raised cards, stat tiles, search bar, and sliding tab/rail indicators.
- **Floating Hover (`--shadow-float`):** `0 0 0 1px rgba(255, 255, 255, 0.08), 0 12px 32px -8px rgba(0, 0, 0, 0.7)` — hovered cards, entity cards on lift, and floating tooltips.
- **Shell Card Shadow:** `0 12px 32px -16px rgba(0, 0, 0, 0.8)` paired with `1px solid var(--border-subtle)` and `86%` translucent `--surface-1` — grounds the three primary shell modules over `AmbientBackground`.
- **Layered Elevation (`--elev-1`, `--elev-2`, `--elev-3`):** Stepped ambient shadows with a `1px` top inner highlight (`inset 0 1px 0 rgba(255, 255, 255, 0.04–0.06)`) used for glass cards in light mode, popovers, and modal surfaces.
- **Glass Chrome (`--glass-blur`):** `blur(20px) saturate(1.2)` over `70–72%` surface tint (`--surface-glass` / `.glass-card`) for translucent player chrome and Enhance Studio cards.

### Named Rules
- **The Hairline-First Elevation Rule.** Always pair dark-mode shadows with a `1px` edge definition (`rgba(255, 255, 255, 0.07–0.08)` ring or `--border-subtle`) because shadows alone disappear on pure-black (`#000000`) and `#0a0a0a` surfaces.

## Shapes

Corner geometry follows a strict functional hierarchy from technical badges up to architectural shell modules:

- **Technical & Micro (`6px`, `--radius-sm`):** `SignalChip`, `FormatBadge`, keyboard keycaps (`.kbd`), and compact tooltips—crisp enough to read as instrument labels.
- **Media & Inputs (`10px`, `--radius-md`):** Album cover thumbnails, playlist cover tiles in `SideNav`, tinted stat `.icon-chip` badges, and settings `.text-input` fields.
- **Modules & Cards (`16px`, `--radius-lg`):** Primary shell panels (`.content-area`, `.right-panel`), `EntityCard`, `StatTile`, `.card-raised`, and `.glass-card`.
- **Large Overlays (`22px`, `--radius-xl`):** Dialogs and elevated floating panels.
- **Interactive Pills & Stadiums (`999px`, `--radius-full`):** `BaseButton`, `IconButton`, `Chip`, `Tabs` container and sliding indicator, `ToggleSwitch`, `Slider` track, `TopBar` search bar, and the `SideNav` stadium rail (`border-radius: 32px`). Circular (`50%`) geometry is reserved for artist covers (`EntityCard round`), floating play buttons (`44px`), toggle knobs (`22px`), slider thumbs (`12px`), and status dots (`6–7px`).

## Components

Controls follow a **spring-loaded instrument** feel: pill-shaped interactive targets that respond immediately with `--ease-spring` scale feedback (`0.92–0.97` on press) and crisp hairline borders.

### Buttons (`BaseButton` & `IconButton`)
Tactile pill controls with spring press feedback and clear visual hierarchy.
- **Shape & Padding:** Full pill (`999px`), `font-weight: 600`. Sizes: `sm` (`6px 12px`, `0.75rem`), `md` (`9px 18px`, `0.875rem`), `lg` (`12px 26px`, `1rem`). `IconButton` uses circular `999px` with `8px` padding.
- **Variants:**
  - *Primary:* `--accent` fill, `--accent-contrast` ink, `inset 0 1px 0 rgba(255, 255, 255, 0.2)` top sheen; hover shifts to `--accent-hover`.
  - *Secondary:* Transparent fill, `1px solid var(--border-strong)`, `--text-primary` ink; hover fills `--surface-3`.
  - *Ghost:* Transparent fill, `--text-secondary` ink; hover fills `--accent-soft` and brightens to `--text-primary`.
  - *Danger:* `16%` `--danger` tint fill, `45%` `--danger` border, `--danger` ink; hover intensifies to `26%` tint.
- **States:** Active press scales to `0.97` (`0.92` on `IconButton`) via `--ease-spring`; focus uses `2px solid var(--focus-ring)` with `2px` offset; disabled/loading reduces opacity to `0.55` (`0.4` on `IconButton`) with default cursor and inline `1em` spinner when loading.

### Filter Chips (`Chip`)
Compact toggle pills for filtering and tag selection.
- **Anatomy:** `999px` radius, `6px 14px` padding, `--surface-2` background, `1px solid var(--border-subtle)`, `--text-secondary` (`0.875rem`, weight `500`), optional inline remove (`×`) button.
- **States:** Hover shifts to `--surface-3` and `--text-primary`; active scales to `0.96`; selected inverts to `--accent` fill with `--accent-contrast` text and transparent border.

### Segmented Tabs (`Tabs`)
Sliding-pill segmented control for view switching.
- **Anatomy:** Outer `999px` track on `--surface-1` with `4px` padding and `inset 0 0 0 1px var(--border-subtle)`. Individual tabs use `6px 14px` padding and `--text-tertiary` ink.
- **States:** Active tab brightens to `--text-primary` while a `--surface-3` pill with `--shadow-raised` glides underneath via `--ease-spring` (`240ms`). Supports `ArrowLeft` / `ArrowRight` keyboard navigation.

### Sliders & Switches (`Slider`, `ToggleSwitch`)
Precision playback scrubbing and binary configuration controls.
- **Slider:** `16px` hit target wrapping a `4px` `--border-strong` track (`999px`) that thickens to `6px` on hover/drag. Fill scales via `transform: scaleX(var(--p))` in `--accent`; a `12px` circular `--text-primary` thumb springs from `scale(0)` to `scale(1)` on hover/drag. Disabled state drops to `0.45` opacity.
- **ToggleSwitch:** `52px × 28px` pill on `--surface-3` (`inset 0 0 0 1px var(--border-strong)`) with `3px` padding and a `22px` circular knob. Active state fills `--accent`, translates the knob `24px` with `--ease-spring`, and switches knob ink to `--accent-contrast`. Pressing stretches the knob (`scaleX(1.2)`) for tactile squish. Disabled state drops to `0.5` opacity.

### Inputs (`TopBar` Search & Settings Text Input)
Low-glare recessed fields with crisp hairline focus rings.
- **TopBar Search Bar:** Full pill (`999px`), `max-width: 520px`, `8px 16px` padding, `--surface-2` fill, `1px solid var(--border-subtle)`, `--shadow-raised`, trailing monospace `.kbd-hint` shortcut badge (`0.68rem`). Focus-within adds `inset 0 0 0 1px var(--accent)`.
- **Settings Text Input:** `10px` radius (`--radius-md`), recessed `--surface-0` fill, `inset 0 0 0 1px var(--border-strong)`, `--text-tertiary` placeholder; focus transitions the inset ring to `1px var(--accent)`.

### Cards (`EntityCard`, `StatTile`, `.glass-card`)
Quiet resting surfaces that lift cleanly on interaction.
- **EntityCard:** `16px` radius (`--radius-lg`), `12px` padding (`--space-3`), transparent at rest with `1:1` square (or `50%` round for artists) cover art (`10px` radius, hairline ring + soft drop shadow), `0.875rem` semibold title, and `11px` `Geist Mono` subtitle. Hover reveals `--surface-2` fill, `--border-strong`, `--shadow-float`, `-3px` vertical lift, and slides a `44px` circular `--accent` play button up from `translateY(8px)`. Active press settles to `scale(0.98)`.
- **StatTile:** `16px` radius on `--surface-1` with `--shadow-raised`, `16px` padding, `36px` tinted `.icon-chip`, animated `1.75rem` tabular-mono counter, and `0.75rem` label. Hover lifts `-3px` and tilts the icon chip (`scale(1.12) rotate(-6deg)`).
- **Glass Card (`.glass-card`):** `16px` radius, `72%` `--surface-1` with `backdrop-filter: blur(20px) saturate(1.2)` and `1px solid var(--border-subtle)`, staggered `cardIn` entrance (`60ms` per card).

### Navigation (`SideNav` & `PageHeader`)
Fixed spatial anchors that keep orientation effortless.
- **SideNav:** `64px` stadium rail (`32px` radius) with `42px` circular nav links (`--text-secondary` → `--text-primary`), a sliding `--surface-3` active indicator carrying a `3px × 18px` `--accent` left tick, lowercase `Geist Mono` hover tooltips (`11px`), and a masked scrolling stack of `40px` playlist covers (`10px` radius).
- **PageHeader:** Flex row pairing a serif `.page-title` (`clamp(2.25rem, 3.6vw, 3.25rem)`) and mono `.page-meta` subtitle with a right-aligned `.page-actions` slot.

### Signature Audio Components (`SignalChip` & `FormatBadge`)
Audio-engineering telemetry chips that distinguish EchoVault from generic media players.
- **SignalChip:** Compact `6px`-radius monospace button (`2px 8px` padding, `0.68rem`, `0.06em` tracking) displaying the active codec (`FLAC`, `WAV`, `MP3`) with a `6px` dot for Hi-Res tiers. Clicking opens a `Popover` listing the vertical signal chain (`Source → EQ → Output`) connected by `7px` `--accent` stage nodes.
- **FormatBadge:** Non-interactive `6px`-radius uppercase badge (`2px 8px`, `0.75rem`, weight `600`) pairing tier label with monospace bit-depth/sample-rate detail.
- **Tier Coloring:** Standard lossy uses `--text-secondary` / `--border-strong`; Lossless uses `--meter-low` (`#3fb67a`) with `45%` border tint; Hi-Res uses `--meter-mid` (`#e5b84a`) with `55%` border tint and `10%` background fill.

## Do's and Don'ts

### Do:
- **Do** use semantic CSS tokens (`--surface-0` through `--surface-3`, `--text-primary/secondary/tertiary`, `--accent`, `--meter-*`) so every component adapts seamlessly across all 6 themes including dynamic `album` mode.
- **Do** animate strictly `transform` and `opacity` using `--dur-*` (`90ms`–`600ms`) and `--ease-out` / `--ease-spring` tokens so `:root[data-motion="reduced"]` and `prefers-reduced-motion` zero out motion automatically.
- **Do** pair `Geist Mono` with `font-variant-numeric: tabular-nums` (`.t-mono`) for all track durations, counts, sample rates, bitrates, and signal-path values so numbers never jitter during playback.
- **Do** compose new library or browse views from shared primitives (`PageHeader`, `Shelf`, `EntityCard`, `BaseButton`, `Chip`, `Tabs`) and keep `box-sizing: border-box` intact on shell cards.
- **Do** define dark-surface separation with 1px hairlines (`--border-subtle` or `--shadow-raised` ring) alongside ambient shadows.

### Don't:
- **Don't** introduce neon gradients, decorative promotional banners, or unmotivated chromatic accents into the chrome—keep the listening room quiet and monochrome by default.
- **Don't** apply heavy diffuse drop shadows without a 1px hairline border/ring on `#000000` or `#0a0a0a` surfaces.
- **Don't** expand `SideNav` width beyond its fixed `64px` rail (`--sidebar-w`) or mount queue/lyrics panels outside `RightPanel.vue`.
- **Don't** branch component CSS on specific theme IDs (such as `[data-theme="paper"]`); key light/dark overrides on `:root[data-scheme="light"]` or `:root[data-scheme="dark"]` instead.
- **Don't** use `Iowan Old Style` (`--font-display`) for dense track rows, buttons, or small labels—reserve it strictly for page titles and hero display headings (`≥ 2rem`).
