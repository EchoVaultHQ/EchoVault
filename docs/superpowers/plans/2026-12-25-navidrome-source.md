# Navidrome Source Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect a Navidrome server so its songs sit in the unified library, stream on play, and get their own source view.

**Architecture:** An adapter lists the server's songs; a server-agnostic sync writes them into `tracks` with a `server://<id>/<remoteId>` path; a main-process proxy streams them to the web playback backend. A source registry in the renderer drives the rail icons and one shared `SourceView`.

**Tech Stack:** Electron, Vue 3, Pinia, vue-i18n, better-sqlite3, vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-music-servers-design.md` (read it first). Jellyfin is not in this plan.

## Global Constraints

- Audio is never downloaded before playback. Only album cover images are saved, under `userData/covers`.
- The password is never stored; keep Subsonic `t` and `s`, encrypted with `safeStorage`. Without OS encryption keep them in memory only.
- Passwords, `t`, `s` and request URLs never reach the renderer or the logs.
- Subsonic parameters on every request: `u`, `t = md5(password + salt)`, `s`, `v=1.16.1`, `c=EchoVault`, `f=json`.
- With no server connected, the app behaves as today.
- User-facing strings go in both `src/locales/en.json` and `src/locales/ja.json`.
- Log with `electron-log`, tagged `"<module> :: <message>"`. No `console.log` in new code.
- Design only may be taken from Sonora (GPL-3.0); never copy its code.
- Work on branch `feat/navidrome`. No Claude co-author line in commits.
- Backend tests need a Node-ABI build: `npm rebuild better-sqlite3`, then `npx vitest run --project backend`. When done, restore with `npx @electron/rebuild -f -w better-sqlite3`.
- Leave the unrelated `package-lock.json` change and the mini-player plan out of commits.

## Review Focus

- A sync that succeeds with zero songs while rows exist (server mid-rescan): keep the rows and report it. (Task 4)
- Songs missing a title, artist, album or duration: never merged as duplicates. (Task 2)
- Server address typed bare, with a trailing slash, with a path prefix, or pointing at something else: normalized, or a clear error. (Task 3)
- Disconnect then reconnect, or sign in again, on the same address: no doubled rows. (Task 4)
- Song ids containing `/`, `?`, `%` or spaces: survive the path → stream URL → request round trip. (Task 6)

---

### Task 1: Schema, and protecting server rows

**Files:**
- Modify: `src/backend/db/schema.sql`, `src/backend/db/migrations.js`, `src/backend/db/index.js` (fallback schema and migration loop), `src/backend/db/queries.js`
- Test: `src/backend/db/serverRows.test.js` (new)

**Interfaces:**
- Produces: table `servers(id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, url TEXT, name TEXT, user_id TEXT, username TEXT, device_id TEXT, last_synced_at TEXT, UNIQUE(type, url))`; `tracks` columns `server_id INTEGER REFERENCES servers(id) ON DELETE CASCADE`, `remote_id TEXT`, `container TEXT`, `codec TEXT`, `shadowed_by INTEGER REFERENCES tracks(id) ON DELETE SET NULL`; unique index on `(server_id, remote_id)`; export `SERVER_COLUMNS` in `migrations.js`.

- [ ] **Step 1: Write failing tests** using `createTestDb()`. Seed one row `{ server_id, remote_id: "a", file_path: "server://1/a", folder_id: null }` and assert:
  - `keeps server rows when orphan cleanup runs with no folders`: after `CLEAN_ORPHAN_TRACKS`, count is 1.
  - `never merges a server row by metadata`: with a local row of the same title, album and artist, after `mergeMetadataDuplicates(db)` both rows exist.
  - `scanner, probe and loudness queries skip server rows`: `GET_KNOWN_TRACKS`, `GET_UNPROBED_PATHS`, `GET_LOUDNESS_CANDIDATES` and the loudness count query return no `server://` row.
  - `deleting a server removes its rows`: `DELETE FROM servers` leaves 0 tracks.
  - `migrates an existing database`: `initDB` twice on one temp file does not throw.
