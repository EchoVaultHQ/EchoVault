# YouTube Music Source (guest search and play) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search YouTube Music inside EchoVault and play the results, without signing in.

**Architecture:** Main process talks InnerTube through `youtubei.js` and proxies audio over `echovault-audio://youtube/<videoId>`. Songs are `youtube://<videoId>` paths played by the web backend, like server songs. Nothing is written to the database.

**Tech Stack:** Electron main, `youtubei.js@18.3.0` (MIT), Vue 3, Pinia, vitest.

**Spec:** the "Design" section below.

## Design

### How Sonora routes YouTube Music

Sonora (`sonora-core` rev `b038fa2`, `ytmusic-rs` rev `f625709`) calls InnerTube itself. For each track:

| Order | InnerTube client | Signed in? | Needs deciphering | Needs proof-of-origin token |
|---|---|---|---|---|
| 0 | `WEB_REMIX`, Premium streams only | yes | yes | cold-start token only |
| 1 | `VISIONOS` | no | no | no |
| 2 | iOS music producer app | no | no | no |
| 3 | `TV` (Samsung) | no | yes (QuickJS) | no |
| 4 | embedded player | no | yes | no |
| 5 | `WEB_REMIX` | yes | yes | minted by BotGuard in a hidden webview |

Audio is read in bounded 1 MiB `Range` requests (an unbounded GET trickles and drops), with the handing-out client's `User-Agent` plus `Origin`/`Referer` of youtube.com. A URL refused partway is renewed through another client and read on from the same byte. VisionOS is known to refuse its own stream after the first megabyte.

### What EchoVault takes

Rows 1 and 2 only (`VISIONOS`, then `IOS`). They need no player script, no JavaScript evaluation and no token. The chunked reading and renewal are kept.

Sonora is GPL-3.0 and EchoVault is MIT: **take the design only, never code** (same rule as the servers spec).

**Found while building:** about 3 in 8 guest sessions get only the first 1 MiB from `VISIONOS`, for every song. A refused stream is therefore resolved again on a fresh session (up to 5) before moving to the next client.

### Out of scope, each its own later plan

1. **Fallback clients:** `TV` and embedded. `youtubei.js` needs a JS evaluator for these; run it in a sandbox (`quickjs-emscripten`), never `new Function` in the main process, since the code comes from the network.
2. **Sign-in, library, playlists, likes, 256 kbps:** cookie sign-in window like `backend/main/appleSignIn.js`.
3. **Proof-of-origin token:** `bgutils-js` in a hidden `BrowserWindow`. Only after 1 and 2 show they need it.
4. Saving YouTube songs into EchoVault playlists, unified search, native engine, offline, casting, SponsorBlock.

### Risk

Pulling streams this way is against YouTube's Terms of Service, and YouTube changes these clients without notice. Expect breakage that only a dependency or ladder update fixes.

## Global Constraints

- `youtubei.js` pinned to exactly `18.3.0`; no other new dependency.
- Created with `retrieve_player: false`; no evaluator installed.
- Stream URLs and visitor data stay in the main process. Never logged.
- Logging via `electron-log`, tagged `"youtube :: <message>"`. No `console.log`.
- Strings in both `src/locales/en.json` and `src/locales/ja.json`.
- The source shows the YouTube Music logo, never a generic icon.
- No Claude co-author line in commits or PRs.

## Review Focus

- Stream refused (403) after the first chunk: playback continues from the same byte on the next client (Task 3).
- Both clients refuse, or the video is age or region gated: an error is shown and the queue moves on (Tasks 2, 3).
- Offline during search: a visible error, not an empty "no results" (Task 5).
- Fast typing: an older, slower search never overwrites a newer one (Task 5).
- A restored session holding a `youtube://` track: nothing loads until play, then it plays (Task 4).

---

### Task 1: Spike (gate for everything else)

**Files:** Create `scripts/spike-youtube.mjs` (deleted at the end, not committed). Modify `package.json`.

- [ ] **Step 1:** `npm install --save-exact youtubei.js@18.3.0`
- [ ] **Step 2:** Write the script: `Innertube.create({ retrieve_player: false })`, `yt.music.search("daft punk one more time", { type: "song" })`, then for each of `VISIONOS` and `IOS`: `getBasicInfo(id, { client })`, `chooseFormat({ type: "audio", quality: "best", format: "mp4" })`, and fetch the whole file in 1 MiB `Range` requests with that client's user agent and `Origin`/`Referer: https://www.youtube.com`. Print per client: itag, `content_length`, bytes received, first non-206 status.
- [ ] **Step 3:** `node scripts/spike-youtube.mjs`. Pass: at least one client delivers all of `content_length`, for 3 different songs.
- [ ] **Step 4:** Record in this plan: the working client order, whether `format.url` is present without a player, whether `Constants.CLIENTS[name].USER_AGENT` is importable, and the field names on a search result (expected from the typings: `id`, `title`, `artists[].name`, `album.name`, `duration.seconds`, `thumbnails[].url`).

