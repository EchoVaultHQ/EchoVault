# Jellyfin and Navidrome in the library

Date: 2026-12-25. Status: approved.

## Intent

EchoVault should be one player for all of a listener's music libraries. This adds two server
types, Jellyfin and Navidrome. Their APIs differ (Jellyfin has its own, Navidrome speaks
Subsonic), so each gets an adapter; everything else is shared. Server songs sit in the same Songs, Albums, Artists, search, queue,
liked and playlist screens as local files.

## Goals

- A Jellyfin tile and a Navidrome tile in Settings → Connectors, each with its own setup view.
- Server songs in the existing library screens, marked as coming from a server.
- Songs stream from the server while they play. Audio is never downloaded first.
- A server layer where an adapter plugs in without touching sync, playback or screens.

Build Navidrome end to end first (with the shared server layer), then add the Jellyfin adapter and
tile.

## Non-goals (first version)

- Server playlists, and writing likes, playlists or play state back to the server.
- Native-engine playback of server songs (no bit-perfect, gapless, DSD or replay gain for them).
- Loudness scan, enhance, waveform and "show in folder" for server songs.
- Offline copies.
- More than one server per server type in the UI (the tables allow it). One Jellyfin and one
  Navidrome can be connected together.
- Subsonic servers other than Navidrome: they may work, but are not tested or advertised.
- Self-signed HTTPS certificates.
- Live updates and periodic sync.

## Anti-goals

These would make the feature a failure even if it works:

- Waiting for a whole file before sound starts.
- An unreachable server removing songs, likes or playlist entries.
- Local libraries behaving differently when no server is connected.
- The server password or token reaching the renderer or the logs.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| Copy the server's song list into the `tracks` table | Existing queries, likes and playlists work. Needs a sync step. | **Chosen** |
| Ask the server live and merge in each screen | Always current. Every list, search, sort and playlist merges two sources; offline leaves holes. | Rejected |
| A separate Jellyfin screen, like Apple Music | Smallest. Not one library. | Rejected |

The layout follows the Sonora player: one provider interface per server type, a kept snapshot of
the server's songs, both sources shown together with a badge. Sonora keeps the
snapshot outside its local library; we keep it in SQLite so queries do the joining. Sonora is
GPL-3.0 and EchoVault is MIT, so take the design only, never code.

## One pattern for every source

A source is anything music comes from: Local, a server, later a streaming service. Each is
described once, in `src/frontend/store/sources.js`:

`{ id, type, name, icon, status, capabilities, view? }`

- Each connected source gets an icon in the sidebar rail, opening `/source/:id`. The icons appear
  once anything besides Local is connected.
- One `SourceView.vue` serves them all, built from `Shelf`, `EntityCard` and `TrackList`: a header
  (name, status, song count, "Sync now" where it applies) and Songs, Albums and Artists tabs.
- A source view shows what is available on that source, including songs whose winning copy is
  elsewhere. The row shown is still the winner, so likes and playlists stay right.
- `capabilities` adds what a source has beyond its saved songs (`sync` now; `browse` and
  `catalogSearch` for streaming services), so `SourceView` never branches on `type`.
- `view` replaces `SourceView` for a source that needs its own screen. Apple Music registers its
  current screen this way and changes no further in this work.

Adding a source means an adapter, a descriptor and a setup view.

## Streaming services

Apple Music stays a separate screen in this work; Spotify and YouTube Music are not part of it.
Servers and local folders are finite libraries with plain audio files. Streaming services are huge
catalogs with protected playback, so their catalogs are never copied.

The intended later path: a service syncs only what the listener saved (songs, albums, playlists)
into the same `tracks` table, so it joins the library, its own source view, playlists and queue. Catalog search
and browse stay on the service's own screen. Playback goes to that service's own player backend,
picked by the path, as `apple://` is today. Each service needs its own spec, starting with what its
API and terms allow.

## Server layer

New folder `src/backend/servers/`:

- `jellyfin.js`, `subsonic.js`: the adapters, the only files that know each API.
- `sync.js`: reconciles an adapter's song list with the database. Server-type agnostic.
- `credentials.js`: stores tokens.
- `ipc.js`: `registerServerHandlers`, added to `registerAllHandlers`.

An adapter provides:

| Function | Returns |
|---|---|
| `signIn(url, username, password)` | `{ secret, userId, serverName }` |
| `listTracks(account)` | async pages of `{ remoteId, title, artist, album, albumId, duration, container, codec, bitDepth, sampleRate, bitrate, size, coverId }` |
| `streamRequest(account, track)` | `{ url, headers }` |
| `coverRequest(account, coverId)` | `{ url, headers }` |
| `lyrics(account, remoteId)` | text or `null` |

An adapter also turns its server's "bad credentials" reply into one shared error, so sync and the
UI handle it the same way.

### Jellyfin calls

Tested server: 10.10.7. Every request after sign-in carries
`Authorization: MediaBrowser Client="EchoVault", Device=…, DeviceId=…, Version=…, Token=…`.

