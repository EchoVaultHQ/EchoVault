# Shell polish and pure-black redesign (Phase 5c)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native).

**Goal:** Remove the shell inconsistencies reported on screen, move to a pure-black look, and give the sidebar and pages a distinctive layout.

**Findings (reproduced with a screenshot harness, not guessed):**
- No global `box-sizing: border-box`. `.side-nav` (width 248 + padding + border) renders 272px inside a 248px grid column, overlapping the content gutter, so titles/covers look flush against it. The right panel has the same flaw, so its cover bleeds off the window edge.
- Inset values differ per region (sidebar 12, content 24, panel 16–22, player bar 25).
- Player/queue/sidebar thumbnails use raw `<img>` with a once-only fallback flag that goes stale when the element is reused; `Cover` already has the correct reactive fallback ladder.
- Obsidian is warm charcoal (#141311), not black.

**Architecture:** One gutter system (`--gutter: 8px`, `--page-pad`, `--card-inset`). Canvas is `--surface-0` (#000). Sidebar, content and right panel become rounded floating cards on that canvas, each scrolling inside itself. Sidebar becomes a two-card "dock" (navigation card + library card) with a sliding accent bar; collapsed rail shows icon + tiny label. Home gets a cinematic featured banner. Thumbnails move to `Cover`.

**Spec:** `docs/superpowers/specs/2026-12-12-ui-overhaul-design.md`.

## Global Constraints
Tokens only; transform/opacity animation; i18n en+ja (CRLF); tests green via `npx vitest run --project frontend`; verify visually with the screenshot harness at 1600×900 and 2560×1300 (outside repo, scratchpad).

## Review Focus
- Panel open/closed: no horizontal overflow at either width; cover never exceeds its column.
- Album theme: canvas stays black, accent still follows cover.
- Paper (light) theme still legible after box-sizing and card changes.
- Thumbnail swap on track change never leaves a broken image.
- Collapsed rail: every nav item keeps an accessible name.

### Task 1: Global box-sizing + pure-black Obsidian
Tests: themes.test.js asserts obsidian `--surface-0: #000000`, neutral greys (no warm tint), oled differs (cards #000 with visible borders), base.css has `box-sizing: border-box` on `*`; album `s0` is pure black.
### Task 2: Floating-card shell
`App.vue` grid gets `--gutter`, rounded cards, scroll inside card; panel inner padding; TopBar blends into the canvas. Test: App.test asserts the layout classes; visual check.
### Task 3: Sidebar "dock"
Two cards (nav, library), sliding accent bar, rail with labels. Update SideNav tests.
### Task 4: Robust thumbnails
PlayerBar, QueueSidebar, SideNav, NowPlayingPanel use `Cover`; remove `onThumbError`. Tests: track change swaps cover; failure falls back.
### Task 5: Page layouts
Shelf/Home/Artists/Library/Album/Songs/Settings aligned to one inset; Home featured banner. Visual check each.
### Task 6: Verify and document
Suite, build, screenshots at both widths, CLAUDE.md/spec notes.
