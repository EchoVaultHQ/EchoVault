# Apple Music Widevine Playback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Play Apple Music inside Chromium with Widevine, and delete the FairPlay helper and its WSL2 path.

**Architecture:** Swap Electron for castlabs ECS, which ships Chromium's Widevine CDM. The main process does what Sonora does up to the license (sign-in cookie, `webPlayback`, playlist parse, license POST). The renderer plays the encrypted fMP4 through MSE + EME on its own `<audio>` element.

**Tech Stack:** castlabs `electron-releases` (`v45.5.0+wvcus`), EME, MSE, Vue 3, Pinia, vitest. No new npm packages.

**Spec:** `docs/superpowers/specs/2026-12-20-apple-music-design.md`. **This plan reverses its Section 3 decision** (it rejected option W1, castlabs + Widevine). Protocol behaviour comes from `sonorahq/sonora-core@b038fa28`, `crates/apple/src/{auth,stream}.rs`.

**Deliberately not ported:** Sonora's own CDM host, which hands decrypted samples to the app's decoder. That takes audio out from behind the protection. EME is the supported playback path and needs far less code.

## What you lose (decide before Task 1)

| | Today (FairPlay helper) | After |
|---|---|---|
| Quality | ALAC lossless / hi-res | AAC 256 or HE-AAC 64 only |
| EQ, normalization, exclusive output on Apple tracks | works | off (encrypted audio cannot enter Web Audio) |
| Platforms | Linux, Windows + WSL2 | Linux, Windows, macOS |
| Sign-in | Apple ID form in app | Apple's own web page |

The spec calls lossless the core product promise. If that still holds, stop: this plan is the wrong trade. The spec's other WSL-free option is W3 (native Windows loader, rated very high effort), which this plan does not cover.

## Global Constraints

- Node v24, ESM in `src/`, `forge.config.js` stays CommonJS.
- Logging via `electron-log`, tagged `"<module> :: <message>"`. No `console.log`.
- Tokens stay in the main process and are never logged. License bytes and challenges are never logged.
- User-facing strings go in both `src/locales/en.json` and `src/locales/ja.json`.
- Keep `contextIsolation: true`, `nodeIntegration: false`. New renderer calls go through `src/preload.js`.
- Unofficial Apple endpoints: may break any time and likely against Apple's terms.

## Review Focus

- Long track (over about 6 min at 256 kbps): plays to the end with no `QuotaExceededError`. (Task 4)
- Skip while a license or chunk fetch is in flight: old track never plays or raises an error over the new one. (Task 4)
- Account without subscription, or license refused: clear message, player moves out of loading. (Tasks 3, 5)
- First launch offline, CDM not yet installed: app opens, local playback works, Apple track says why it cannot play. (Task 1)
- Sign-in window closed by user: resolves as cancelled, no hang. (Task 2)

## Files

| File | Role |
|---|---|
| `src/backend/main/appleSignIn.js` (new) | Web sign-in window, returns `media-user-token` |
| `src/backend/main/applePlayback.js` (new) | `webPlayback`, playlist parse, license |
| `src/frontend/audio/AppleEmeBackend.js` (new) | `PlaybackBackend` over MSE + EME |
| `src/backend/main/{apple,appleStream,appleClient}.js`, `src/main.js`, `src/preload.js` | Rewire |
| `src/frontend/store/{player,apple}.js`, `components/settings/AppleMusicCard.vue` | Rewire |

---

### Task 1: castlabs Electron and feasibility gate

**Files:** Modify `package.json`, `src/main.js`. Create `scripts/spike-apple-eme.mjs` (throwaway, deleted in this task).

**Interfaces:** Produces `whenDrmReady(): Promise<boolean>` (false when the CDM failed to install).

