# Immersive Mode Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild immersive mode as a full-screen "film": animated album art (Apple Music) or the still cover edge to edge, lyrics and a new player bar on top.

**Architecture:** The main process looks up motion artwork through the existing `appleClient` and returns an HLS URL; the renderer plays it in a muted `<video>`. `ImmersiveMode.vue` becomes a thin orchestrator over a background component, a controls component and an idle composable.

**Tech Stack:** Electron 45, Vue 3 `<script setup>`, Pinia, vue-i18n, vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-immersive-redesign-design.md`

## Global Constraints

- Branch `feat/immersive-redesign` off `main`. Commits and PR carry **no** Claude co-author or "Generated with" line.
- No new dependencies. If Task 1 shows native HLS does not work, stop and ask.
- Motion artwork setting is **off by default**; when off, nothing is sent to Apple.
- No video download or disk cache; lookup results live in memory for the session.
- Video host: `https://mvod.itunes.apple.com` only.
- Idle delay: 3000 ms.
- ESM; log with `electron-log` tagged `"<module> :: <message>"`; no `console.log`.
- Every user-facing string in both `src/locales/en.json` and `src/locales/ja.json`.
- Animate transform/opacity only, with `--dur-*`/`--ease-*`. Reduced motion (`document.documentElement.dataset.motion === "reduced"` or `prefers-reduced-motion`) means still image, no video, no drift.
- Read `DESIGN.md` and the impeccable `reference/craft-floor.md` before UI edits.

## Review Focus

1. Skipping tracks quickly: a late lookup must not paint the previous album's video (Task 4).
2. Video fails to load or network drops: still cover shows, never a black screen (Task 4).
3. Similar or non-Latin names: no false match, and Japanese titles do not normalise to nothing (Task 2).
4. Track with empty album or artist: no request at all (Tasks 2, 4).
5. Apple library upload (`i.…` id, no catalog id): falls back to name matching or still cover, no error (Task 2).

## Files

| File | Responsibility |
|---|---|
| `src/backend/utils/motionArt.js` (new) | Pure name normalising and matching |
| `src/backend/main/appleClient.js` | `getMotionArtwork` |
| `src/backend/main/apple.js`, `src/preload.js` | IPC `apple:motion-art` |
| `src/frontend/utils/motionArtPref.js` (new) | Opt-in flag |
| `src/frontend/components/immersive/ImmersiveStage.vue` (new) | Background layers and lookup |
| `src/frontend/components/immersive/ImmersiveControls.vue` (new) | Progress, transport, queue, volume |
| `src/frontend/utils/useIdle.js` (new) | Idle timer |
| `src/frontend/components/ImmersiveMode.vue` | Layout, lyrics, title, queue, Esc |

---

### Task 1: Prove native HLS playback and allow the host

**Files:** Modify `vite.main.config.mjs:17`

- [ ] **Step 1:** `git switch -c feat/immersive-redesign`
- [ ] **Step 2:** Change the CSP `media-src` to `media-src 'self' echovault-cover: echovault-audio: file: https://mvod.itunes.apple.com;`. `index.html` needs no change (its CSP is commented out).
- [ ] **Step 3:** `npm run start`. In the renderer DevTools, append a muted, looping `<video autoplay>` whose `src` is a `motionDetailSquare.video` URL (get one from `GET /v1/catalog/us/albums/<id>?extend=editorialVideo`, the same way `appleClient.js` calls the API).
  Expected: `videoWidth > 0`, `currentTime` advances, no CSP error. Also record `videoWidth` (which rendition plays).
  If it does not play: **stop and ask the user** (`hls.js` or another route).
- [ ] **Step 4:** Commit: `feat(immersive): allow Apple motion artwork video in CSP`

### Task 2: Lookup in the main process

**Files:**
- Create: `src/backend/utils/motionArt.js`, `src/backend/utils/motionArt.test.js`
- Modify: `src/backend/main/appleClient.js` (near `getAlbum`, and the returned object)
- Test: `src/backend/main/appleClient.test.js`

**Interfaces (produces):**
- `normalizeName(value: string): string`
- `isSameAlbum(wanted: {album, artist}, found: {name, artistName}): boolean`
- `appleClient.getMotionArtwork({ catalogId?: string, album?: string, artist?: string }): Promise<{ video: string, poster: string|null } | null>`

- [ ] **Step 1: Write failing tests** (`motionArt.test.js`)