- [ ] **Step 2:** Run `npx vitest run --project backend serverRows`. Expected: FAIL (`no such table: servers`).
- [ ] **Step 3:** Add the schema and columns. Add `server_id IS NULL` to the queries above and to `GET_METADATA_DUPLICATE_GROUPS`. Create the `(server_id, remote_id)` index after the column migrations.
- [ ] **Step 4:** Run the backend project. Expected: PASS.
- [ ] **Step 5:** Commit `feat(db): add servers and keep server rows out of file-only paths`.

### Task 2: Duplicate pass and hidden rows

**Files:**
- Create: `src/backend/servers/duplicates.js`, `src/backend/servers/duplicates.test.js`
- Modify: `src/backend/db/queries.js`, `src/backend/main/search.js`, `src/backend/main/library.js` (call after local scans), `src/backend/main/watcher.js` (same)

**Interfaces:**
- Consumes: Task 1 columns; `normalizeArtistName`.
- Produces: `markDuplicates(db): void`, idempotent; recomputes every `shadowed_by`.

- [ ] **Step 1: Write failing tests:**
  - `local wins over a server copy` (same title/artist/album, durations 200 and 201.5): server row's `shadowed_by` = local id.
  - `first-connected server wins between two servers`: lower `servers.id` shows.
  - `moves likes, plays and playlist entries to the winner`: hidden `isLiked=1, noOfPlays=3` in playlist 1 → winner liked, plays summed, in playlist 1; hidden row has `noOfPlays=0, isLiked=0`, no playlist entry.
  - `running twice does not double play counts`.
  - `does not merge when title, artist, album or duration is missing`, and when durations differ by 2.1 s.
  - `two copies in the same source are left alone`.
  - `unshadows when the winner is deleted`.
  - `list and search queries skip hidden rows`: `GET_TRACKS`, `searchTracks`, and `GET_ARTISTS` `track_count`.
- [ ] **Step 2:** Run `npx vitest run --project backend duplicates`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `markDuplicates` in one transaction. Add `shadowed_by IS NULL` to `GET_TRACKS`, `GET_RECENT_TRACKS`, `GET_LIKED_TRACKS`, `GET_ENHANCED_TRACKS`, `GET_ORDERED_TRACKS`, `SEARCH_TRACKS`, `SEARCH_TRACKS_BY_ARTIST`, `GET_ARTISTS` (in the join), `GET_TRACKS_BY_ARTIST`, `GET_RECENTLY_PLAYED`, `GET_TOP_PLAYED_TRACKS`, `GET_TOP_PLAYED_ARTISTS`, `GET_TOTAL_TRACK_COUNT`, and the inline SQL in `search.js`. Artists whose rows are all hidden must not appear.
- [ ] **Step 4:** Run the backend project. Expected: PASS.
- [ ] **Step 5:** Commit `feat(library): show one copy of a song across sources`.

### Task 3: Subsonic adapter

**Files:**
- Create: `src/backend/servers/subsonic.js`, `src/backend/servers/errors.js`, `src/backend/servers/subsonic.test.js`, `src/frontend/utils/sourcePath.js`

**Interfaces:**
- Produces: `errors.js` exports `class ServerError extends Error { code: "auth" | "unreachable" | "wrong-type" | "failed" }`.
- `sourcePath.js` (pure, imported by both processes) exports `needsConversion({ container, bitDepth }): boolean`: false for flac, mp3, ogg, opus, wav; for `m4a`/`aac` true only when `bitDepth > 0` (ALAC); true for anything else.
- `subsonic.js` exports `createSubsonic(fetchImpl = fetch)` returning:
  - `normalizeUrl(raw: string): string`
  - `signIn(url, username, password): Promise<{ secret: { t, s }, userId: null, serverName: string }>`
  - `listTracks(account): AsyncGenerator<RemoteTrack[]>`
  - `streamRequest(account, track, { timeOffset }?): { url, headers, converted: boolean }`
  - `coverRequest(account, coverId): { url, headers }`
  - `lyrics(account, remoteId): Promise<{ text, timestamps, synchronized } | null>`