- Sign-in: `POST /Users/AuthenticateByName`. `DeviceId` is made once and kept with the token.
- Songs: `GET /Items?userId=…&includeItemTypes=Audio&recursive=true&fields=MediaSources&startIndex=…&limit=500`
- Original file: `GET /Audio/{id}/stream?static=true`
- Converted: `GET /Audio/{id}/universal` with FLAC as the target
- Cover: `GET /Items/{albumId}/Images/Primary`
- Lyrics: `GET /Audio/{id}/Lyrics`

### Navidrome (Subsonic) calls

Every request carries `u`, `t`, `s`, `v`, `c=EchoVault` and `f=json` in the query string, where
`t = md5(password + salt)`. There is no session token: make one salt at sign-in, keep `t` and `s`
(encrypted, like a token) and drop the password. They grant the same access as a password, and they
sit in the URL, so never log request URLs. A wrong password comes back as HTTP 200 with error code
40.

- Sign-in: `GET /rest/ping`
- Songs: `GET /rest/search3?query=&songCount=500&songOffset=…&artistCount=0&albumCount=0` (an
  empty query lists the whole library)
- Original file: `GET /rest/stream?id=…&format=raw`
- Converted: `GET /rest/stream?id=…&format=flac`
- Cover: `GET /rest/getCoverArt?id=…`
- Lyrics: `GET /rest/getLyricsBySongId?id=…` (OpenSubsonic)

## Data

- New table `servers(id, type, url, name, user_id, username, device_id, last_synced_at)`, with
  `type` `jellyfin` or `navidrome`. `user_id` and `device_id` are NULL for Navidrome.
- New `tracks` columns: `server_id` (foreign key to `servers`, `ON DELETE CASCADE`), `remote_id`,
  `container`, `codec`, `shadowed_by` (foreign key to `tracks`, `ON DELETE SET NULL`).
- Server rows have `folder_id` and `content_hash` NULL and
  `file_path = server://<servers.id>/<remoteId>`. The path is the key the rest of the app already
  uses, and it does not name the server type.
- Tokens (for Navidrome, `t` and `s`) are encrypted with `safeStorage`, as Apple Music does. Without OS encryption the token is
  kept in memory only and the listener signs in again next launch.

## Sync

One direction, server to EchoVault. Runs after sign-in, in the background on launch, and from
"Sync now".

1. Fetch every page. Upsert by `(server_id, remote_id)`. Likes, play counts and playlist entries
   are not touched by an update.
2. Only if every page arrived, remove rows the server no longer lists.
3. Before removing, pair removed and added songs with the same title, artist, album and duration
   (within 2 s). A pair is a move or rename on the server: carry likes, play counts and playlist
   entries to the new row.
4. Mark duplicates (below).
5. Send `library:changed`.

One sync per server at a time. A rejected token stops the sync and asks the listener to sign in
again; nothing is removed.

Covers are images only: one per album, saved under `userData/covers` and written to
`tracks.cover`, so thumbnails and the Album theme work unchanged. A failed cover leaves the
placeholder and does not fail the sync.

## Duplicates

Songs with the same title, artist, album and duration (within 2 s) from different sources are one
song. The copy that shows is the local one, or else the one from the server connected first. The
others are hidden: `shadowed_by` points to the winning row, and list, search, artist and count
queries skip hidden rows. Likes, play counts and playlist entries on a hidden row move to the
winner. If the winner goes away, the column clears itself and the pass picks the next copy.
Recheck after each server sync, each local scan and each disconnect. Two copies within the same
source are left to the existing rules.

## Sources and views

Every screen shows all sources together. A source is Local or one connected server.

| Screen | Behaviour |
|---|---|
| Home, Songs, Albums, Artists, search, Liked | All sources in one list |
| Album page | Matched by album name, as today, so one album can hold tracks from several sources |
| Artists | Matched with the same name normalization the scanner uses |
| Playlists | One playlist can mix sources |
| Queue, player bar, immersive, mini player | Source makes no difference |

- The all-sources screens have no source filter; each source's own view does that job.

- A row whose winning copy is on a server carries that server's badge. Local rows carry none.

## Existing code that must skip server rows

Each of these assumes a track is a file. Missing one loses data or fails.

| Where | What would go wrong |
|---|---|
| `CLEAN_ORPHAN_TRACKS` | With no folders left, `NULL NOT IN (empty)` is true and every server row is deleted. |
| `mergeMetadataDuplicates` | Merges a server row into a local one and deletes it. |
| `GET_KNOWN_TRACKS`, `GET_UNPROBED_PATHS` | The scanner treats server rows as files to check or probe. |
| `GET_LOUDNESS_CANDIDATES` | The loudness scan tries to open them. |
| Enhance entry points | Offers to enhance a song with no file. |

The fallback schema in `db/index.js` and the column migrations in `migrations.js` need the same
changes as `schema.sql`.

## Playback