```js
it("ignores case, accents and edition suffixes", () => {
  expect(normalizeName("Beyoncé (Deluxe Edition)")).toBe(normalizeName("beyonce"))
  expect(normalizeName("Midnights - Single")).toBe("midnights")
  expect(normalizeName("Abbey Road [Remastered]")).toBe("abbey road")
})
it("keeps meaningful parentheses and Japanese text", () => {
  expect(normalizeName("1989 (Taylor's Version)")).not.toBe(normalizeName("1989"))
  expect(normalizeName("がらくた")).toBe("がらくた")
})
it("needs both album and artist to match", () => {
  const found = { name: "After Hours", artistName: "The Weeknd" }
  expect(isSameAlbum({ album: "After Hours", artist: "The Weeknd" }, found)).toBe(true)
  expect(isSameAlbum({ album: "After Hours", artist: "The Weeknd feat. X" }, found)).toBe(true)
  expect(isSameAlbum({ album: "After Hours", artist: "Someone Else" }, found)).toBe(false)
  expect(isSameAlbum({ album: "After Hours II", artist: "The Weeknd" }, found)).toBe(false)
  expect(isSameAlbum({ album: "", artist: "" }, { name: "", artistName: "" })).toBe(false)
})
```

- [ ] **Step 2:** `npx vitest run src/backend/utils/motionArt.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `motionArt.js`.** Normalise: NFD, strip only `\u0300-\u036f` (not Japanese voicing marks), NFC, lowercase; drop bracketed groups containing `deluxe|edition|remaster|expanded|anniversary|bonus`; drop trailing `- single|ep`; collapse non `\p{L}\p{N}\p{M}` runs to one space. Artists also drop `feat.|ft.|featuring …`. Empty on either side never matches.
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5: Write failing client tests** using the file's existing `makeJwt` / mock-`fetchImpl` pattern, covering:
  - `catalogId` given: calls `/v1/catalog/us/songs/{id}?include=albums`, then `/v1/catalog/us/albums/{albumId}?extend=editorialVideo`; returns `{ video, poster }`.
  - names only: calls search with `types=albums&limit=10`, uses the first `isSameAlbum` hit.
  - `motionDetailSquare` preferred, else `motionSquareVideo1x1`; neither gives `null`.
  - no matching album gives `null`; a video URL not on `https://mvod.itunes.apple.com/` gives `null`.
  - empty album or artist and no `catalogId`: `fetchImpl` not called, `null`.
  - `catalogId: "i.abc123"` falls through to name matching.
  - the same query twice fetches once (including a `null` result); a thrown fetch is not cached.
- [ ] **Step 6:** Implement `getMotionArtwork`. Use `ensureStorefront()`, `apiRequest`, `isValidCatalogId`, `formatArtworkUrl(previewFrame.url, 1200)` for the poster, and a `Map` cache keyed by `catalogId` or `artist\nalbum`. Errors propagate.
- [ ] **Step 7:** `npx vitest run src/backend/main/appleClient.test.js src/backend/utils/motionArt.test.js`. Expected: PASS.
- [ ] **Step 8:** Commit: `feat(apple): look up animated album artwork`

### Task 3: IPC and the opt-in setting

**Files:**
- Modify: `src/backend/main/apple.js` (beside `apple:album`), `src/preload.js` (`apple` block), `src/frontend/test-setup.js` (mock), `src/frontend/components/settings/SettingsConnectors.vue`, `src/frontend/components/settings/settingsIndex.js:58`, both locale files
- Create: `src/frontend/utils/motionArtPref.js`
- Test: `src/frontend/components/settings/SettingsConnectors.motion.test.js`

**Interfaces (produces):**
- `window.api.apple.motionArt(query): Promise<{video, poster}|null>` (handler catches errors, logs `apple :: motion art failed: …`, returns `null`)
- `isMotionArtEnabled(): boolean`, `setMotionArtEnabled(enabled: boolean): void`, localStorage key `motionArtwork`, same shape as `utils/lyricsOnline.js`