- `account` = `{ url, username, secret }`. `RemoteTrack` = `{ remoteId, title, artist, album, albumId, duration, container, codec, bitDepth, sampleRate, bitrate, size, coverId }`; `bitrate` in bit/s (Subsonic gives kbit/s).

- [ ] **Step 1: Write failing tests** with a fake `fetch`:
  - `normalizeUrl`: `"host:4533/"` → `"http://host:4533"`; `"https://h/music/"` → `"https://h/music"`; `""` and `"ftp://h"` throw.
  - `signIn` calls `/rest/ping`, `t` equals `md5(password + s)`, result holds no password.
  - error 40 → `ServerError` code `auth` (HTTP status is 200); network failure → `unreachable`; non-Subsonic JSON or HTML → `wrong-type`.
  - `listTracks` pages `search3?query=&songCount=500&songOffset=…&artistCount=0&albumCount=0` until a short page; 501 songs make 2 requests.
  - field mapping: `suffix` → `container`, `samplingRate` → `sampleRate`, `bitRate 900` → `bitrate 900000`, `coverArt` → `coverId`.
  - `streamRequest`: `format=raw`, `converted: false` when `needsConversion` is false; else `format=flac`, `converted: true`. `timeOffset` is added only when converted.
  - `lyrics`: `getLyricsBySongId` synced lines (ms) → `{ startTime (s), endTime, text }`; empty list → `null`.
- [ ] **Step 2:** Run `npx vitest run --project backend subsonic`. Expected: FAIL.
- [ ] **Step 3:** Implement with `node:crypto` md5 and a 16-hex random salt made at sign-in. Thrown messages must not contain the URL.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(servers): add Subsonic adapter`.

### Task 4: Credentials and sync

**Files:**
- Create: `src/backend/servers/credentials.js`, `src/backend/servers/sync.js`, `src/backend/servers/sync.test.js`, `src/backend/db/artists.js`
- Modify: `src/backend/main/scanner.js` (use the extracted artist upsert)

**Interfaces:**
- Consumes: adapter shape (Task 3), `markDuplicates` (Task 2).
- Produces:
  - `resolveArtistId(db, name, cover): number` (the logic now at `scanner.js:135-143`).
  - `createCredentials({ safeStorage, filePath })` → `{ save(serverId, secret), load(serverId), remove(serverId) }`.
  - `syncServer(db, { server, account, adapter, saveCover, onProgress }): Promise<{ added, updated, removed, total }>`; throws `ServerError`. `saveCover(request, key): Promise<string | null>`; `onProgress(fetchedCount)`.

- [ ] **Step 1: Write failing tests** with a fake adapter:
  - adds rows with `file_path` `server://<id>/<remoteId>`, `folder_id` NULL, artist resolved through the shared helper.
  - update changes tags and keeps `isLiked`, `noOfPlays`, playlist entry.
  - removes songs no longer listed.
  - `a failing second page removes nothing`.
  - `an empty result with existing rows removes nothing` and throws `ServerError` `failed`.
  - `a new id with the same title, artist, album and duration keeps likes, plays and playlists`.
  - `syncing the same server again does not double rows`.
  - one `saveCover` call per `albumId`; a rejected cover leaves `cover` NULL and the sync succeeds.
  - a second concurrent call for the same server returns the first call's promise.
  - credentials: round trip with a fake `safeStorage`; when encryption is unavailable nothing is written to disk and `load` still returns it in this process.
- [ ] **Step 2:** Run `npx vitest run --project backend sync`. Expected: FAIL.
- [ ] **Step 3:** Implement. Upsert each page in a transaction; after the last page: pair and remove, `markDuplicates`, `DELETE_ARTIST_WITHOUT_TRACKS`, set `last_synced_at`.
- [ ] **Step 4:** Run the backend project (scanner tests included). Expected: PASS.
- [ ] **Step 5:** Commit `feat(servers): sync a server's songs into the library`.

### Task 5: IPC, preload, launch sync

**Files:**
- Create: `src/backend/servers/ipc.js`, `src/backend/servers/registry.js`, `src/backend/servers/ipc.test.js`
- Modify: `src/backend/main/ipcHandlers.js`, `src/preload.js`, `src/main.js` (launch sync next to `syncOnLaunch`)

