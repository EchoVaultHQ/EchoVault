# Jellyfin Music Source Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect a Jellyfin server in Settings → Connectors so its songs, likes, plays and playlists work like Navidrome's.

**Architecture:** The server layer from #144 is type-agnostic: sync, duplicates, streaming proxy, library writer, IPC, preload, source views and `ServerCard.vue` need no Jellyfin code. Add one adapter (`src/backend/servers/jellyfin.js`) with the same methods as `subsonic.js`, register it, and add the tile, logo, search entry and strings.

**Tech Stack:** Node `fetch`, Jellyfin REST API, Vue 3, vue-i18n, vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-music-servers-design.md` (read "Jellyfin calls" and "The server owns likes, playlists and plays").

## Global Constraints

- Tested server: Jellyfin 10.10.7.
- The password and token never reach the renderer or the logs. The token goes in the `Authorization` header, never in a URL.
- Errors are `ServerError` with code `auth` | `unreachable` | `wrong-type` | `failed`; messages never contain a URL.
- Take no code from Sonora (GPL-3.0).
- All strings in `src/locales/en.json` and `ja.json`. Every service shows its own logo.
- Logging via `logger.js`, no `console.log`.
- One Jellyfin and one Navidrome can be connected together.
- Branch `feat/jellyfin-source` off `main`. Leave the existing `package-lock.json` change uncommitted.

**Deviation from spec:** no `servers.device_id` write. `deviceId` is derived from host name, server URL and username (stable across sign-ins, nothing to store), and lives with the token in `secret`. The column stays NULL.

## Review Focus

- Jellyfin user with an empty password: Connect must work (Task 3).
- Address pasted from the browser (`/web/index.html#/home`): sign-in succeeds (Task 2).
- ALAC in `.m4a` versus AAC in `.m4a`: ALAC is converted, AAC is played as-is (Task 2).
- Song with no album, artist or `MediaSources`: sync does not crash (Task 2).
- Same song on Jellyfin and Navidrome with several artists: shown once (Task 2, artist joining).

---

### Task 1: Check the Jellyfin calls against a real server

The spec lists these calls as unverified. Do this before writing the adapter.

**Files:**
- Modify: `docs/superpowers/specs/2026-12-25-music-servers-design.md` (add "Verified against Jellyfin <version>", update "Still to verify")

Needs a server and a **non-admin** account with some music, including one ALAC file, one multi-artist song and one song with lyrics. Ask the user for one, or run `docker run -p 8096:8096 -v <music>:/media jellyfin/jellyfin:10.10.7`.

- [ ] **Step 1: Try each call with `curl`** (probe scripts and responses go in the scratchpad, not the repo)

Header: `Authorization: MediaBrowser Client="EchoVault", Device="probe", DeviceId="probe", Version="1"[, Token="…"]`

| # | Call | Confirm |
|---|---|---|
| 1 | `GET /System/Info/Public` | `ProductName`, `ServerName` |
| 2 | `POST /Users/AuthenticateByName` `{Username,Pw}` | `AccessToken`, `User.Id`; wrong password gives 401 |
| 3 | `GET /Items?userId=&includeItemTypes=Audio&recursive=true&fields=MediaSources&sortBy=DateCreated,SortName&startIndex=0&limit=500` | field names used in Task 2's test; `Container` and `Codec` values for FLAC, MP3, AAC, ALAC |
| 4 | `GET /Audio/{id}/stream?static=true` with `Range: bytes=100-` | 206 |
| 5 | `GET /Audio/{alacId}/stream.flac?static=false&audioCodec=flac&startTimeTicks=300000000` | FLAC audio starting at 30 s |
| 6 | `GET /Items/{albumId}/Images/Primary` | image |
| 7 | `GET /Audio/{id}/Lyrics` | shape; status when none |
| 8 | `POST` and `DELETE /UserFavoriteItems/{id}?userId=` | `UserData.IsFavorite` flips |
| 9 | `POST /Sessions/Playing` then `/Sessions/Playing/Stopped` `{ItemId}` | `UserData.PlayCount` rises by exactly 1 |
| 10 | `POST /Playlists` `{Name,UserId,MediaType:"Audio",Ids:[]}`; `GET /Playlists/{id}/Items?userId=`; `POST /Playlists/{id}/Items?ids=&userId=`; `DELETE /Playlists/{id}/Items?entryIds=`; `POST /Playlists/{id}` `{Name}`; `DELETE /Items/{id}` | each allowed for a non-admin owner; `PlaylistItemId` present |