- [ ] **Step 1: Failing test:** the card `#setting-motion-art` renders its toggle off by default; clicking it makes `isMotionArtEnabled()` true.
- [ ] **Step 2:** `npx vitest run src/frontend/components/settings`. Expected: FAIL.
- [ ] **Step 3:** Implement. New `SettingCard id="setting-motion-art"` after the lyrics card; index entry `{ tab: "connectors", anchor: "motion-art", … }`. Keys under `settings.connectors.motionArt`: `title` "Animated album art", `description` "Plays Apple Music's moving artwork in immersive mode when it exists. Sends the album and artist name to Apple.", `toggle` "Show animated album art".
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(settings): opt-in animated album art`

### Task 4: Background stage

**Files:** Create `components/immersive/ImmersiveStage.vue` and `ImmersiveStage.test.js` (under `src/frontend/`)

**Interfaces:**
- Consumes: `window.api.apple.motionArt`, `isMotionArtEnabled`, `usePlayerStore().currentTrack` / `.isPlaying`
- Produces: `<ImmersiveStage />`, no props or emits. Root `.stage`; layers `video.stage-video`, `img.stage-still`, `.stage-field` (shader on `--album-*`), `.stage-scrim`.

- [ ] **Step 1: Failing tests:**
  - setting off: `motionArt` not called, `.stage-still` uses `currentTrack.coverDataUrl`.
  - setting on: called once with `{ catalogId, album, artist }` (`catalogId` only for `source === "apple"`: `catalog_id || apple_id`); `video.stage-video` gets `src` and `poster`.
  - track with empty album and no catalog id: not called.
  - stale: resolve track A's promise after switching to B; A's video is not shown.
  - `error` event on the video, or a rejected lookup: video removed, still remains.
  - reduced motion: no video, `.stage-still` has no `drift` class.
  - no cover: `.stage-field` rendered.
  - `isPlaying = false`, or `document` hidden: `video.pause()` called.
- [ ] **Step 2:** `npx vitest run src/frontend/components/immersive/ImmersiveStage.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement. Watch `file_path` with `immediate: true`; guard with a request counter. Still and video are `object-fit: cover`; the still stays underneath so the video crossfades in on `playing`. Drift is a slow transform keyframe, paused with playback. Scrim is bottom-weighted and dark enough for white text on a white cover.
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(immersive): full-screen artwork stage`

### Task 5: Idle timer and controls

**Files:** Create `src/frontend/utils/useIdle.js`, `src/frontend/utils/useIdle.test.js`, `src/frontend/components/immersive/ImmersiveControls.vue`, `ImmersiveControls.test.js`

**Interfaces (produces):**
- `useIdle(delay = 3000): { idle: Ref<boolean> }`. `pointermove`, `pointerdown`, `keydown`, `wheel` on `window` reset it. When the timer fires while `document.querySelector(":focus-visible")` matches (wrapped in try), it re-arms instead.
- `<ImmersiveControls :queue-open="boolean" @toggle-queue />`, root `.immersive-controls`.

- [ ] **Step 1: Failing tests.** `useIdle` with fake timers: false at 2999 ms, true at 3000 ms, false again after `pointermove`; listeners removed on unmount. Controls: play/prev/next/shuffle/repeat call the store; disabled prev/next at queue ends; `.immersive-mode-progress` carries `--p` (clamped, `NaN` gives 0), has `role="slider"` and ArrowRight seeks +5 s; queue button emits `toggle-queue` and sets `aria-pressed`.
- [ ] **Step 2:** `npx vitest run src/frontend/utils/useIdle.test.js src/frontend/components/immersive`. Expected: FAIL.
- [ ] **Step 3:** Implement. Reuse `useProgressBar` (its `startDrag`/`onDragMove`/`onDragEnd`/`onDragCancel`/`onSeekKey`, as `PlayerBar.vue` does), `usePlaybackControls`, `useVolumeControl`, `formatTime`, `getVolumeIcon`. Layout: full-width progress line with times, then shuffle-prev-play-next-repeat centred, queue and volume right. No pill, border or glass. Below 700px hide the volume slider. All buttons have translated `aria-label`s (new keys under `immersive.*`).
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(immersive): new player bar and idle timer`

### Task 6: Assemble the new immersive mode

**Files:**
- Rewrite: `src/frontend/components/ImmersiveMode.vue`, `ImmersiveMode.test.js`
- Modify: `src/frontend/App.vue:26-31` and remove `toggleQueueFromImmersive`, `openEqualizerFromImmersive`

**Interfaces:**
- Consumes: `ImmersiveStage`, `ImmersiveControls`, `useIdle`, `useLyricsSync(player, 1)`, `useTrackLike`, `QueueSidebar` (`:show-queue`, `embedded`), `FormatBadge`, `SignalChip`
- Produces: emits only `close-immersive-mode`

- [ ] **Step 1: Rewrite tests.** Keep the lyric-sync, keyboard-unmount, format-badge and like tests (like button moves to `.now-playing .like-btn`). Drop more-menu, `open-equalizer`, `toggle-queue` emit and "no lyrics found" tests. Add:
  - no lyrics: no `.lyrics` element and no "No lyrics found" text.
  - synced: three lines at most, one `.lyric-line.dist-0`.
  - unsynced: lines hidden until `.lyrics-toggle` is pressed.
  - queue button opens `.immersive-queue`; first Escape closes it, second emits `close-immersive-mode`.
  - after 3000 ms playing, root has class `is-idle`; not when paused or queue open.
- [ ] **Step 2:** `npx vitest run src/frontend/components/ImmersiveMode.test.js src/frontend/App.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement per the spec's screen sketch. `is-idle = idle && player.isPlaying && !queueOpen`; it fades close button, controls and heart, and sets `cursor: none`. Faded controls stay focusable (opacity, not `display`), so Tab brings them back. Title in `--font-display`; artist and album, badge and chip below. Queue wrapper slides from the right on `--surface-1`.
- [ ] **Step 4:** `npx vitest run src/frontend`. Expected: PASS.
- [ ] **Step 5: See it running.** `npm run start`, check: album with motion art, album without, no cover, synced / unsynced / no lyrics, white cover and black cover, ~650px and fullscreen wide, reduced motion on. Screenshot each and fix what reads badly.
- [ ] **Step 6:** Commit: `feat(immersive): full-screen film redesign`