**Interfaces:**
- Consumes: Tasks 2-4.
- Produces:
  - `registry.js`: `adapterFor(type)`, `accountFor(db, serverId): { server, account, adapter } | null`.
  - `window.api.servers`: `list()`, `connect({ type, url, username, password })`, `disconnect(id)`, `impact(id)`, `sync(id)`, `onStatus(cb)` (returns unsubscribe).
  - `ServerInfo` = `{ id, type, name, url, username, lastSyncedAt, songCount, status: "ok"|"syncing"|"offline"|"signed-out", progress, error: string|null }`; `error` is a `ServerError` code.
  - `connect` → `{ ok: true, server } | { ok: false, error }`; `impact` → `{ songs, liked, inPlaylists }`.

- [ ] **Step 1: Write failing tests:** connect inserts one row per `(type, url)` and starts a sync; connecting again reuses the row; a wrong password inserts nothing; `list()` output contains no `secret`, `t` or `s`; disconnect removes rows and credentials, reruns `markDuplicates` and sends `library:changed`; `impact` counts match; `unreachable` sets status `offline`, `auth` sets `signed-out`, rows stay.
- [ ] **Step 2:** Run `npx vitest run --project backend servers/ipc`. Expected: FAIL.
- [ ] **Step 3:** Implement `registerServerHandlers(mainWindow, db)` with channels `servers:*`; push `servers:status` with a `ServerInfo`. Covers are written as `userData/covers/server-<id>-<albumId hash>.jpg`. Launch sync runs in the background and never blocks the window.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(servers): expose server connect and sync over IPC`.

### Task 6: Streaming playback

**Files:**
- Create: `src/backend/servers/stream.js`, `src/backend/servers/stream.test.js`
- Modify: `src/frontend/utils/sourcePath.js`, `src/main.js` (`echovault-audio` handler), `src/frontend/audio/WebAudioBackend.js` and its test, `src/frontend/store/player.js` and its test, `src/frontend/utils/audioFormat.js`, `src/backend/main/tracks.js`

**Interfaces:**
- Consumes: `accountFor`, `streamRequest`, `lyrics`, `needsConversion`.
- Produces:
  - `sourcePath.js`: `isServerPath(p): boolean`, `parseServerPath(p): { serverId: number, remoteId: string } | null`. Everything after the second slash is the remote id.
  - `buildServerStreamResponse(url, rangeHeader, { resolve }): Promise<Response>` for `echovault-audio://server/<serverId>/<encodeURIComponent(remoteId)>[?t=<seconds>]`.
  - `WebAudioBackend.load(path, { converted, knownDuration })`.

- [ ] **Step 1: Write failing tests:**
  - ids `a/b`, `a?b`, `a%b`, `a b` survive `parseServerPath` → stream URL → `resolve`.
  - `Range` is forwarded; upstream 206, `Content-Range`, `Content-Length`, `Content-Type` pass through; `Access-Control-Allow-Origin: *` is added.
  - the body is the upstream stream, not buffered (the response resolves before the fake body ends).
  - unknown server → 404; upstream unreachable → 502; a Subsonic JSON error body → 502.
  - backend: for `converted: true`, `duration` is `knownDuration`; `seek(60)` reloads with `?t=60` and `currentTime` reads 60 plus the element's time; raw streams seek on the element as today.
  - player: a `server://` path selects the web backend, queues no gapless next, and requests no waveform or replay gain.
  - `describeFormat({ file_path: "server://1/x", container: "flac", bitDepth: 24, sampleRate: 96000 })` → Hi-Res FLAC.
- [ ] **Step 2:** Run `npx vitest run --project backend stream` and `npx vitest run --project frontend`. Expected: new tests FAIL.
- [ ] **Step 3:** Implement. In `player.js`, `routeBackend` treats `isServerPath` like Apple library uploads, and every `startsWith("apple://")` check that guards gapless, waveform or engine-only work also excludes server paths. It passes `converted: needsConversion(track)` and `knownDuration: track.duration` to `load`. `tracks.js` `getLyrics` handles server paths first: adapter lyrics, then LRCLIB from the row's tags, with no `.lrc` file written.
- [ ] **Step 4:** Run both projects. Expected: PASS.
- [ ] **Step 5:** Commit `feat(player): stream server songs`.