- Server paths play on the web backend, routed like Apple library uploads in `routeBackend`. The
  native engine only opens local files.
- `toStreamUrl` maps `server://…` to `echovault-audio://server/<serverId>/<remoteId>`.
- The main process asks the adapter for the stream, forwards the `Range` header and passes the
  response through as it arrives. The token stays in the main process. The renderer can name only a
  configured server and a track id, never a URL.
- The original file is used when Chromium can decode its codec (FLAC, MP3, AAC, Opus, Vorbis,
  WAV). Anything else, ALAC included, is converted to FLAC by the server.
- Gapless queueing, replay gain and waveform requests are skipped for server paths.
- `describeFormat` reads `container` when the path has no extension.
- Lyrics: ask the server first, then the existing online lookup.
- Play counts and Last.fm scrobbling work as for local songs.

## UI

- `SettingsConnectors.vue`: `jellyfin` and `navidrome` entries, each with a brand mark and a
  `settingsSearch.js` entry. Both views are one `ServerCard.vue` given the server type, since the
  form and signed-in state are the same. The tile status shows the server name, or "Not connected".
- Setup view, signed out: server address, username, password, Connect. A bare host gets `http://`.
  Over plain HTTP, say the password is sent unencrypted.
- Signed in: server name, user, song count, last sync, progress while syncing, "Sync now",
  "Disconnect".
- Disconnect removes the server's rows. The confirmation says how many songs, likes and playlist
  entries go with them.
- Library screens: badges, as in "Sources and views". Source views, as below.
- Server unreachable: its rows stay, dimmed, and playing one shows a toast.
- All strings in `en.json` and `ja.json`. Preload exposes `window.api.servers.*`.

## Errors

| Case | Result |
|---|---|
| Wrong password | Message in the setup view, fields kept |
| Address unreachable, or not that server type | Message saying which of the two |
| Token rejected | "Sign in again" on the tile; rows stay |
| Sync fails partway | Keep what was upserted, remove nothing, show the error |
| Stream fails | The player's existing failure path (toast, skip) |

## Testing

- `sync.js` with a fake adapter: add, update, remove, partial failure removes nothing, rename
  pairing, duplicate hiding across local and two servers, source view queries.
- Each row of the "must skip" table: a server row survives.
- `jellyfin.js` and `subsonic.js` against recorded responses: paging, field mapping, stream choice.
- The `backend` vitest project needs `better-sqlite3` built for Node's ABI (see `CLAUDE.md`), so
  run it that way for the database tests.
- By hand against a real server of each type with a non-admin account: sign in, sync, play, seek,
  disconnect.

## Verified against Navidrome 0.58.0 (2026-12-25)

- Sign-in works; a wrong password returns error 40.
- `search3` with an empty query lists the whole library, and paging is complete (388 songs).
- Original-file streams honour range requests, so they seek normally.
- Converted streams (MP3 and Opus tried) ignore ranges and send no length. Seek by restarting the
  stream with `timeOffset` (the `transcodeOffset` extension), and take the duration from the song
  record.
- Streams send no CORS header, so the proxy must add it.
- `getLyricsBySongId` and `getCoverArt` work.

## Still to verify

1. ALAC to FLAC conversion: the test library has no ALAC file.
2. Web-player volume normalization on a proxied stream.
3. Jellyfin with a non-admin account, and ALAC on a real ALAC file.

## Verified against Jellyfin 10.10.7 (2026-12-25)

With an admin account; 388 songs (FLAC 16/24-bit, MP3; no ALAC).

- Sign-in, listing, a repeated sync, and 387 covers work.
- Original streams answer range requests with 206, also through the app's proxy.
- `stream.flac` with `startTimeTicks` returns FLAC starting later in the song (tried by forcing a
  FLAC file down the converted route).
- Favourite on and off works; a reported play raises the count by exactly 1.
- Playlist create, add, remove, rename (songs kept) and delete work.
- Untimed lyrics come without `Start`. Songs outside an album folder have `Album` but no `AlbumId`.

## Later

- Native-engine playback: teach `Echovault-Engine` to decode from an HTTP stream (it opens files
  in `engine-core/src/decoder.rs`). Still streaming, not downloading.

## Left to the builder

Component layout inside the setup view, badge artwork, error wording, and how sync batches its
database writes.

## The server owns likes, playlists and plays (added 2026-12-25)

This replaces "read-only" above. `sonic.db` is a cache of what the server holds.

- **Likes** of a server song are starred and unstarred on the server; each sync brings the
  server's stars back. A song that is also a local file shows one like for both.
- **Plays** are scrobbled to the server, which keeps the count.
- **Playlists** of the server are shown in EchoVault, marked with its logo, and every change
  (create, rename, add, remove, delete) is made on the server first. They hold only songs that
  server has. EchoVault's own playlists stay on this computer and can mix sources.
- **Offline:** changes to likes and server playlists are refused with a message, not queued.
- **Disconnect** removes only the cache; nothing on the server changes.
- A connected server's address and sign-in can be edited from its card.