**If no client passes, stop.** The plan then needs follow-ups 1 and 3 first and must be rewritten.

**Result (2026-12-25):** `VISIONOS` delivered all of `content_length` for 3 songs (itag 140). `IOS` and `ANDROID_VR` got 403 after 1 MiB; `ANDROID` and `YTMUSIC_ANDROID` errored. `format.url` is present without a player, `Constants.CLIENTS[name].USER_AGENT` is importable, search fields are as expected (`album.name`, `thumbnails[]` of 60 and 120 px).

- [ ] **Step 5:** Delete the script. Commit `package.json` and `package-lock.json` (`chore: add youtubei.js`). `package-lock.json` already has an unrelated uncommitted change: ask before including it.

### Task 2: InnerTube client

**Files:** Create `src/backend/youtube/client.js`, `src/backend/youtube/client.test.js`.

**Interfaces, produces:**
- `createYouTube({ createInnertube }) -> { search, resolve }`
- `search(query: string): Promise<Track[]>`, `Track = { file_path: "youtube://<id>", source: "youtube", video_id, title, artist, album, duration, cover }`
- `resolve(videoId: string, { skip = [] } = {}): Promise<{ url, userAgent, length, mime, client }>`; rejects with an `Error` whose `code` is `"unavailable"` or `"unreachable"`.
- `CLIENTS = ["VISIONOS", "IOS"]` (order as Task 1 found)

- [ ] **Step 1: Failing tests** with a fake Innertube:
  - `search` maps a result to `{ file_path: "youtube://abcdefghijk", artist: "A • B", duration: 200, cover: <largest thumbnail> }` and drops results with no `id`.
  - a blank query returns `[]` without creating Innertube.
  - `resolve` returns the first client's format; `resolve(id, { skip: ["VISIONOS"] })` returns `client: "IOS"`.
  - first client throws, second answers: resolves with the second.
  - all refuse: rejects with `code: "unavailable"`; a fetch `TypeError` gives `code: "unreachable"`.
  - two concurrent calls create one Innertube; a failed creation is retried on the next call.
- [ ] **Step 2:** `npx vitest run src/backend/youtube`, expect FAIL.
- [ ] **Step 3:** Implement. Artists joined with `" • "` as the server adapters do.
- [ ] **Step 4:** Same command, expect PASS.
- [ ] **Step 5:** Commit `feat(youtube): add InnerTube search and stream resolving`.

### Task 3: Audio proxy

**Files:** Create `src/backend/youtube/stream.js`, `stream.test.js`, `src/backend/youtube/ipc.js`. Modify `src/main.js` (in the `echovault-audio` handler, beside the `server/` branch), `src/backend/main/ipcHandlers.js`, `src/preload.js`.

**Interfaces:**
- Consumes: `resolve` from Task 2; `parseRange` from `utils/httpRange.js`.
- Produces: `buildYouTubeStreamResponse(url, rangeHeader, { resolve, fetchImpl = fetch }): Promise<Response>`; `registerYouTubeHandlers()`, `youtubeService()`; `window.api.youtube.search(query) -> { ok: true, tracks } | { ok: false, error }`.

- [ ] **Step 1: Failing tests:**
  - `bytes=0-` over a 2.5 MiB file makes three upstream requests of at most 1048576 bytes and returns 206, correct `Content-Range`, identical bytes, `Access-Control-Allow-Origin: *`.
  - a mid-file range (seek) starts upstream at that byte.
  - 403 on the second chunk: `resolve` is called with `skip: ["VISIONOS"]`, body is still byte-identical.
  - renewed format with a different `length`: stream errors (another file cannot continue at the same byte).
  - 403 on the same byte after every client was skipped: stream errors, no loop.
  - `resolve` rejects: 502. Id not matching `^[A-Za-z0-9_-]{11}$`: 404 without calling `resolve`.
  - range past the end: 416.
- [ ] **Step 2:** `npx vitest run src/backend/youtube`, expect FAIL.
- [ ] **Step 3:** Implement. `ReadableStream.from(asyncGenerator)` as in `servers/stream.js`; headers per chunk are `Range`, `User-Agent`, `Accept-Encoding: identity`, `Origin` and `Referer`; `AbortSignal.timeout(30_000)` per chunk. Cache resolved formats by id (64 entries, dropped on refusal).
- [ ] **Step 4:** Same command, expect PASS.
- [ ] **Step 5:** Wire `main.js`, IPC (`youtube:search`) and preload. Commit `feat(youtube): stream audio through echovault-audio`.

### Task 4: Playback wiring

