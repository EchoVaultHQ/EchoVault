# Unified search

## Intent
Two search boxes (top bar for local files, a Search tab inside Apple Music) confuse
people. With Apple Music connected, one search should cover both.

## Goals
- The top bar is the only search box.
- `/search` shows local and Apple Music results together, grouped by source.
- Not connected: search looks and behaves exactly as today.

## Non-goals
- Merging or de-duplicating the same song across sources.
- Filter chips by source.
- Searching the user's Apple Music library (catalog only, as today).

## Approaches
- **A. Grouped by source, local first (picked).** Always clear where a song is from,
  local results appear at once. The same song can appear twice.
- **B. One mixed list with source icons.** Cleanest to look at, but needs matching
  and ranking across sources, which gets remasters and live versions wrong.
- **C. A plus source filter chips.** Can be added later if people ask.

## Design

    Songs
      In your library   all local matches
      Apple Music       first 5, "show all" expands to the 20 fetched
    Artists             In your library / Apple Music
    Albums              Apple Music (local search returns no albums today)
    Playlists           In your library / Apple Music

- A group or section with no results is hidden. "No results" only when both
  sources finished empty.
- Local results render as soon as they arrive. The Apple group shows a skeleton
  until its request returns. A slow answer for an old query is ignored.
- If the Apple request fails, local results stay and the Apple group shows one
  line with Retry.
- Apple songs reuse `AppleTrackList` (same menu, hearts, badges). Playing one
  queues the Apple results; playing a local one queues the local results.
- Opening an Apple album, artist or playlist goes to `/apple`, which opens that
  detail page. Back returns to the results.
- The Search tab in the Apple Music page is removed, along with `AppleSearchBox`.
- Its type-ahead suggestions move to the top bar, when connected: from 2 typed
  characters, up to 7 terms under the box, arrow keys and Enter to pick, Esc to
  close. The command menu (empty box or `>`) is unchanged.

## Left to the builder
Component split, spacing, and label strings (`en` and `ja`).
