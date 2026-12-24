# Apple Music Integration — Detailed Design Spec (Linux & Windows)

> [!WARNING]
> **Superseded on 2026-12-24.** The FairPlay helper and the WSL2 path described here were removed. Apple Music now plays through Widevine (AAC 256 kbps): see [`../plans/2026-12-24-apple-widevine-playback.md`](../plans/2026-12-24-apple-widevine-playback.md).

Status: Approved (decisions locked) · Date: 2026-12-20 · Targets: **Linux x86_64** & **Windows x86_64 (WSL2)** (macOS removed)

> [!IMPORTANT]
> **Core Platform Constraint:** Lyra authenticates and decrypts Apple Music Lossless/Hi-Res streams by running Apple's **Android x86_64 FairPlay libraries** through `libhybris-core.so` (glibc Linux linker). It runs natively on **Linux x86_64**. On **Windows x86_64**, EchoVault needs an explicit Windows execution strategy — Section 3 evaluates all viable alternatives and recommends a clean adapter-based architecture.

---

## 1. How Lyra Works (Reference Analysis)

Lyra splits Apple Music access into **one native Apple ID login** that feeds **two token planes**: a FairPlay/DRM plane (`lyra-fairplay`) and a web catalog/API plane (`lyra-apple`), joined by a streaming/decryption pipeline (`lyra-stream`).

### 1.1 End-to-End Flow

```mermaid
flowchart TD
    A["First launch: runtime check"] -->|missing .so libs| B["Download 22 pinned Android .so files\n(android/fairplay-libs.lock, SHA-256 verified)\n+ 3 stub libs to fairplay/rootfs/system/lib64"]
    A -->|ready| C["Load libhybris-core.so + q.so\n+ libCoreFP / libstoreservicescore / libandroidappmusic"]
    B --> C
    C --> D["Setup synthetic Android device identity\nMusic/4.9/Android/10/Samsung S9/7663313/.../<16-hex-id>"]
    D --> E["AuthenticateFlow::run(appleId, password)"]
    E -->|requiresHSA2VerificationCode| F["Block on auth_callback('2fa')\nappend 6 digits to password & resubmit"]
    F --> E
    E -->|responseType == 6| G["Start SVPlaybackLeaseManager\n+ SVFootHillSessionCtrl"]
    G --> H["Fetch tokens via Apple's signed URLRequest stack:\n1. storefrontId (RequestContext::storeFrontIdentifier)\n2. dev_token (sf-api-token-service)\n3. music_token / MUT (MZPlay createMusicToken)"]
    H --> I["Save session on disk (0600):\ndevice-id, mpl_db/, STOREFRONT_ID, MUSIC_TOKEN, session-ready"]
    H --> J["Scrape web developer JWT (iss=AMPWebPlay)\nfrom music.apple.com/us/browse -> /assets/index*.js"]
    I --> K["GET amp-api.music.apple.com/v1/me/storefront\nValidate MUT + resolve numeric storefront -> 2-letter code"]
    J --> K
    K --> L["Persist {developer_token, media_user_token, storefront}\nin OS keyring (fallback: credentials.json 0600)"]
```

### 1.2 Runtime & FairPlay Setup (`lyra-fairplay`, `android/`, `setup.rs`)

- **Cannot bundle proprietary binaries:** Apple's Android libraries are NOT shipped in releases. First run downloads 22 SHA-256-pinned `.so` files (~65 MB) listed in [`android/fairplay-libs.lock`](file:///C:/Users/Ankush/Documents/Github/lyra/android/fairplay-libs.lock) from a commit-pinned GitHub source (`WorldObservationLog/wrapper@2fd7e0ea...`) into `fairplay/rootfs/system/lib64/`.
- **Required linker & stubs:**
  - `android/libhybris-core.so` + `android/hybris-linker/q.so` (Apache-2.0, Bionic linker for glibc).
  - Three tiny stub libs: `libandroid.so`, `libOpenSLES.so`, `libdl.so`.
- **Environment variables** set before loading (`loader.rs`):
  - `HYBRIS_LINKER_DIR`, `HYBRIS_LD_LIBRARY_PATH`, `HYBRIS_ANDROID_LIB64`, `ANDROID_DNS_MODE=local`, `ANDROID_ROOT`, `ANDROID_DATA`.
- **Symbol hooks** registered via `hybris_set_hook_callback`: `__register_atfork`, `__memchr_chk`, `getaddrinfo`, `freeaddrinfo` (DNS reachability sorting).
- **Hard process constraints:**
  - Libraries **cannot be unloaded** once loaded.
  - Native C++ calls require **8 MiB thread stacks** (`FFI_STACK_SIZE = 8 << 20`).
  - Uncaught C++ exceptions are caught with `guard.c` (`lyra_guarded_call`).
  - `atexit` / C++ static destructors inside Apple's libraries hang on exit, so Lyra terminates via **`_exit(code)`**.
  - Exclusive `flock` on `session.lock` prevents two processes from sharing one session directory.
  - `clear_key_store()` deletes `kvs.sqlitedb*`, `kvs.db`, and `httpcache.sqlitedb*` before every start (stale keys decrypt to garbage); account DBs stay.

### 1.3 Credential Sign-In, 2FA & Attempt Limiter (`signin.rs`, `account.rs`, `client.rs`)

- **Device Identity (`session.rs`):** Generates one random 16-hex-char Android ID stored in `device-id` (legacy fallback: `dc28071e981c439e`) formatted as:
  `Music/4.9/Android/10/Samsung S9/7663313/en-US/en-US/<android_id>`