- [ ] **Step 2: Record the results in the spec.** Where reality differs, change Task 2's URLs and test to match.
- [ ] **Step 3: Commit** `docs: verify the Jellyfin calls`

---

### Task 2: Jellyfin adapter

**Files:**
- Create: `src/backend/servers/jellyfin.js`
- Create: `src/backend/servers/jellyfin.test.js`
- Modify: `src/backend/servers/registry.js`

**Interfaces:**
- Consumes: `ServerError(code, message)` from `./errors.js`; `needsConversion({ container, bitDepth })` from `../../frontend/utils/sourcePath.js`.
- Produces: `createJellyfin(fetchImpl = fetch)` returning the same method set as `createSubsonic`:
  - `normalizeUrl(raw): string`
  - `signIn(url, username, password): Promise<{ secret: { token, userId, deviceId }, userId, serverName }>`
  - `listTracks(account)`: async generator of pages of `{ remoteId, title, artist, album, albumId, duration, container, codec, bitDepth, sampleRate, bitrate, size, coverId, liked, plays }`
  - `streamRequest(account, track, { timeOffset } = {}): { url, headers, converted }`
  - `coverRequest(account, coverId): { url, headers }`
  - `lyrics(account, remoteId): Promise<{ text, timestamps, synchronized } | null>`
  - `setStar(account, ids, on)`, `scrobble(account, remoteId)`
  - `playlists(account): Promise<[{ id, name, songIds }]>`, `createPlaylist(account, name): Promise<string>`, `renamePlaylist(account, id, name)`, `deletePlaylist(account, id)`, `addToPlaylist(account, id, songId)`, `removeFromPlaylist(account, id, songId)`
  - `account` is `{ url, username, secret }`, as `ipc.js` `accountFor` builds it.

**Decisions:**
- `normalizeUrl`: as `subsonic.js` (bare host gets `http://`, http/https only, path prefix kept), then drop a trailing `/web` or `/web/index.html` and any hash.
- `signIn`: first `GET /System/Info/Public`; no answer → `unreachable`; `ProductName !== "Jellyfin Server"` → `wrong-type`; then authenticate. `serverName` = `ServerName`.
- `deviceId` = sha1 hex of `` `${os.hostname()}|${url}|${username}` ``.
- One private `call(account, path, { method, query, body })`: header on every request, 30 s timeout, 401 → `auth`, other non-2xx → `failed`, fetch throws → `unreachable`, empty body (204) → `null`.
- Mapping: `RunTimeTicks / 1e7` → seconds; `Artists` joined with `" • "` (as Navidrome sends them), else `AlbumArtist`; `coverId` = `AlbumId` when `AlbumPrimaryImageTag`, else `Id` when `ImageTags.Primary`, else null.
- `container`/`bitDepth` must suit `needsConversion`: codec `alac` → `m4a`, bitDepth `BitDepth || 16`; `aac` → `m4a`, bitDepth null; `flac`/`mp3` → the codec; `opus`/`vorbis` → `ogg`; `pcm_*` in a `wav` container → `wav`; anything else → first entry of `Container.split(",")`. `codec` = the stream's `Codec`.
- Stream: original `/Audio/{id}/stream?static=true`; converted `/Audio/{id}/stream.flac?static=false&audioCodec=flac`, plus `startTimeTicks = floor(timeOffset) * 1e7` when > 0. `stream.js` and `WebAudioBackend` already handle the restart-to-seek.
- `scrobble`: playing then stopped (Task 1, row 9).
- `playlists`: `/Items?includeItemTypes=Playlist&recursive=true`, keep `MediaType === "Audio"`, then each one's items.
- `removeFromPlaylist`: read items, send the `PlaylistItemId`s whose `Id` matches as `entryIds`; none → no call.
- `setStar`: one request per id (the API takes one).

