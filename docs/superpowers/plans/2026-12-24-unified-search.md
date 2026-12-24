# Unified Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One top-bar search covering local files and, when connected, Apple Music.

**Architecture:** `/search` calls the existing `window.api.searchAll` and `window.api.apple.search` independently. Apple album/artist/playlist opens are handed to `AppleMusicView` through the apple store. Type-ahead reuses `CommandMenu`. No backend or preload changes.

**Tech Stack:** Vue 3, Pinia, vue-router, vue-i18n, vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-unified-search-design.md`

## Global Constraints

- "Connected" means `useAppleStore().signedIn`. Not connected: search looks and behaves as today.
- Apple songs: first 5, "show all" expands to the 20 fetched.
- Suggestions: from 2 typed characters, up to 7 terms; command menu (empty box or `>`) unchanged.
- Strings go in both `src/locales/en.json` and `src/locales/ja.json`.
- Logging via `window.api.warn`, no new `console.log`. Animate only transform/opacity.
- Tests: `npx vitest run --project frontend`.

## Review Focus

- Query changes while Apple is still answering: the old answer is dropped (Task 2).
- App starts and the user searches before Apple status is known: Apple results appear once it is (Task 2).
- Play an Apple song, then a local one: the queue becomes the local results (Task 2).
- Enter with suggestions open but none highlighted: searches the typed text, not the first suggestion (Task 3).
- Sign out while results are on screen: Apple groups disappear (Task 2).

---

### Task 1: Open an Apple card from outside the Apple page

**Files:**
- Modify: `src/frontend/store/apple.js`, `src/frontend/components/AppleMusicView.vue`
- Test: `src/frontend/components/AppleMusicView.test.js` (create)

**Interfaces:**
- Produces: `appleStore.pendingCard: Ref<card | null>`, where `card` is an Apple search result (`id`, `name`, `subtitle`, `cover`, `type`). Callers set it, then `router.push("/apple")`.

- [ ] **Step 1: Failing tests.** Mount with `mountWithPlugins` (import `../store/player.audio-mocks.js` first), mock `window.api.apple.getPlaylist` to resolve `{ id: "pl.1", name: "Mix", tracks: [], next: null }`, status signed in.
  - `opens the pending card on mount`: `pendingCard = { id: "pl.1", type: "playlists", name: "Mix" }`; expect `getPlaylist` called with `"pl.1"`, `pendingCard` to be `null`.
  - `Back from a handed-over card returns to the previous route`: emit `back` on `AppleHero`; expect `router.back` called once.
  - `Back from a card opened on the page stays on the page`: expect `router.back` not called.
- [ ] **Step 2:** Run `npx vitest run src/frontend/components/AppleMusicView.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** `consumePending()` in the view: if `pendingCard` is set, clear it, `openCard(card)`, set `cameFromOutside = true`. Call it from `onMounted` and from `onActivated` (before the first-activation early return; on activation it must run after the saved-scroll restore so the detail starts at top). `AppleHero @back` calls `backFromDetail()`: `closeDetail()`, then `router.back()` if `cameFromOutside`. `closeDetail` resets the flag.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat(apple): open a card handed over from another page`.

### Task 2: Grouped results on `/search`

**Files:**
- Modify: `src/frontend/components/SearchResults.vue`, `src/frontend/components/SearchResults.test.js`, `src/locales/en.json`, `src/locales/ja.json`
- Create: `src/frontend/utils/useAppleSearch.js`

**Interfaces:**
- Consumes: `appleStore.pendingCard` (Task 1); `AppleTrackList` props `tracks`, emits `play(idx)`, `open-card(card)`.
- Produces: `useAppleSearch(queryRef) -> { connected, results, loading, failed, retry }`; `results` is `{ songs, albums, artists, playlists }`, all arrays. It calls `appleStore.fetchStatus()` once on creation, re-runs when `queryRef` or `signedIn` changes, and empties `results` when signed out. A sequence number drops late answers.

Layout: each type section (`search.songs`, `.artists`, `search.albums`, `.playlists`) holds an "in your library" block and an "Apple Music" block, local first. Sub-labels show only when connected. New keys: `search.albums`, `search.inLibrary`, `search.appleMusic`, `search.showAll`, `search.appleFailed`.

- [ ] **Step 1: Failing tests** (add `apple.search` mocks; existing tests must keep passing unchanged):
  - `never calls Apple when not connected`: `expect(window.api.apple.search).not.toHaveBeenCalled()`.
  - `shows local results while Apple is pending`: Apple promise unresolved; text contains the local title; a `Skeleton` exists.
  - `shows 5 Apple songs until show all`: 8 songs in; `AppleTrackList` `tracks` length 5, after clicking show all 8.
  - `drops a late answer for an old query`: resolve query "b" then query "a"; only "b" titles shown.
  - `searches Apple once status arrives`: `signedIn` false at mount then true; `apple.search` called with the query.
  - `clears Apple results on sign out`: set `signedIn` false; no `AppleTrackList`.
  - `keeps local results when Apple fails`: rejected promise; local title and `search.appleFailed` text shown; Retry calls `apple.search` again.
  - `is not "no results" while Apple is pending`: empty local, pending Apple; no "No results found".
  - `opening an Apple album hands it over`: expect `pendingCard.id` and `push("/apple")`.
  - `playing local after Apple replaces the queue`: after `AppleTrackList` emits `play`, select a local track; `player.queue` file paths equal the local results'.
- [ ] **Step 2:** Run `npx vitest run src/frontend/components/SearchResults.test.js`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Local play becomes `player.playQueue(copies, index)` followed by `player.queueSource = "search"`; drop the reuse-existing-queue branch. Apple play is `player.playQueue(results.songs, idx)` (pass the full list, so indices from the first 5 still match). Apply the same stale-answer guard to the local `runSearch`. `totalCount` and `hasResults` include Apple. Apple covers: `echovault://<cover>`. "Show all" resets on a new query.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat(search): show Apple Music results alongside local ones`.