- **Native sign-in flow:**
  - Resolves mangled C++ symbols from `libstoreservicescore.so` and `libandroidappmusic.so` ([`apple.rs`](file:///C:/Users/Ankush/Documents/Github/lyra/crates/lyra-fairplay/src/android/apple.rs)).
  - Registers `AndroidPresentationInterface` dialog and credentials callbacks.
  - Calls `AuthenticateFlow::run()`.
  - When Apple raises `"Sign In"`, callback picks `"Use Existing Apple ID"`. Any other dialog picks button 0 and saves `"<title>: <message>"` as error text.
  - When `CredentialsRequest::requiresHSA2VerificationCode()` is true, callback blocks waiting for user input (up to **5 minutes**), strips non-digits, and submits **`password + code`** (Apple's mobile 2FA convention).
  - Empty reply cancels cleanly (sending bare password would burn a wrong-attempt counter).
  - Success is `AuthenticateResponse::responseType() == 6`.
- **State Machine & Timings (`account.rs`):**
  - `code_wait = 5m`, `auth_timeout = 7m`, `step_wait = 60s`, `resend_window = 10m`, `sign_out_wait = 15s`.
  - Holds password in zero-on-drop `Secret` memory only during sign-in + resend window.
  - Serializes calls via `FfiLock`: re-auth refuses ordinary key/decrypt/playlist calls immediately so playback never deadlocks waiting for a 2FA code.
- **Persistent Attempt Limiter (`signin.rs`):**
  - Apple locks accounts after repeated wrong passwords. Lyra persists `signin-pause` JSON `{failures, last, until}`.
  - **2** `InvalidCredentials` → pause **15 min**; `Locked` → pause **30 min**; failure history expires after **24 hours**.
  - Rejected/expired 2FA codes, timeouts, cancels, and setup errors do **not** increment the failure count.
- **Sign-Out (`signout.rs`):**
  - Crash-safe durable marker `logout-pending` (`account` vs `device` scope).
  - **Account sign-out** deletes `mpl_db/`, `STOREFRONT_ID`, `MUSIC_TOKEN`, `drm-state`, `session-ready`, `2fa.txt`, `signin-pause`, and 40-char uppercase-hex key files, keeping `device-id`, `adi.pb`, `IC-Info.sids`, `fsi.pdat` so signing back in typically skips 2FA.
  - **Device sign-out ("Forget This Device")** deletes those device identity files too.

### 1.4 Token Acquisition (How Login Becomes API Access)

Once `AuthenticateFlow` completes, `Client::fetch_tokens()` runs through Apple's signed `storeservicescore::URLRequest` stack:

| Step | Endpoint / Call | Purpose |
|---|---|---|
| 1. Numeric storefront | `RequestContext::storeFrontIdentifier` | Returns e.g. `143441-2,31`; strip `-...` → `143441` (`STOREFRONT_ID`). |
| 2. Android dev token | `GET https://sf-api-token-service.itunes.apple.com/apiToken?clientId=musicAndroid&version=1` | Returns `{ "token": "..." }`. |
| 3. Media-User-Token (MUT) | `POST https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/createMusicToken` | Body: `{ guid, assertion: dev_token, "tcc-acceptance-date": epochMs }`. Headers: `X-Apple-Requesting-Bundle-Id: com.apple.android.music`, `X-Apple-Requesting-Bundle-Version: Music/4.9 Android/10 model/Samsung S9 build/7663313 (dt:66)`. Returns `{ "music_token": "..." }` (`MUSIC_TOKEN`). |
| 4. Web dev JWT | `GET https://music.apple.com/us/browse` → `/assets/index[~-]*.js` | Scrapes JWT whose payload `iss == "AMPWebPlay"`. Cached in `devtoken.json` until 1h before `exp`. |
| 5. Verify & resolve storefront | `GET https://amp-api.music.apple.com/v1/me/storefront` | Uses `Authorization: Bearer <web_dev_jwt>` + `Media-User-Token: <mut>`. Proves API access and resolves `143441` → `"us"`. |

On startup with a saved session, Lyra boots straight from cached `MUSIC_TOKEN` + `STOREFRONT_ID` and refreshes tokens asynchronously 5 seconds later (`renew_tokens_later()`).

### 1.5 Music Retrieval & Playback Pipeline

Lyra handles **two distinct track types**:

#### A. Catalog Tracks (numeric adam ID, FairPlay CBCS-encrypted HLS)

1. **Metadata & master playlist URL:**
   - Primary: `GET https://amp-api.music.apple.com/v1/catalog/{storefront}/songs/{id}?extend=extendedAssetUrls` → `attributes.extendedAssetUrls.enhancedHls` and `attributes.audioTraits`.
   - Device-authenticated fallback / Hi-Res (96/192 kHz ALAC): `hybris_get_m3u8(adam_id)`:
     - If subscription allows downloads (`FairPlay::getSubscriptionStatus()` record 2 state `2|3`): `PurchaseRequest` with URL bag key `"subDownload"`, buyParams `salableAdamId={adam}&price=0&pricingParameters=SUBS&productType=S`.
     - Otherwise: `SVPlaybackLeaseManager::requestAsset(adam_id, ["HLS"], offline=false)`.
2. **Master HLS variant selection (`hls.rs`):**
   - Hi-Res / Lossless: `CODECS="alac"`, `AUDIO="audio-alac-stereo-<rate>-<bits>"` (capped at 48 kHz for Lossless, 192 kHz for Hi-Res).
   - Atmos: `CODECS="ec-3"`, `AUDIO="audio-atmos-<kbps>"` (Apple prefixes `2`, e.g., `2768` → 768 kbps).
   - AAC fallback: `CODECS="mp4a.40.2"`, `AUDIO="audio-stereo-<kbps>"` (256 kbps).
3. **Media HLS playlist parsing (`CbcsMedia`):**
   - Single byte-ranged fMP4 (`#EXT-X-BYTERANGE`), `#EXT-X-MAP` init section.
   - Filters `#EXT-X-KEY` to `KEYFORMAT` containing `streamingkeydelivery` (`skd://...`).
4. **Range streaming & fMP4 parsing (`fmp4.rs`, `stream.rs`):**
   - Streams byte ranges with automatic resume on socket drop.
   - Tracks Akamai/Apple signed URL expiry (`hdnea=...~exp=...`).
5. **FairPlay key acquisition (`client.rs`):**
   - Segment 0 uses shared prefetch key `skd://itunes.apple.com/P000000000/s1/e1` with adam ID `"0"` (pre-warmed on startup to hide ~5 s class-load latency).
   - Track segments use the segment's `skd://` URI + track adam ID (pre-warmed on background worker).
   - Calls `SVFootHillSessionCtrl::getPersistentKey(..., "com.apple.streamingkeydelivery", "1", "https://play.itunes.apple.com/WebObjects/MZPlay.woa/music/fps", "simplified", FAIRPLAY_CERT)` → `decryptContext()` → `kdContext()`.
   - Caches up to 64 `(adam, uri)` contexts (prefetch key pinned).
6. **CBCS decryption (`cbcs.rs`):**
   - Full-subsample or pattern (`crypt`/`skip`) AES-CBC decryption via `NfcRKVnxuKZy04KWbdFu71Ou(kd_ctx, selector=5, buf, buf, whole_16_bytes)`.
   - Lease refresh bumps `epoch` and frees contexts; `HYBRIS_ERR_STALE_CONTEXT` evicts stale entries, reopens key, and retries.
7. **Decoding:** Decrypted ALAC / AAC / E-AC-3 packets feed Symphonia → audio output.

#### B. Personal Uploads / Matched Library Songs (`i.…` ID, unencrypted HTTPS)

- `POST https://play.itunes.apple.com/WebObjects/MZPlay.woa/wa/webPlayback`
  - Headers: `Authorization: Bearer <web_dev_jwt>`, `X-Apple-Music-User-Token: <mut>`, `Origin: https://music.apple.com`, `Referer: https://music.apple.com/`, `Content-Type: application/json`.
  - Body: `{ "universalLibraryId": "i.xxx", "isLibrary": true }`.
  - Returns `.songList[0].assets[0].URL` — plain HTTPS audio file, no FairPlay decryption needed.

#### C. Catalog, Library, Search, Favorites & Lyrics (`lyra-apple`)

All requests go to `https://amp-api.music.apple.com/v1/...` with `Authorization: Bearer <web_dev_jwt>`, optional `Media-User-Token: <mut>`, `Origin: https://music.apple.com`, `Referer: https://music.apple.com/`, browser `User-Agent`, `Accept: application/json`.
- Storefront / locale: `/v1/me/storefront`, `/v1/storefronts/{sf}`.
- Browse / Home / Search / Library / Albums / Artists / Playlists / Radio: standard Apple Music JSON:API endpoints.
- Favorites: `POST /v1/me/favorites?ids[songs]={id}` (note: public API has no unfavorite).
- Lyrics: TTML XML parsed into timed lines, word/syllable spans, `ttm:agent`, and background vocals (`ttm:role="x-bg"`).

#### D. Offline/Pinned Downloads (`downloads.rs`)

- Stores the **still-encrypted** fMP4 (`media.mp4`) plus a `Receipt` JSON (`song`, `variant`, `master`, `media`, `bytes`, `checksum`).
- No decrypted audio or FairPlay keys are written to disk; playback still requires a network connection to obtain the FairPlay key.

---

## 2. Goals & Non-Goals for EchoVault

### Goals
- Support **Linux x86_64** and **Windows x86_64** (matching EchoVault's AI Enhancer platform scope in [`downloader.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/downloader.js)).
- Native Apple ID + password + 2FA login inside EchoVault (**Settings → Connectors → Apple Music**), with persistent attempt limiting, resend/cancel, account sign-out, and "Forget This Device".
- Full Apple Music catalog/library experience: Home/recommendations, Search, Library (songs/albums/artists/playlists), Favorites, Radio, and synced TTML lyrics.
- Hi-Res Lossless (up to 24-bit/192 kHz ALAC) and AAC-256 fallback streaming via EchoVault's existing player, EQ, volume normalization, right-panel lyrics/queue, tray controls, dynamic album palette, and Last.fm scrobbling.
- Pinned encrypted downloads with integrity verification (matching Lyra's model — no decrypted audio saved to disk).
- Reuse EchoVault's established patterns: `safeStorage` (like `lastfm.js`), SHA-256 manifest downloader (like `downloader.js`), JSON-lines sidecar manager (like `engine.js`), `echovault://` cover caching, `echovault-audio://` byte-range streaming, `vue-i18n` (`en.json` + `ja.json`), and shared UI primitives (`PageHeader`, `Shelf`, `EntityCard`, `TrackList`, `SettingCard`).

### Non-Goals / Anti-Goals
- **macOS support is explicitly out of scope / removed from this plan.**
- **No redistribution of Apple's proprietary Android `.so` files** in EchoVault installers, repo, or GitHub releases.
- **No in-process `libhybris` / ELF loading inside Electron's main process** (see Section 4.1).
- **No plaintext passwords on disk or in logs**; no credentials in renderer `localStorage`.
- **No offline DRM-free ripping or decrypted-file export.**
- **No Dolby Atmos JOC / 7.1.4 binaural HRTF in v1** (deferred; requires SADIE II + OpenJOC pipeline).
- **No merging Apple Music tracks into the local `tracks` table** (avoids breaking folder scanning, `chokidar` watching, `trackDedupe.js`, and Enhance Studio assumptions).

---

## 3. Windows Compatibility Alternatives (Research & Comparison)

Because Lyra's `libhybris-core.so` is a glibc **Linux** linker, it cannot run directly inside a native Win32 process. Below are all realistic ways to support Apple Music on **Windows x86_64** in EchoVault:

| Option | Max Audio Quality | Requires WSL2? | Uses Apple ID + Password + 2FA? | Effort | Key Trade-offs |
|---|---|---|---|---|---|
| **W1. CastLabs Electron (ECS) + Widevine CDM + MusicKit JS** | **256 kbps AAC** (NO Lossless) | No | No (web login popup / OAuth-like flow) | Medium | Drop-in Electron fork, native Windows UX (like Cider). **Fatal flaw for EchoVault:** Apple never serves ALAC/Lossless over Widevine/MusicKit JS, AND requires **castLabs EVS production VMP signing** (otherwise Apple rejects license requests and forces 30-second previews). Also requires replacing stock Electron for all builds. |
| **W2. WSL2 Bridge (`wsl.exe` running the Linux `echovault-apple-helper`)** | **24-bit / 192 kHz ALAC Lossless** | Yes (WSL2 + Linux distro) | **Yes (exact Lyra parity)** | **Low** | Reuses the **exact same** Linux x86_64 sidecar binary, FairPlay `.so`s, and `libhybris` runtime — zero duplicate DRM code. Only needs a ~100-line `wsl.exe` spawn/path adapter inside `appleSidecar.js` + one-click detection/guidance if WSL2 is missing. |
| **W3. Native Windows ELF/Bionic Loader (`Adam-desktop` approach)** | **24-bit / 192 kHz ALAC Lossless** | **No** | **Yes (exact Lyra parity)** | **Very High** | Loads the *exact same* Android x86_64 `.so` files directly on Windows (stored in `%APPDATA%\EchoVault\apple\fairplay\rootfs\system\lib64`) using a custom PE↔ELF dynamic loader, SysV↔Win64 ABI trampolines, and **`FSGSBASE` CPU instructions** (`RDFSBASE`/`WRFSBASE`) to swap Bionic TLS `%fs` vs Windows TEB. Older CPUs without `FSGSBASE` cannot run it and must fall back to AAC. Proven in `silentone12725/Adam-desktop`, which Lyra itself credits (MIT), though maintaining low-level ABI/Bionic emulation on Windows is significantly harder than `libhybris` on Linux. |
| **W4. External `WorldObservationLog/wrapper` Proxy (user-hosted)** | **24-bit / 192 kHz ALAC Lossless** | Usually (or Docker / LAN Linux box) | Yes (via proxy config) | Low–Medium | EchoVault connects over HTTP to a user-run local/LAN wrapper server. Zero binary burden, but poor out-of-box UX for typical desktop users; if EchoVault auto-manages it, it converges to **W2**. |
| **W5. `amp-api` + `webPlayback` Only (Degraded Fallback)** | **Uploads (`i.…`) only**; catalog = 30s previews | No | No (needs existing MUT) | Low | Zero native DRM. Good *only* as a graceful degraded mode when W2/W3 runtime isn't installed yet (or on Windows CPUs without `FSGSBASE`). |

### Recommended Windows Strategy

Design `appleSidecar.js` behind a **transport/backend adapter interface** so EchoVault isn't locked into a single Windows mechanism:

1. **Primary (Ship First — Best Parity/Effort Ratio): W2 (WSL2 Bridge) on Windows + Native Sidecar on Linux.**
   - One single Rust sidecar (`echovault-apple-helper`) serves both Linux x86_64 and Windows x86_64.
   - Same exact sign-in, 2FA, attempt limiter, FairPlay session, Hi-Res 24/192 ALAC, and pinned downloads on both OSes.
   - On Windows, `appleSidecar.js` checks `wsl --status` / available distros, translates session paths (`C:\...` ↔ `/mnt/c/...` — note EchoVault already handles WSL path fixup in `main.js`!), and spawns `echovault-apple-helper` inside WSL2 (storing `mpl_db` / SQLite inside the Linux filesystem or validated ext4 path for reliable `flock`/WAL semantics).
   - **Important WSL2 note:** Store `session.lock` and `mpl_db/` inside the WSL distro home (e.g. `~/.config/echovault/apple/fairplay/`), NOT on `/mnt/c/`, because DrvFs/9p has slow SQLite WAL performance and flaky `flock` semantics.
2. **Optional Phase 5 Upgrade (No-WSL2 Native Windows): W3 (Native Windows ELF/Bionic Loader).**
   - Once the IPC, UI, `appleClient.js`, and streaming protocol are proven, add a native Windows build of `echovault-apple-helper.exe` using a custom ELF/Bionic loader (referencing MIT-licensed `Adam-desktop`'s Windows loader design) with runtime `FSGSBASE` CPU feature detection.
   - Because `appleSidecar.js` talks JSON-lines over stdio/loopback, swapping `wsl.exe` → native `.exe` requires **zero changes** to the renderer, preload, `appleClient.js`, or `apple.js`!
3. **Why NOT W1 (CastLabs ECS + Widevine)?**
   - EchoVault's core identity is a **lossless audiophile player**. Replacing stock Electron with CastLabs ECS + EVS VMP signing only to get **256 kbps lossy AAC** (and losing credential login) contradicts the product's core promise and complicates Electron upgrades/fuses across the whole app.
4. **Always-available W5 degraded mode:**
   - If a Windows user hasn't set up WSL2 (or native helper isn't installed yet), Settings → Connectors shows clear one-click status/guidance (e.g. WSL2 setup instructions / check button) without crashing or breaking local playback.

> [!NOTE]
> If **zero WSL2 dependency on day one** is more important than shipping fast, we can skip W2 and build straight toward **W3** (`echovault-apple-helper.exe` native ELF/Bionic loader modeled on `Adam-desktop`). Section 8 flags this exact choice for your sign-off.

---

## 4. Architecture Design

### 4.1 Why a Separate Sidecar Process (Both Linux & Windows)

1. **External Rust sidecar binary (`echovault-apple-helper`) + JS `amp-api` client (Chosen)**
   - Mirrors EchoVault's existing [`engine.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/engine.js) JSON-lines stdin/stdout contract and isolates FairPlay completely from Electron/Node.
   - Prevents `libhybris` (or a Windows ELF/Bionic loader) from poisoning Electron's `atexit`/shutdown (`_exit()`), isolates 8 MiB stack / signal handling (`guard.c`), and prevents a crash in Apple's C++ code from killing the desktop app.
   - Enables the **Windows transport adapter** (`native` on Linux, `wsl2` or future `native-win` on Windows) without touching the renderer or main-process API layer.
   - Keeping the `amp-api` REST client in JS (`src/backend/main/appleClient.js`) keeps catalog browsing, search, lyrics, and `i.…` uploads decoupled from DRM crashes/restarts.
2. **In-process Node N-API addon** — Rejected (cannot unload, hangs Electron exit via `_exit()`, conflicts with V8/Chromium signals).
3. **Pure JS reimplementation** — Rejected (FairPlay auth/lease/CBCS logic only exists inside Apple's compiled binaries).

### 4.2 High-Level Component Diagram

```mermaid
flowchart LR
    subgraph Renderer ["Renderer (Vue 3 / Pinia)"]
        UI["AppleMusicView / SettingsConnectors"]
        Store["store/apple.js + store/player.js"]
        Audio["WebAudioBackend (<audio> + EQ + Norm)"]
    end

    subgraph Preload ["Preload (contextBridge)"]
        API["window.api.apple*"]
    end

    subgraph Main ["Electron Main Process"]
        IPC["backend/main/apple.js\n(IPC + auth state)"]
        Client["backend/main/appleClient.js\n(dev JWT, amp-api, webPlayback, TTML)"]
        DL["backend/main/appleDownloader.js\n(manifest + SHA-256 fetcher)"]
        Proto["echovault-audio://apple/<id>\n& echovault:// cover cache"]
        Sup["backend/main/appleSidecar.js\n(adapter: linux-native | win-wsl2 | win-native)"]
        DB[("SQLite\napple_* tables")]
        Vault[("safeStorage\napple-auth.json")]
    end

    subgraph Sidecar ["echovault-apple-helper (Rust)"]
        FP["lyra-fairplay (libhybris / Bionic loader + Android .so)"]
        ST["lyra-stream (HLS + fMP4 + CBCS)"]
        FS[("FairPlay session dir\n(Linux/WSL2: ~/.config/echovault/apple/fairplay/\nWin-native: %APPDATA%/EchoVault/apple/fairplay/)")]
    end

    subgraph Engine ["echovault-engine (Rust, existing)"]
        EDEC["Symphonia 0.6 (ALAC/AAC/FLAC/Opus)\n+ LoadStream (new, in-memory)"]
        EDSP["10-band EQ + ReplayGain + Rubato"]
        EOUT["WASAPI Exclusive (Win) / ALSA Exclusive (Linux)\n+ Shared cpal + Bit-Perfect mode"]
    end

    UI --> Store --> API --> IPC
    IPC --> Client
    IPC --> DL
    IPC --> DB
    IPC --> Vault
    IPC --> Sup <-->|stdin/stdout JSONL| Sidecar
    Sup -.->|"primary: decrypted PCM/ALAC\nover 127.0.0.1 token-auth HTTP"| EDEC
    EDEC --> EDSP --> EOUT
    Audio <-->|"fallback: FLAC over\nHTTP Range 206"| Proto
    Proto -->|127.0.0.1 token-auth HTTP| Sidecar
    Client -->|HTTPS| AppleAPI["amp-api.music.apple.com\nmusic.apple.com"]
    FP -->|HTTPS| AppleAuth["MZPlay / fps / sf-api-token-service"]
    ST -->|HTTPS Range| AppleCDN["aod.itunes.apple.com CDN"]
    FP --> FS
```

### 4.3 Audio Delivery & Leveraging `echovault-engine`

EchoVault already has [`echovault-engine`](file:///C:/Users/Ankush/Documents/Github/echovault-engine/README.md) — a cross-platform Rust playback engine controlled over JSON-lines stdin/stdout ([`engine.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/engine.js)) that includes:
- **Symphonia 0.6** with `alac` (including `ALACSpecificConfig` bit-depth parsing), `aac`, `isomp4`, `flac`, `wav`, `aiff`, `mp3`, `ogg`, `vorbis`, and `libopus`.
- **WASAPI Exclusive** (`wasapi_exclusive.rs`) on Windows, **ALSA Exclusive** (`alsa_exclusive.rs`) on Linux, shared `cpal` fallback, and **`bit_perfect: true`** mode.
- **10-band RBJ peaking EQ**, **ReplayGain**, **gapless `set_next`**, and **Rubato resampling**.

**What `echovault-engine` DOES and DOES NOT solve:**
- **Solves:** Native ALAC/AAC decoding without Chromium codec limits, zero FLAC re-encoding overhead, and **true bit-perfect 24-bit/192 kHz WASAPI/ALSA exclusive output** on both Windows and Linux.
- **Does NOT solve:** Apple ID auth, 2FA, FairPlay leases, or CBCS decryption. `echovault-engine` only decodes **unencrypted** audio files (`File::open(path)` in [`decoder.rs`](file:///C:/Users/Ankush/Documents/Github/echovault-engine/crates/engine-core/src/decoder.rs)).
- **Do NOT link `libhybris` into `echovault-engine`:** Keep `echovault-engine` pure, clean, crash-isolated, and cross-platform. `echovault-apple-helper` remains a separate DRM/auth sidecar that feeds decrypted audio into `echovault-engine`.

**Two-tier audio delivery:**

1. **Primary path — `echovault-engine` (Bit-Perfect ALAC / Exclusive Mode):**
   - Add one small **additive** command to [`engine-protocol`](file:///C:/Users/Ankush/Documents/Github/echovault-engine/crates/engine-protocol/src/lib.rs) (keeping `PROTOCOL_VERSION = 1` per its additive compatibility rule):
     - `load_stream { url, sample_rate, channels, bit_depth, duration_ms?, codec?, replay_gain? }` (plus `set_next_stream` for gapless queue).
   - `echovault-apple-helper` decrypts CBCS fMP4 in memory and serves **decrypted audio over `127.0.0.1:<ephemeralPort>/<256-bit-token>`** — **no decrypted audio is ever written to disk** (preserving the non-goal).
   - Recommended wire format from sidecar → engine: **raw lossless PCM (`f32le` or `s24le`)** or **unencrypted byte-stream FLAC/ALAC**; on `seek`, the engine reconnects to `url?start_ms=<position_ms>` (matching Lyra's own seek model, avoiding complex random-access fMP4 HTTP seeks).
   - `echovault-engine` runs the exact same EQ, volume, gapless, and `bit_perfect` WASAPI/ALSA exclusive pipeline as local files.
   - `i.…` personal library uploads (unencrypted HTTPS) can also be fed straight to `echovault-engine` once HTTP streaming is added.
2. **Fallback path — `WebAudioBackend` (`echovault-audio://apple/<id>`):**
   - Stock Electron's `<audio>` element cannot decode ALAC on Linux or Windows.
   - When `echovault-engine` is unavailable, `failed`, or `unavailable` (matching `engine.js`'s fallback contract), `appleStream.js` serves **FLAC** (24-bit/192 kHz, Chromium-native) over `echovault-audio://apple/<id>` with `Accept-Ranges: bytes` and `Access-Control-Allow-Origin: *` so `WebAudioBackend`'s `AnalyserNode`, 10-band EQ, and loudness normalization continue working.
   - **Upload tracks (`i.…`):** Main process proxies byte ranges from the signed `webPlayback` HTTPS URL directly (no sidecar required, no CSP changes).

**WSL2 loopback note:** On Windows W2, WSL2 forwards guest `127.0.0.1` ports to the Windows host (`localhostForwarding=true` by default), so Windows-native `echovault-engine.exe` can read the decrypted stream straight from the WSL2 `echovault-apple-helper` and send it directly to **Windows WASAPI Exclusive**! Main verifies reachability and falls back to stdio/pipe framing if a user disabled `localhostForwarding` in `.wslconfig`.

### 4.4 Cover Art & CSP

- Rather than allowlisting arbitrary `*.mzstatic.com` origins in `vite.main.config.mjs` CSP (which would break `cover:pixels` dynamic palette extraction due to CORS), `appleClient.js` downloads artwork into `userData/apple/covers/` with an LRU cap (e.g. 250 MB) and serves it via the existing `echovault://<absPath>?w=<px>` thumbnail protocol.
- Benefits: zero CSP changes, thumbnails work via `thumbUrl()`, `store/dynamicColor.js` palette extraction works out of the box, cached covers stay visible offline.

---

## 5. Module Breakdown & Contracts

### 5.1 Sidecar (`echovault-apple-helper`)

Built in Rust reusing/adapting Lyra's `lyra-fairplay` + `lyra-stream` + Symphonia crates (MIT-licensed — retain attribution in `THIRD_PARTY_NOTICES.md` and `android/NOTICE`).

- **Protocol v1 (JSON-lines on stdin/stdout; logs on stderr, mirroring [`engine.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/engine.js)):**
  - Startup: sidecar prints `{"event":"ready","protocol":1,"backend":"libhybris"|"win-bionic"}`.
  - Requests (main → sidecar):
    - `hello { protocol: 1, baseDir, lib64Dir, linkerDir, corePath }`
    - `status` → `{ available, active, restoring, detail, pausedUntil }`
    - `restore` (starts background session restore if `session-ready` exists)
    - `sign_in { appleId, password }` → step `{ step: "done" | "needs_code" | "code_retry" | "failed", expired?, message? }`
    - `submit_code { code }` → step
    - `resend_code` → step
    - `cancel_sign_in`
    - `sign_out { scope: "account" | "device" }`
    - `get_account` → `{ mediaUserToken, storefrontId }` (read fresh; never logged)
    - `resolve_hls { adamId }` → `{ url }` (device-authenticated Hi-Res / download playlist)
    - `stream_open { id, streamUrl, adamId, want, startSec? }` → `{ codec, sampleRate, bitDepth, durationMs, streamPort, token }` (serves FLAC/WAV over `127.0.0.1` ephemeral port authenticated with a 256-bit random token)
    - `stream_cancel { streamId }`
    - `download_pin { id, ... }` → progress events + receipt path
    - `shutdown` (releases lock cleanly, then calls `_exit(0)` so Apple's destructors cannot hang)
  - Events (sidecar → main):
    - `state { auth, fairplay, detail, pausedUntil }`
    - `download_progress { id, done, total }`
    - `error { code, message }`
- **Security hardening:**
  - Passwords travel only over stdin pipe, never CLI args or env vars.
  - Ephemeral loopback HTTP server binds strictly to `127.0.0.1` with a 256-bit random per-stream token; consumed only by main's `echovault-audio://` handler.
  - Redacts `password`, `code`, `mediaUserToken`, and `Authorization` from stderr logs.

### 5.2 Manifest & Downloader (`apple-fairplay-manifest.json` + `src/backend/main/appleDownloader.js`)

- Add `apple-fairplay-manifest.json` at repo root (copied into `.vite/build/` in [`vite.main.config.mjs`](file:///C:/Users/Ankush/Documents/Github/EchoVault/vite.main.config.mjs) `closeBundle()`, same as `enhancer-manifest.json`):
  - `version`, `baseUrl` (commit-pinned `WorldObservationLog/wrapper@2fd7e0ea...`), `files[]` (`{ name, sha256, bytes }`), plus per-target sidecar entries (`linux-x64` and, if W3 is added later, `win32-x64`).
- `appleDownloader.js` mirrors [`downloader.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/downloader.js):
  - `appleSupport({ platform, arch, hasWsl2, hasFsgsbase })` →
    - On `linux` + `x64`: `{ supported: true, mode: "linux-native" }`
    - On `win32` + `x64`:
      - If native helper present & `FSGSBASE` supported (W3): `{ supported: true, mode: "win-native" }`
      - Else if WSL2 distro available (W2): `{ supported: true, mode: "win-wsl2", distro }`
      - Else: `{ supported: false, reason: "wsl2-missing" }` (renderer shows clear one-click WSL2 setup guide + "Re-check" button)
    - Any other OS/arch: `{ supported: false, reason: "platform" }`
  - Downloads missing/hash-mismatched files (up to 4 concurrent workers), verifies SHA-256 on `.part` temp file before atomic rename, supports cancel, emits `apple:setup-progress`.
  - On Windows W2 (`win-wsl2`), runs the verified download on Windows or directly inside WSL2's `~/.config/echovault/apple/fairplay/rootfs/system/lib64/` (installing directly in WSL2 avoids slow `/mnt/c/` dlopen latency and preserves POSIX `0600`/`0700` permissions!).

### 5.3 Main Process Modules (`src/backend/main/`)

- **`appleSidecar.js`**: Lifecycle supervisor modeled on `engine.js` with two pluggable spawn adapters:
  - `linux-native`: spawns `<sidecarPath>` directly on Linux x86_64.
  - `win-wsl2`: detects default/compatible WSL2 distro via `wsl.exe -l -q`, verifies glibc/arch (`uname -m`), spawns `wsl.exe -d <distro> -- <linuxSidecarPath>`. Handles clean termination of the WSL child process on `before-quit`.
  - *(Extensible slot for future `win-native` W3 adapter with zero caller changes.)*
  - Request/id matching, crash backoff (up to 5 restarts), graceful shutdown.
- **`appleClient.js`**: Pure Node `https` client (zero extra dependencies) for:
  - Scraping & caching the web developer JWT (`userData/apple/devtoken.json`, refreshed when `< 1h` to `exp`).
  - `GET /v1/me/storefront` (verify MUT + resolve numeric storefront ID → 2-letter code).
  - `amp-api.music.apple.com` endpoints: home recommendations, charts/genres, search + suggestions, albums, artists, playlists (read + create/edit), library (songs/albums/artists/playlists/recently added), favorites (`POST /v1/me/favorites`), radio stations, and lyrics (TTML).
  - `POST play.itunes.apple.com/.../webPlayback` for `i.…` library uploads.
  - Retry with backoff for 429/5xx; strict host allowlist (`amp-api.music.apple.com`, `music.apple.com`, `play.itunes.apple.com`, `sf-api-token-service.itunes.apple.com`); header-injection guard (`isAsciiGraphic`); cover art caching to `userData/apple/covers/`.
- **`src/backend/utils/ttmlParser.js`**: Pure, unit-testable TTML parser returning EchoVault's normalized lyrics format `{ text, timestamps: [{ startTime, endTime, text, words?, agent?, isBackground? }], synchronized: true, source: "apple" }`.
- **`apple.js`**: `registerAppleHandlers(mainWindow, db)` registered in [`ipcHandlers.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/ipcHandlers.js).
  - Orchestrates platform/WSL2 detection, setup, login, 2FA, attempt-limiter status, `linkDrmAccount()`, `safeStorage` persistence (`userData/apple/apple-auth.json`), catalog/library calls, and pinned downloads.
  - Never returns passwords or raw tokens to the renderer.
  - Hooks `app.on("before-quit")` in `src/main.js` to shut down the sidecar cleanly.
- **`src/backend/main/appleStream.js`**: Handles `echovault-audio://apple/<id>` requests for `src/main.js`, routing `i.…` uploads to HTTPS range proxy and catalog IDs to the sidecar's stream endpoint (with automatic fallback: Hi-Res → Lossless → AAC).

### 5.4 Database Schema (`src/backend/db/schema.sql` & `migrations.js`)

Keep local `tracks` untouched. Add three small Apple-specific tables:

```sql
CREATE TABLE IF NOT EXISTS apple_downloads (
  apple_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT,
  album TEXT,
  duration REAL,
  cover_path TEXT,
  codec TEXT,          -- 'alac' | 'aac'
  sample_rate INTEGER,
  bit_depth INTEGER,
  receipt_json TEXT NOT NULL,
  media_path TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS apple_collections (
  id TEXT PRIMARY KEY,          -- album/playlist ID
  kind TEXT NOT NULL,           -- 'album' | 'playlist'
  title TEXT NOT NULL,
  subtitle TEXT,
  cover_path TEXT,
  track_ids_json TEXT NOT NULL, -- ordered JSON array of apple_id
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS apple_prefs (
  key TEXT PRIMARY KEY,
  value TEXT
);
```

### 5.5 Credential Storage & Security

- `userData/apple/apple-auth.json` stores `{ encryptedDevToken, encryptedMut, storefront, generation, forgotten }` encrypted via Electron `safeStorage` (DPAPI on Windows, libsecret/kwallet on Linux — identical pattern to [`lastfm.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/backend/main/lastfm.js)).
- Linux without a Secret Service: fall back to owner-only `0600` JSON with a warning badge in Settings (matching Lyra's `generation` + `forgotten` tombstone logic so stale keyring entries cannot resurrect a signed-out session).
- FairPlay session files live inside `~/.config/echovault/apple/fairplay/files/` (Linux native & WSL2 ext4 filesystem, `0700` dir / `0600` files) or `%APPDATA%\EchoVault\apple\fairplay\files\` (if W3 native Windows loader is added later).
- All IPC handlers validate `appleId` (`/^\d{1,32}$/` or `/^i\.[A-Za-z0-9]{1,62}$/`) and `storefront` (`/^[a-z]{2}$/`).
- No token, password, or 2FA code ever enters `electron-log` or renderer state.

### 5.6 Preload API (`src/preload.js`)

Expose under `window.api.apple`:
- Setup / Support: `support()`, `recheckEnvironment()`, `checkRuntime()`, `installRuntime()`, `cancelInstall()`, `onSetupProgress(cb)`
- Auth / Account: `getStatus()`, `signIn(appleId, password)`, `submitCode(code)`, `resendCode()`, `cancelSignIn()`, `signOut(scope)`, `onAuthState(cb)`
- Quality / Prefs: `getQualityPref()`, `setQualityPref(pref)` (`"hires" | "lossless" | "aac"`)
- Catalog / Library: `getHome()`, `search(query)`, `getSuggestions(query)`, `getAlbum(id)`, `getArtist(id)`, `getPlaylist(id)`, `getLibrary(section)`, `getLyrics(appleId)`, `setFavorite(appleId, favorite)`, `getRadio()`
- Downloads: `listDownloads()`, `pinTrack(id)`, `pinCollection(kind, id)`, `removeDownload(id)`, `onDownloadProgress(cb)`

### 5.7 Renderer Changes (`src/frontend/`)

- **Track shape normalization:** Apple tracks use a consistent DTO alongside local tracks:
  `{ source: "apple", apple_id, file_path: "apple://<id>", title, artist, album, duration, cover, audioTraits, isLibraryUpload, sampleRate?, bitDepth?, bitrate? }`
  - `player.js` checks `track.source === "apple"`:
    - Playback URL: `echovault-audio://apple/<id>` instead of `echovault-audio://local/<encoded>`.
    - Lyrics: calls `window.api.apple.getLyrics(track.apple_id)` first (falls back to LRCLIB if missing and online lyrics toggle is on).
    - Play count: skips local SQLite `incrementPlayCount` (no local `tracks.id`); still updates Last.fm now-playing/scrobble.
    - Signal path / audio badge: reflects actual `codec`, `sampleRate`, `bitDepth` reported by the stream.
  - `src/shared/enhanceEligibility.js`: returns ineligible (`reason: "streaming"`) for `track.source === "apple"`.
- **Pinia store `src/frontend/store/apple.js`:** mirrors auth/setup status, active backend mode (`linux-native` / `win-wsl2` / `win-native`), quality preference, cached home/library, active download progress.
- **Settings (`SettingsConnectors.vue`):** New Apple Music `SettingCard` following the Last.fm card pattern:
  1. **Windows WSL2 missing state** (when on W2 and WSL2 isn't installed): clear status card showing the command (`wsl --install -d Ubuntu`) with a Copy button + "Re-check" button.
  2. **Runtime missing state:** "Download Apple Music playback libraries (~65 MB)" button + SHA-256 verification progress bar + cancel.
  3. **Signed out state:** Apple ID + password inputs (password cleared immediately after submit), Sign In button, pause countdown when attempt limiter triggers.
  4. **2FA challenge state:** 6-digit code input (auto-strips spaces/dashes), Verify, "Send a new code" (within 10 min resend window), Cancel.
  5. **Signed in state:** storefront badge (e.g., `US`), backend badge (`Linux Native` / `WSL2` / `Windows Native`), FairPlay readiness status (`Restoring...` / `Ready (Hi-Res Lossless)` / error), streaming quality selector (`Hi-Res Lossless 24/192`, `Lossless 24/48`, `AAC 256`), `Sign out`, and `Forget this device`.
- **Navigation & Pages:**
  - Add `/apple` route in [`router/index.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/frontend/router/index.js) and icon entry in [`SideNav.vue`](file:///C:/Users/Ankush/Documents/Github/EchoVault/src/frontend/components/SideNav.vue).
  - Compose `AppleMusicView.vue` with tabs (`Home`, `Search`, `Library`, `Radio`, `Downloads`) reusing `PageHeader`, `Shelf`, `EntityCard`, `TrackList`, `Chip`, `Cover`, `BaseButton`, `EmptyState`.
  - Add `/apple/album/:id`, `/apple/playlist/:id`, `/apple/artist/:id` detail views.
- **i18n:** Add `apple.*` and `settings.connectors.apple.*` keys to both `src/locales/en.json` and `src/locales/ja.json`.

### 5.8 Error Handling & Edge Cases

- **2FA errors** stay on the code step without incrementing the wrong-password limiter.
- **Wrong password / locked account / terms required / not-yet-used-with-Apple-Music** map to clear, actionable messages (matching Lyra's `classify()` rules).
- **Session expiry (`401` on `amp-api`)**: triggers silent re-link or marks session expired with a non-blocking banner linking to Settings → Connectors.
- **Hi-Res unavailable on a track** or slow network: gracefully falls back Hi-Res → Lossless (48 kHz) → AAC (256 kbps).
- **Stale FairPlay key context**: sidecar catches `StaleKey`, reopens key under new epoch, retries once.
- **WSL2 stopped / `localhostForwarding` disabled**: detects connection failure, offers automatic pipe/retry or clear diagnostic message in Settings.
- **Sidecar crash / unexpected exit**: `appleSidecar.js` restarts with backoff (up to 5 attempts, mirroring `engine.js`); playback shows a clean toast.
- **Existing `echovault-audio://local/` tracks**: completely unaffected.

---

## 6. Testing Strategy

- **Unit tests (Vitest, runs on Windows & Linux):**
  - `ttmlParser.test.js`: line timings, word/syllable spans, background vocals, missing `end`, metric times, XML entities.
  - `appleClient.test.js`: JWT scraping (`AMPWebPlay` preference over decoys, `eyJ0` vs `eyJh`, freshness slack), host allowlist & redirect rejection, header-injection guard, `storefront` resolution, `webPlayback` parsing, mock HTTP error mapping.
  - `appleDownloader.test.js`: SHA-256 verification, partial retry/cancel, platform + WSL2 detection (`linux` x64, `win32` x64 with/without WSL2, unsupported arch).
  - `appleSidecar.test.js`: mock child process JSON-lines handshake, `linux-native` and `win-wsl2` spawn argument formatting, crash backoff, shutdown sequence.
  - `enhanceEligibility.test.js`: rejects `source: "apple"` tracks.
  - Frontend tests (`SettingsConnectors`, `store/apple`, `player.js` routing for `source: "apple"`).
- **Rust unit tests (in sidecar):** reuse Lyra's existing unit tests for `signin`, `signout`, `session`, `hls`, `cbcs`, `fmp4`.
- **Integration / manual verification (Linux x86_64 & Windows x86_64 w/ WSL2):**
  - Fresh runtime download + SHA-256 check + cancel/resume.
  - Sign-in with 2FA, wrong password pause counter, session restore across restart, account sign-out (skips 2FA on re-login), device sign-out (asks 2FA).
  - Stream 16/44.1 ALAC, 24/96 or 24/192 Hi-Res ALAC, AAC fallback, and an `i.…` library upload; verify seeking, EQ, normalization, lyrics sync, dynamic cover palette, and Last.fm scrobbling.
  - On Windows: verify clean shutdown kills the WSL2 sidecar process (no orphan processes), verify missing-WSL2 UX.

---

## 7. Phased Implementation Plan

1. **Phase 1 — Foundation & Contracts (Linux & Windows)**
   - `apple-fairplay-manifest.json` + `appleDownloader.js` + `vite.main.config.mjs` copy hook.
   - `appleClient.js` (dev JWT scraper, `amp-api` client, `webPlayback`, cover caching).
   - `ttmlParser.js` + unit tests.
   - DB tables + migrations in `schema.sql` / `migrations.js`.
2. **Phase 2 — Sidecar & Playback Bridge (Linux native + Windows WSL2 adapter)**
   - `echovault-apple-helper` Rust sidecar wrapping `lyra-fairplay` + `lyra-stream` (outputs decrypted PCM/ALAC stream over `127.0.0.1` token-auth HTTP, plus optional FLAC for fallback).
   - Additive `load_stream` / `set_next_stream` command in [`echovault-engine`](file:///C:/Users/Ankush/Documents/Github/echovault-engine/crates/engine-protocol/src/lib.rs) for bit-perfect WASAPI (Windows) / ALSA (Linux) exclusive output — zero decrypted bytes on disk.
   - `appleSidecar.js` supervisor with `linux-native` and `win-wsl2` adapters + `appleStream.js` fallback over `echovault-audio://apple/` in `main.js`.
   - `apple.js` IPC handlers + `preload.js` bridge + `safeStorage` persistence.
3. **Phase 3 — Settings & Auth UI**
   - `store/apple.js`, Apple Music card in `SettingsConnectors.vue` (including WSL2 guidance state), `en.json` + `ja.json`.
   - Playback routing in `store/player.js`, lyrics integration, `enhanceEligibility.js` guard.
4. **Phase 4 — Browse, Library & Downloads UI**
   - `/apple` route, `SideNav.vue` entry, Home/Search/Library/Radio/Downloads views + detail pages using EchoVault UI primitives.
   - Pinned downloads management.
5. **Phase 5 (Optional) — Native Windows No-WSL2 Backend (W3)**
   - Build native `echovault-apple-helper.exe` with ELF/Bionic loader + `FSGSBASE` detection (referencing MIT-licensed `Adam-desktop`), plugging straight into `appleSidecar.js`'s `win-native` adapter slot.

---

## 8. Locked Decisions

1. **Windows primary backend:** **W2 (WSL2 bridge)** running the Linux x86_64 `echovault-apple-helper` binary inside WSL2 (full 24-bit/192 kHz ALAC parity, single DRM codebase, zero Windows ELF/ABI loader complexity). Graceful status card + setup command (`wsl --install -d Ubuntu`) when WSL2 is missing.
2. **Sidecar location:** Inside EchoVault at **`apple-helper/`** (excluded from asar in [`forge.config.js`](file:///C:/Users/Ankush/Documents/Github/EchoVault/forge.config.js), mirroring `onnx/`).
3. **Sidecar delivery:** **Bundle** the compiled Linux x86_64 `echovault-apple-helper` binary (plus `libhybris-core.so`, `hybris-linker/q.so`, and Apache-2.0 `NOTICE`) in `<resources>/apple/` for both Linux and Windows installers. Apple's proprietary Android FairPlay `.so` files (~65 MB) are **never** bundled — downloaded on first use via SHA-256-pinned `apple-fairplay-manifest.json`.
4. **Primary stream format:** `echovault-apple-helper` → **`echovault-engine`** via additive `load_stream` (decrypted PCM/ALAC over `127.0.0.1` token-auth HTTP, bit-perfect WASAPI Exclusive on Windows / ALSA Exclusive on Linux; zero decrypted audio written to disk). Keep **FLAC** over `echovault-audio://apple/` as the `WebAudioBackend` fallback.
5. **Pinned downloads:** **Deferred** until after sign-in and streaming are working end-to-end.