- [ ] **Step 1: Write the failing test**

```js
// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { createJellyfin } from "./jellyfin.js"
import { needsConversion } from "../../frontend/utils/sourcePath.js"

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const account = { url: "http://h", username: "me", secret: { token: "TOK", userId: "u1", deviceId: "d1" } }
const info = () => json({ ProductName: "Jellyfin Server", ServerName: "Den" })
const fetching = (...replies) => {
  const fn = vi.fn()
  for (const r of replies) fn.mockResolvedValueOnce(r)
  return fn
}
const item = (over = {}) => ({
  Id: "a", Name: "T", Artists: ["X", "Y"], Album: "Al", AlbumId: "al", AlbumPrimaryImageTag: "p",
  RunTimeTicks: 1_000_000_000, UserData: { IsFavorite: true, PlayCount: 3 },
  MediaSources: [{ Container: "flac", Size: 10, Bitrate: 900000, MediaStreams: [{ Type: "Audio", Codec: "flac", BitDepth: 24, SampleRate: 96000 }] }],
  ...over,
})
const collect = async (adapter) => {
  const pages = []
  for await (const page of adapter.listTracks(account)) pages.push(page)
  return pages
}

describe("normalizeUrl", () => {
  const { normalizeUrl } = createJellyfin()
  it.each([
    [" host:8096/ ", "http://host:8096"],
    ["http://h:8096/web/index.html#/home.html", "http://h:8096"],
    ["https://h/jellyfin/web/#/home", "https://h/jellyfin"],
  ])("%j -> %j", (raw, expected) => expect(normalizeUrl(raw)).toBe(expected))
  it.each(["", "ftp://h", "http://"])("rejects %j", (raw) => expect(() => normalizeUrl(raw)).toThrow())
})

describe("signIn", () => {
  it("keeps a token and no password", async () => {
    const fetch = fetching(info(), json({ AccessToken: "TOK", User: { Id: "u1" } }))
    const result = await createJellyfin(fetch).signIn("http://h", "me", "hunter2")
    expect(result).toMatchObject({ userId: "u1", serverName: "Den", secret: { token: "TOK", userId: "u1" } })
    expect(JSON.stringify(result)).not.toContain("hunter2")
    const [url, init] = fetch.mock.calls[1]
    expect(url).toBe("http://h/Users/AuthenticateByName")
    expect(JSON.parse(init.body)).toEqual({ Username: "me", Pw: "hunter2" })
    expect(init.headers.Authorization).toContain(`DeviceId="${result.secret.deviceId}"`)
  })
  it.each([
    ["auth", () => fetching(info(), new Response("", { status: 401 }))],
    ["unreachable", () => vi.fn().mockRejectedValue(new TypeError("fetch failed http://h"))],
    ["wrong-type", () => fetching(new Response("<html>"))],
    ["wrong-type", () => fetching(json({ "subsonic-response": {} }))],
  ])("reports %s without the URL", async (code, fetch) => {
    const error = await createJellyfin(fetch()).signIn("http://h", "me", "pw").catch((e) => e)
    expect(error.code).toBe(code)
    expect(error.message).not.toContain("http")
  })
})

describe("listTracks", () => {
  it("pages until a short page and maps the fields", async () => {
    const full = Array.from({ length: 500 }, (_, i) => item({ Id: `i${i}` }))
    const fetch = fetching(json({ Items: full }), json({ Items: [item()] }))
    const pages = await collect(createJellyfin(fetch))
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get("startIndex")).toBe("500")
    expect(fetch.mock.calls[0][0]).not.toContain("TOK")
    expect(pages[1][0]).toEqual({
      remoteId: "a", title: "T", artist: "X • Y", album: "Al", albumId: "al", duration: 100,
      container: "flac", codec: "flac", bitDepth: 24, sampleRate: 96000, bitrate: 900000,
      size: 10, coverId: "al", liked: true, plays: 3,
    })
  })
  it.each([
    ["alac", "m4a", 16, true],
    ["aac", "m4a", 16, false],
    ["opus", "ogg", null, false],
    ["ape", "ape", 16, true],
  ])("maps %s so conversion is right", async (codec, container, depth, converts) => {
    const source = { Container: container, MediaStreams: [{ Type: "Audio", Codec: codec, BitDepth: depth }] }
    const [[track]] = await collect(createJellyfin(fetching(json({ Items: [item({ MediaSources: [source] })] }))))
    expect(needsConversion(track)).toBe(converts)
  })
  it("survives a song with nothing but an id and a name", async () => {
    const [[track]] = await collect(createJellyfin(fetching(json({ Items: [{ Id: "z", Name: "Bare" }] }))))
    expect(track).toMatchObject({ remoteId: "z", artist: "", album: "", albumId: null, duration: 0, coverId: null, liked: false, plays: 0 })
  })
})

describe("requests", () => {
  const { streamRequest, coverRequest } = createJellyfin()
  it("streams the original with the token in the header only", () => {
    const request = streamRequest(account, { remoteId: "a", container: "flac" }, { timeOffset: 30 })
    expect(request.url).toBe("http://h/Audio/a/stream?static=true")
    expect(request.headers.Authorization).toContain('Token="TOK"')
    expect(request.converted).toBe(false)
  })
  it("converts ALAC to FLAC and seeks by ticks", () => {
    const request = streamRequest(account, { remoteId: "a", container: "m4a", bitDepth: 16 }, { timeOffset: 30.7 })
    const url = new URL(request.url)
    expect(url.pathname).toBe("/Audio/a/stream.flac")
    expect(Object.fromEntries(url.searchParams)).toEqual({ static: "false", audioCodec: "flac", startTimeTicks: "300000000" })
  })
  it("asks for the album image", () => {
    expect(coverRequest(account, "al").url).toBe("http://h/Items/al/Images/Primary")
  })
})

describe("lyrics", () => {
  it("maps timed lines to seconds", async () => {
    const fetch = fetching(json({ Lyrics: [{ Text: "a", Start: 10_000_000 }, { Text: "b", Start: 30_000_000 }] }))
    const result = await createJellyfin(fetch).lyrics(account, "a")
    expect(result).toMatchObject({ text: "a\nb", synchronized: true })
    expect(result.timestamps[0]).toEqual({ startTime: 1, endTime: 3, text: "a" })
  })
  it("is null on 404", async () => {
    expect(await createJellyfin(fetching(new Response("", { status: 404 }))).lyrics(account, "a")).toBeNull()
  })
})

describe("likes and playlists", () => {
  const recording = (answer = () => null) => {
    const calls = []
    const adapter = createJellyfin(async (url, init = {}) => {
      const parsed = new URL(url)
      calls.push([init.method ?? "GET", parsed.pathname, parsed.searchParams])
      const body = answer(parsed.pathname)
      return body ? json(body) : new Response(null, { status: 204 })
    })
    return { adapter, calls }
  }
  it("stars and unstars one id per request", async () => {
    const { adapter, calls } = recording()
    await adapter.setStar(account, ["1", "2"], true)
    await adapter.setStar(account, ["1"], false)
    expect(calls.map(([m, p]) => [m, p])).toEqual([["POST", "/UserFavoriteItems/1"], ["POST", "/UserFavoriteItems/2"], ["DELETE", "/UserFavoriteItems/1"]])
  })
  it("lists only audio playlists", async () => {
    const { adapter } = recording((path) =>
      path === "/Items"
        ? { Items: [{ Id: "p", Name: "Road", MediaType: "Audio" }, { Id: "v", Name: "Films", MediaType: "Video" }] }
        : { Items: [{ Id: "a" }, { Id: "b" }] })
    expect(await adapter.playlists(account)).toEqual([{ id: "p", name: "Road", songIds: ["a", "b"] }])
  })
  it("removes a song by its entry ids", async () => {
    const { adapter, calls } = recording((path) =>
      path === "/Playlists/p/Items" ? { Items: [{ Id: "a", PlaylistItemId: "e1" }, { Id: "b", PlaylistItemId: "e2" }] } : null)
    await adapter.removeFromPlaylist(account, "p", "a")
    const [method, , query] = calls.at(-1)
    expect([method, query.get("entryIds")]).toEqual(["DELETE", "e1"])
  })
})
```