### Task 3: Suggestions under the top-bar box

**Files:**
- Modify: `src/frontend/components/TopBar.vue`
- Test: `src/frontend/components/TopBar.test.js`

**Interfaces:**
- Consumes: `window.api.apple.getSuggestions(q) -> string[]`, `CommandMenu` props `open, items, active, title, empty, hint`.
- Produces: nothing for later tasks. New key `search.suggestions` in both locales (Task 2 owns the other `search.*` keys).

- [ ] **Step 1: Failing tests** (`signedIn` true unless said; wait past the 180 ms debounce):
  - `suggests from 2 characters`: "a" makes no call; "ab" shows the returned terms, at most 7.
  - `no suggestions when not connected`: no call.
  - `arrow and Enter pick a suggestion`: ArrowDown, Enter; input value and `searchStore.query` equal the term, route `/search`, menu closed.
  - `Enter with nothing highlighted searches the typed text`.
  - `Escape closes suggestions`.
  - `ignores a late suggestion answer`.
- [ ] **Step 2:** Run `npx vitest run src/frontend/components/TopBar.test.js`. Expected: new tests FAIL.
- [ ] **Step 3: Implement.** Reuse the single `CommandMenu`: in suggest mode items are `{ id: term, label: term, icon: Search (lucide, alias it: an asset named Search is already imported), run }`, `active` starts at `-1`, and the menu opens only when items exist. Picking one sets `localQuery`, calls `searchStore.setQuery` at once, pushes `/search` and closes the menu until the text is typed in again (assigning `localQuery` must not reopen it). Enter with `-1` also searches at once. Command mode keeps `active` at 0.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat(search): Apple Music suggestions in the top bar`.

### Task 4: Remove the Apple page's own search

**Files:**
- Delete: `src/frontend/components/AppleSearchBox.vue`
- Modify: `AppleMusicView.vue`, `store/apple.js`, both locales, `CLAUDE.md` only if it mentions the box

**Interfaces:**
- Consumes: Tasks 2 and 3 (search and suggestions already live elsewhere).

- [ ] **Step 1:** Add to `AppleMusicView.test.js`: `has only Home and Library tabs`: tab ids equal `["home", "library"]`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** Remove the `search` tab, its template block, `doSearch`, `clearSearch`, `searched`, `searchedQuery`, `searchBox`, the search branch of `reloadActiveTab`, and `runSearch`/`searchResults` from the store. Delete `apple.*` locale keys only after `grep` shows no other use.
- [ ] **Step 4:** Run `npx vitest run --project frontend` and `grep -rn "AppleSearchBox\|runSearch(\|appleStore.searchResults" src`. Expected: all pass; grep finds only `SearchResults.vue`'s own local `runSearch`.
- [ ] **Step 5:** Commit `refactor(apple): drop the separate Apple Music search`.