**Files:** Modify `src/frontend/utils/sourcePath.js`, `audio/WebAudioBackend.js:14`, `store/player.js` (engine-switch toast ~1115, lyrics ~1316), `components/PlayerBar.vue`, `components/MiniPlayerView.vue`, `shared/enhanceEligibility.js`, `utils/audioFormat.js`, `utils/useSignalStages.js`, `components/settings/SignalPathCard.vue`, `components/settings/SettingsPlayback.vue`, `src/backend/youtube/ipc.js`, `src/preload.js`, `index.html`. Tests beside each changed util and store.

**Interfaces, produces:** `isYouTubePath(filePath): boolean`, `youtubeStreamUrl(filePath): string`; `isRemotePath` includes YouTube paths; `window.api.youtube.lyrics(track)` returning the `window.api.getLyrics` shape.

- [ ] **Step 1: Failing tests:**
  - `youtubeStreamUrl("youtube://abcdefghijk") === "echovault-audio://youtube/abcdefghijk"`, and `isRemotePath` is true for it.
  - player store: a YouTube track routes to the web backend with the native engine chosen, and a restored paused session loads nothing until play.
  - `enhanceEligibility` gives `{ ok: false, reason: "streaming" }`.
  - `getLyrics` calls `window.api.youtube.lyrics` for `source: "youtube"`.
  - PlayerBar and mini player render no like button for `source: "youtube"` (no database id, so it would do nothing).
- [ ] **Step 2:** `npx vitest run src/frontend`, expect FAIL.
- [ ] **Step 3:** Implement. Lyrics in main: `fetchLyricsFromLrclib({ artist, title, album, duration })` with `source: "online"`, retrying with the first artist before `" • "` as `getServerLyrics` does. Signal path treats YouTube like server songs (engine `"web"`), codec shown as AAC. Toast: "YouTube Music uses Chromium audio only. Play a local track to switch to the native engine." Add `https://*.googleusercontent.com https://i.ytimg.com` to `img-src` in `index.html`.
- [ ] **Step 4:** Same command, expect PASS.
- [ ] **Step 5:** Commit `feat(youtube): play YouTube Music songs`.

### Task 5: Search screen

**Files:** Create `src/frontend/components/YouTubeView.vue`, `YouTubeView.test.js`, `src/frontend/assets/brands/youtubemusic.svg`. Modify `router/index.js` (`/youtube`), `store/sources.js`, `components/SideNav.vue` (~273), `components/settings/brandMarks.js`, both locale files.

**Interfaces, consumes:** `window.api.youtube.search`; `player.setTrack(track)`.

- [ ] **Step 1: Failing tests:**
  - sources list contains `{ id: "youtube", type: "youtube", view: "/youtube", status: "ok" }`.
  - typing then waiting 300 ms searches once; a late reply to an older query is ignored.
  - clicking the third row replaces the queue with the results and plays index 2.
  - `{ ok: false }` shows the error message; `{ ok: true, tracks: [] }` shows "no results".
- [ ] **Step 2:** `npx vitest run src/frontend`, expect FAIL.
- [ ] **Step 3:** Implement with `ui/PageHeader` and `Cover`; rows are buttons (thumb, title, artist, duration). Queue replacement follows what `AppleMusicView` does on play. Logo: the CC0 Simple Icons YouTube Music mark.
- [ ] **Step 4:** Same command, expect PASS.
- [ ] **Step 5:** Manual check with `npm run start`: search, play a song to the end, seek near the end, skip five times quickly, pause 10 minutes and resume. Then `npm run package` and play one song from the packaged app (proves `youtubei.js` is bundled).
- [ ] **Step 6:** Commit `feat(youtube): add the YouTube Music search screen`.

### Task 6: Google sign-in and library (added 2026-12-25 at the user's request)

Replaces the "without signing in" limit in Goal and follow-up 2, for liked songs and playlists only. Playback stays on the guest clients.

**Files:** Create `src/backend/youtube/signIn.js` (+test). Modify `youtube/client.js`, `youtube/ipc.js`, `preload.js`, `YouTubeView.vue`, locales.

**Interfaces, produces:**
- `signInWithWindow({ BrowserWindow, session, parent, pollMs }): Promise<string | null>`: a `Cookie` header of youtube.com cookies holding `SAPISID` or `__Secure-3PAPISID`; null if the window is closed. Throwaway partition, cleared afterwards.
- `client.playlists(): Promise<{ id, title }[]>`, `client.playlist(id): Promise<Track[]>` (`"LM"` is liked songs); `createYouTube({ createInnertube, getCookie })`.
- `window.api.youtube.status() / signIn() / signOut() / playlists() / playlist(id)`.
- Cookie header stored with `servers/credentials.js` (`safeStorage`), never sent to the renderer or logged.

**Tests:** only youtube.com cookies are kept; a signed-out cookie jar does not resolve; closing the window resolves null; search and resolve never send the cookie; sign-out forgets it.
