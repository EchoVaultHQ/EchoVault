# UI Consistency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Every screen builds its titles, headers, buttons, sections, cards and dialogs from the same shared parts.

**Architecture:** Fix the shared tokens and `components/ui/` primitives first, then replace per-screen copies with them.

**Tech Stack:** Vue 3, scoped CSS with tokens, vitest, Playwright over CDP for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-25-ui-consistency-design.md`

## Global Constraints
- Control heights: `--control-sm: 28px`, `--control-md: 36px`, `--control-lg: 44px`.
- No new dependencies, no visual rebrand, no layout or navigation changes. Mini player untouched.
- User-facing strings in both `en.json` and `ja.json`.
- After each task: `npx vitest run --project frontend` passes and changed screens are screenshotted from the running app.
- No Claude co-author or attribution lines.

## Review Focus
- Long or Japanese titles in detail headers wrap instead of overflowing.
- Detail header with no cover or no tracks still renders; actions hidden or disabled as before.
- Narrow window: header actions wrap, nothing clips.
- Keyboard: focus ring visible on every replaced button; dialogs trap and restore focus.
- Light theme (Paper): header tint and buttons stay readable.

---

### Task 1: Serif titles on every OS
**Files:** `styles/tokens.css`, `styles/typography.test.js`, `DESIGN.md`
- [ ] Test: `--font-display` does not contain `system-ui`; it matches `/Georgia[\s\S]*"Noto Serif"[\s\S]*serif/`. Run, expect fail.
- [ ] Stack: `"Iowan Old Style", "Charter", "Georgia", "Noto Serif", "Noto Sans JP", "Yu Gothic UI", "Meiryo", serif`. Same in DESIGN.md. Run, expect pass. Commit.

### Task 2: One set of control heights
**Files:** `styles/tokens.css`, `ui/BaseButton.vue`, `ui/IconButton.vue`, `ui/Select.vue`, `ui/Tabs.vue`, `ui/Chip.vue`, `ui/buttons.test.js`
**Produces:** `BaseButton size="sm|md|lg"` with `height: var(--control-*)`; `IconButton size` (default `md`), class `size-*`.
- [ ] Test: `IconButton` defaults to class `size-md`, accepts `lg`. Run, expect fail.
- [ ] Add tokens, set heights (padding horizontal only). Run, expect pass. Commit.

### Task 3: Detail header
**Files:** create `ui/DetailHeader.vue` + test; modify `AlbumPage.vue`, `AppleHero.vue`, `Playlists.vue`, `Artists.vue`, `YouTubeView.vue`
**Produces:** `<DetailHeader :title :kicker? :subtitle? :tint-src?>`, slots `art`, `meta`, `actions`. Look taken from the album page hero.
- [ ] Test: renders title in `h1`, omits empty kicker/subtitle, renders the three slots. Run, expect fail.
- [ ] Extract component; move each screen onto it with `BaseButton size="lg"` actions (Play = primary, others = secondary). Keep the class hooks tests use (`album-play`, `album-shuffle`). Run, expect pass. Commit.

### Task 4: One page frame
**Files:** `MediaManagement.vue`, `EnhanceStudio.vue`, `HomePage.vue`, header actions in pages using `PageHeader`
- [ ] Remove per-page outer padding so titles share the left edge of `.content-area`; header actions use `md`. Screenshot, commit.

### Task 5: Section header and card titles
**Files:** create `ui/SectionHeader.vue` + test; modify `ui/Shelf.vue`, `Playlists.vue`, `EnhanceStudio.vue`, `Artists.vue`
**Produces:** `<SectionHeader :title :meta?>`, slot `actions`; renders `h2.t-title`.
- [ ] Test, implement, replace the mono-caps and hand-styled headings. Artist tile names match `EntityCard` titles. Screenshot, commit.

### Task 6: Dialogs
**Files:** create `ui/Dialog.vue` + test; modify `ui/PromptDialog.vue`, `MediaManagement.vue` confirm, `PlaylistPicker.vue`, `enhance/EnhanceLibraryPicker.vue`
**Produces:** `<Dialog :open :title @close>`, slots default and `actions`; Escape and backdrop emit `close`; focus trapped and restored.
- [ ] Test those behaviours, extract from `PromptDialog`, move callers, existing tests stay green. Screenshot each open dialog. Commit.

### Task 7: Verify and record
**Files:** `dev/UiGallery.vue`, `CLAUDE.md`
- [ ] Gallery shows sizes, DetailHeader, SectionHeader, Dialog. CLAUDE.md names the shared parts.
- [ ] Full screenshot pass: Obsidian and Paper, English and Japanese. Full test run. Commit.