- [ ] **Step 2: Run** `npx vitest run src/backend/servers/jellyfin.test.js`. Expected: FAIL, cannot resolve `./jellyfin.js`.
- [ ] **Step 3: Implement `createJellyfin`** per the decisions above, and add `jellyfin: createJellyfin()` to `ADAPTERS` in `registry.js`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(servers): add Jellyfin adapter`

---

### Task 3: Jellyfin tile, logo and strings

**Files:**
- Create: `src/frontend/assets/brands/jellyfin.svg`
- Modify: `src/frontend/components/settings/brandMarks.js`
- Modify: `src/frontend/components/settings/SettingsConnectors.vue` (`items: [serverTile("jellyfin"), serverTile("navidrome")]`)
- Modify: `src/frontend/components/settings/settingsSearch.js`
- Modify: `src/frontend/components/settings/ServerCard.vue` (`canConnect`)
- Modify: `src/locales/en.json`, `src/locales/ja.json`
- Test: `SettingsConnectors.test.js`, `ServerCard.test.js`, `ui/BrandMark.test.js`

**Interfaces:**
- Consumes: registry type `"jellyfin"` (Task 2).
- Produces: `BRAND_MARKS.jellyfin = { src }`; `settings.connectors.jellyfin.{title,description,addressExample}`.

- [ ] **Step 1: Write failing tests**, following each file's existing Navidrome case:
  - `BrandMark.test.js`: `type: "jellyfin"` renders an `img.brand-mark`.
  - `SettingsConnectors.test.js`: `[data-view="jellyfin"]` and `[data-view="navidrome"]` both exist; with only a Navidrome server, the Jellyfin tile shows "Not connected".
  - `ServerCard.test.js`: with `type: "jellyfin"`, address and username filled and password empty, the submit button is enabled.
- [ ] **Step 2: Run** `npx vitest run src/frontend/components/settings src/frontend/components/ui/BrandMark.test.js`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement.**
  - Logo: download `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/jellyfin.svg` (the source used for Navidrome's). Read it before committing: no scripts or external links.
  - Search entry: `{ tab: "connectors", anchor: "jellyfin", view: "jellyfin", title: "settings.connectors.jellyfin.title", desc: "settings.connectors.jellyfin.description" }`.
  - `canConnect`: drop `&& password.value !== ""` (a wrong or missing password already gets the server's `auth` error). Update any existing test that expects the button disabled for an empty password.
  - en: title `Jellyfin`, description `Stream your Jellyfin library alongside your local files.`, addressExample `http://192.168.1.10:8096`. ja: description `Jellyfin のライブラリをローカルの曲と一緒に再生します。`.
- [ ] **Step 4: Run** `npx vitest run --project frontend`, then `npx vitest run src/backend/servers/jellyfin.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): connect a Jellyfin server`

---

### Task 4: End-to-end check by hand

**Files:** `README.md` / `docs/index.html` only if they list supported sources.

- [ ] **Step 1: `npm run start`**, connect Jellyfin with the non-admin account.
- [ ] **Step 2: Confirm each**, fixing with a test in `jellyfin.test.js` when one fails:
  - Sync count matches the server; covers show; Jellyfin badge and source view appear.
  - FLAC plays and seeks; ALAC plays and seeks, with the right duration.
  - Like, play count, and playlist create/rename/add/remove/delete show in Jellyfin's web UI.
  - A song also on Navidrome or local appears once.
  - Server stopped: rows stay, playing shows a toast. Disconnect removes only Jellyfin rows.
  - No token or password in the log file.
- [ ] **Step 3: Commit** any fixes and docs.