- [ ] **Step 1:** `npm install "https://github.com/castlabs/electron-releases#v45.5.0+wvcus" --save-dev`. This is a step back from 45.7.0. Check the releases page first and take the newest 45.x.
- [ ] **Step 2:** In `app.whenReady`, start `components.whenReady()` without awaiting it before `createWindow()`; `whenDrmReady` resolves true/false and never rejects. Log `components.status()`. Guard for `components` being undefined (stock Electron).
- [ ] **Step 3:** `npm run start`. Expected: log shows the Widevine component with a version. `npx vitest run` stays as green as before.
- [ ] **Step 4: Gate.** Spike: with a subscriber `media-user-token` from env, call `webPlayback`, parse the playlist, `navigator.requestMediaKeySystemAccess("com.widevine.alpha")`, POST the challenge, play 60 s (past the 30 s preview point). Request shapes are in Task 3, pssh and append logic in Task 4.
  Expected: full audible playback on Linux, and on Windows from a VMP-signed package (Task 6 commands). The spec warns Apple refuses unsigned clients. **If Apple refuses the license or gives only a preview on either, stop and report. Nothing below is worth building.**
- [ ] **Step 5:** Delete the spike. Commit `build: switch to castlabs electron for widevine`.

### Task 2: Web sign-in

**Files:** Create `src/backend/main/appleSignIn.js`, `appleSignIn.test.js`. Modify `apple.js` (`apple:sign-in`, `apple:sign-out`), `preload.js`.

**Interfaces:** Produces `signInWithWindow({ BrowserWindow, session, parent, pollMs = 500 }): Promise<string | null>` (token, or null if closed). IPC `apple.signIn()` takes no arguments and returns `{ step: "done", storefront } | { step: "cancelled" } | { step: "failed", message }`.

- [ ] **Step 1: Failing tests** with fake `BrowserWindow`/`session`:

```js
it("ignores the empty cookie a signed-out page sets", ...) // cookies: "" then "AbCd==" -> resolves "AbCd=="
it("resolves null when the window is closed", ...)
it("ignores a media-user-token cookie from a non-apple.com domain", ...)
```