### Task 7: Setup view and connector tile

**Files:**
- Create: `src/frontend/store/sources.js` (+ test), `src/frontend/components/settings/ServerCard.vue` (+ test)
- Modify: `SettingsConnectors.vue` (+ test), `brandMarks.js`, `settingsSearch.js`, both locale files

**Interfaces:**
- Consumes: `window.api.servers` (Task 5).
- Produces: `useSourcesStore()` with `servers: ServerInfo[]`, `load()`, `connect(input)`, `disconnect(id)`, `sync(id)`, and getter `sources: { id: string, type, name, icon, status, capabilities: string[], view?: string }[]`. Local is `{ id: "local" }`; a server's id is `String(server.id)`; Apple appears when signed in with `view: "/apple"`.

- [ ] **Step 1: Write failing tests:** tile `data-view="navidrome"` shows "Not connected", then the server name; signed out, the card has address, username, password and Connect; an `http://` address shows the unencrypted-password warning; `auth`, `unreachable`, `wrong-type` show three different messages and keep the fields; signed in shows name, user, song count, last sync, "Sync now", "Disconnect"; disconnect shows the `impact` counts and only then calls `disconnect`; `sources` contains only local when nothing else is connected.
- [ ] **Step 2:** Run `npx vitest run --project frontend ServerCard SettingsConnectors sources`. Expected: FAIL.
- [ ] **Step 3:** Implement following `LastfmCard.vue`. `ServerCard` takes the server type as a prop or from a small wrapper, so Jellyfin reuses it. Add the `settingsSearch` entry with `view: "navidrome"`.
- [ ] **Step 4:** Run the frontend project. Expected: PASS.
- [ ] **Step 5:** Commit `feat(settings): connect a Navidrome server`.

### Task 8: Source views, rail and badges

**Files:**
- Create: `src/frontend/components/SourceView.vue` (+ test)
- Modify: `src/frontend/router/index.js`, `SideNav.vue` (+ test), `TrackList.vue` (+ test), enhance entry points (`grep -rn "enhanceQueueAdd\|enhanceTrack" src/frontend`), `src/backend/main/tracks.js`, `src/preload.js`, both locale files

**Interfaces:**
- Consumes: `useSourcesStore().sources`, `isServerPath`.
- Produces: `getSourceTracks(db, sourceId): Track[]` and `window.api.getSourceTracks(sourceId)`; route `/source/:id`.

- [ ] **Step 1: Write failing tests:**
  - backend: `local` returns local rows plus winners that have a hidden local row; a server id returns its visible rows plus the winners of its hidden rows, with no repeats.
  - `SourceView`: header shows name, status, count; "Sync now" only with the `sync` capability; Songs, Albums, Artists tabs; `/source/2` compares ids as strings.
  - rail shows no source icons with only Local, and one per source otherwise; a source with `view` links there.
  - `TrackList`: server badge on `server://` rows only; rows of an offline server are dimmed; "show in folder" and Enhance are absent for them.
- [ ] **Step 2:** Run both projects. Expected: new tests FAIL.
- [ ] **Step 3:** Implement with `PageHeader`, `TrackList`, `EntityCard` and `Cover`. Group albums and artists in the view from the returned tracks. Rail icons use the existing tooltip and active pill. The view refetches on `onLibraryChanged`.
- [ ] **Step 4:** Run both projects. Expected: PASS.
- [ ] **Step 5:** By hand, `npm run start` against the real server (login in `~/.echovault-test.env`): connect, sync, confirm the song count matches Navidrome, play a FLAC and an MP3, seek both, like a song, add it to a playlist, open the Navidrome view, disconnect. Report ALAC and volume normalization as tested or not.
- [ ] **Step 6:** Commit `feat(library): add a view for each music source`.