- [ ] **Step 2:** `npx vitest run src/backend/main/appleSignIn.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. Load `https://music.apple.com/login`, in-memory partition `apple-signin` (no `persist:`), `sandbox: true`, no preload. Clear the partition and close the window on every exit path.
- [ ] **Step 4:** Handler: `fetchDeveloperToken` → `setCredentials` → `getAccountStorefront` → `writeStoredAuth` (the body of today's `linkDrmAccount`). Remove `apple:submit-code`, `resend-code`, `cancel-sign-in`. Sign-out drops the `scope` argument.
- [ ] **Step 5:** Tests pass. Commit `feat(apple): sign in through apple's web page`.

### Task 3: Playback resolution and license (main)

**Files:** Create `src/backend/main/applePlayback.js`, `applePlayback.test.js`. Modify `apple.js`, `appleStream.js`, `appleClient.js`, `preload.js`.

**Interfaces:**
- `parsePlaylist(text, baseUrl): { fileUrl, keyUri, keyId: Buffer } | null`
- `createApplePlayback({ client, fetchImpl }): { resolve(trackId), license(trackId, challenge: Uint8Array): Promise<Uint8Array>, assetUrl(trackId) }`
- `resolve` returns `{ keyId: Uint8Array, mime, codec: "aac" | "he-aac", kbps: 256 | 64 }` and keeps `{ fileUrl, keyUri, songId }` in a Map (last 4 tracks).
- `client` gains `getCredentials(): Promise<{ devToken, mediaUserToken }>`.
- IPC `apple.resolve(trackId)`, `apple.license(trackId, challenge)`.
- `echovault-audio://apple-enc/<trackId>` proxies `assetUrl`, forwarding `Range`.

Fixed values:
- webPlayback: `POST https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/webPlayback`, body `{ salableAdamId }`.
- Flavors: `28:ctrp256` (mime `audio/mp4; codecs="mp4a.40.2"`), `32:ctrp64` (`mp4a.40.5`). Fall back to the other one.
- Playlist: file from `#EXT-X-MAP` `URI`; key from `#EXT-X-KEY` with `METHOD=ISO-23001-7`, never `skd://`; key id is the base64 after the last comma of the key URI.
- License: `POST .../wa/acquireWebPlaybackLicense`, body `{ challenge: base64, "key-system": "com.widevine.alpha", uri: keyUri, adamId: songId ?? trackId, isLibrary: false, "user-initiated": true }`, where `songId` is `songList[0].songId`. The reply's `license` is base64. HTTP 200 with non-zero `errorCode`, or no `license`, is a refusal (`err.code = "LICENSE_REFUSED"`).
- Headers on both: `Authorization: Bearer`, `X-Apple-Music-User-Token`, `Origin`/`Referer: https://music.apple.com`, through the same allowlisted `fetchWithRedirects` as `appleClient.js`.

- [ ] **Step 1: Failing tests:**

```js
const KEY = 'data:;base64,AAAAABozqhkAHa+aTGXMNg=='
// parsePlaylist: ISO-23001-7 + EXT-X-MAP "audio.mp4" -> fileUrl resolved against base, keyId.length === 16
// parsePlaylist: skd:// FairPlay-only playlist -> null
// resolve: prefers 28:ctrp256; falls back to 32:ctrp64; only 32:cbcp64 -> throws
// license: sends adamId = songList[0].songId; {errorCode: -1002} -> rejects code LICENSE_REFUSED
// non-https or non-apple asset host -> throws
```

- [ ] **Step 2:** `npx vitest run src/backend/main/applePlayback.test.js`, expect FAIL.
- [ ] **Step 3:** Implement. Library uploads (`i.…`) keep their current path untouched.
- [ ] **Step 4:** Run, expect PASS. Commit `feat(apple): resolve and license widevine streams`.

### Task 4: AppleEmeBackend (renderer)

**Files:** Create `src/frontend/audio/AppleEmeBackend.js`, `AppleEmeBackend.test.js`.

**Interfaces:**
- Consumes: `window.api.apple.resolve`, `.license`, `echovault-audio://apple-enc/<id>`.
- Produces: `class AppleEmeBackend extends PlaybackBackend`, `constructor({ volume, outputDeviceId, api, createAudio, MediaSourceImpl })`; `buildPssh(keyId: Uint8Array): Uint8Array`.

Rules:
- Own `Audio()` element. **Never** `createMediaElementSource`: protected media goes silent.
- `supportsGapless` false; `setNext` resolves false; `setEq`/`setNormalization` no-op; volume uses the same cubic taper as `WebAudioBackend`; `setOutputDevice` → `el.setSinkId`.
- `play()` awaits the pending load and rejects with its error.
- `setMediaKeys` once per element; one `MediaKeySession` per track, closed on the next load. Init data type `cenc`.
- Append in 1 MiB `Range` requests. On `QuotaExceededError`, `remove(0, currentTime - 10)` and retry; wait for playback to advance if nothing can be removed. Seek before the buffered start reloads the track, then seeks.
- A generation counter plus `AbortController`: every await rechecks it.

pssh (port of `widevine/src/lib.rs`): payload `08 01 | 12 <len> <keyId> | 1a 00 | 32 00`; box `size(u32) | "pssh" | 00000000 | edef8ba979d64acea3c827dcd51d21ed | payloadLen(u32) | payload`.

- [ ] **Step 1: Failing tests** with fake element, MediaSource and api:

```js
it("builds a pssh whose first 4 bytes equal its length and ends with keyId + 1a 00 32 00")
it("sends the CDM message to api.license and updates the session with the reply")
it("evicts and retries the same chunk after QuotaExceededError")
it("a second load() before the first resolves never appends or errors for the first")
it("play() rejects with LICENSE_REFUSED when the license fails")
it("never creates a media element source")
```

- [ ] **Step 2:** `npx vitest run src/frontend/audio/AppleEmeBackend.test.js`, expect FAIL.
- [ ] **Step 3:** Implement. Cover every method in `PlaybackBackend.js` so none throws (`outputState` "running", `outputSampleRate` 44100).
- [ ] **Step 4:** Tests pass. Commit `feat(apple): EME playback backend`.

### Task 5: Route the player and UI

**Files:** Modify `store/player.js` (~lines 88-105, 323-350, 1092-1100, 1240), `audio/WebAudioBackend.js` (remove catalog live-stream code: `appleCatalogId`, `#seekLiveStream`, `streamOffset`), `components/settings/AppleMusicCard.vue`, `components/settings/SignalPathCard.vue`, `utils/useSignalStages.js`, `store/apple.js`, `index.html`, `vite.main.config.mjs`, locales, and their tests.

**Interfaces:** Consumes `AppleEmeBackend`, `apple.signIn()`, `whenDrmReady`.

- [ ] **Step 1: Failing tests** in `player.test.js`: a numeric `apple://123` loads on the Apple backend; `apple://i.abc` stays on the web backend; a local file afterwards returns to the previous backend (web and native cases); volume and output device reach the Apple backend; a `LICENSE_REFUSED` load leaves `isLoading === false` with `playbackError` set.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Generalize the existing swap to pick one of three backends. Rebind `onEnded`/`onError` on each swap as today.
- [ ] **Step 4:** Settings card: one "Sign in" button and signed-in state. Remove runtime install, WSL notices, 2FA form, quality selector. EQ panel shows "not applied to Apple Music" while an Apple catalog track plays.
- [ ] **Step 5:** CSP: add `blob:` to `media-src` and `echovault-audio:` to `connect-src` in both files. Confirm no CSP violation in devtools.
- [ ] **Step 6:** Tests pass. Manual on Linux: play, pause, seek both ways, skip fast, next into local file, a 10 min track, sign out. Commit `feat(apple): play through widevine`.

### Task 6: Packaging, then delete the helper

**Files:** Modify `forge.config.js`, `.github/workflows/release.yml`, `.github/workflows/test.yml`, `apple.js`, `main.js`, `preload.js`, `CLAUDE.md`, `README.md`, `SPEC.md`, `docs/ARCHITECTURE.md`, the design spec. Delete `apple-helper/`, `apple-fairplay-manifest.json`, `resources/apple/`, `appleDownloader{,.test}.js`, `appleSidecar{,.test}.js`.

- [ ] **Step 1:** One-time, by the repo owner: `python3 -m pip install --upgrade castlabs-evs && python3 -m castlabs_evs.account signup` (free). Put the credentials in CI secrets.
- [ ] **Step 2:** Forge `postPackage` hook for win32 and darwin: `python3 -m castlabs_evs.vmp --no-ask sign-pkg <outputDir>`. macOS: before code signing. Windows: after. Linux: nothing. Fail the build if signing fails.
- [ ] **Step 3:** Remove the FairPlay IPC (`support`, `recheck-env`, `check-runtime`, `install-runtime`, `cancel-install`, `get/set-quality`, `setup-progress`, `stream-info` if unused), sidecar start/stop, the WSL bridge, `extraResource` `./resources/apple`, the forge `apple-helper` ignore rule, and the `build-apple-helper` CI job. `get-status` returns `{ supported: true, signedIn, storefront, drmReady }`.
- [ ] **Step 4:** `grep -rniE "wsl|fairplay|apple-helper|sidecar" src forge.config.js .github CLAUDE.md`. Expected: no hits.
- [ ] **Step 5:** `npx vitest run` passes; `npm run package`, then play an Apple track from the packaged app on Linux and Windows (fuses and asar integrity are on, so dev mode proves nothing). Commit `chore(apple): remove FairPlay helper and WSL2 path`.

**Release note:** old FairPlay libraries under `~/.config/echovault/apple/fairplay/` (inside WSL on Windows) are left behind and can be deleted by hand.
