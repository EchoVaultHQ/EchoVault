# Leaving beta

What stands between the current `2.x-beta` line and a stable release. Written from a read of the codebase on 2026-12-20 (v2.10.1-beta); re-verify an item before working on it. P0 and most of P1 re-checked on 2026-12-24 (v2.10.8-beta): still open unless noted. The public, user-facing version lives at `docs/roadmap/`.

Priorities: **P0** blocks a stable release, **P1** should land before it, **P2** is polish and housekeeping.

## P0

- [ ] **Signed installers.** Windows (Squirrel) is unsigned. macOS is unsigned and not notarized, and is Apple Silicon only. Add signing and notarization to `release.yml`.
- [ ] **Release metadata matches the channel.** `forge.config.js` publishes with `prerelease: false`. Derive it from the version.
- [ ] **Update check understands prereleases.** `updateCheck.js` `parseVersion` drops the `-beta` suffix, so `2.10.1` and `2.10.1-beta` compare equal and beta users are never offered the stable build. Decide on in-app auto-update too (today it only opens GitHub).
- [ ] **CI covers every shipped platform.** `test.yml` runs unit tests on Ubuntu only, but releases build on Windows, macOS and Linux. Add Windows and macOS jobs.
- [ ] **E2E smoke tests.** `e2e/` holds only a `.gitkeep`. Cover launch, add folder, play, seek, queue.
- [ ] **A working `npm test`.** CI runs the whole suite after `npm rebuild better-sqlite3`, but a normal install builds it for Electron, so the `backend` project fails locally until rebuilt. Make it run end to end, and add a real linter (`npm run lint` is a no-op).

## P1

- [x] **Scanner blocks the main process.** Done in v2.10.9-beta: the audio engine scans in its own process, at any folder depth. macOS releases are paused at v2.10.8-beta until the engine has a macOS build.
- [ ] **Cover art collisions.** Covers are saved as `covers/<file name>.jpg` (`scanner.js`), so same-named files in different folders overwrite each other. Key on the file hash or the album.
- [ ] **Richer metadata.** Only one `artist` string is kept. Add album artist, track and disc number, year and genre, and consider a tag editor.
- [ ] **ALAC on the default player.** ALAC imports and then fails with an "unsupported format" message on the web path. The native engine plays it, but is optional. Make it the default, or detect ALAC on import and say so.
- [ ] **Native engine status.** It lives in a separate repo, is pinned to one release (0.1.0-alpha.4, no macOS binary) and is downloaded at runtime. It gets no media keys or OS now-playing panel. Decide whether it ships as the default or stays optional, and label it accordingly.
- [ ] **Versioned DB migrations.** Schema changes use `addColumnIfMissing` with no version number or backup. Move to `PRAGMA user_version` migrations with a backup before each, and drop the duplicate schema embedded in `db/index.js`. The file is still named `sonicbox.db`.
- [ ] **Repository ownership.** Releases and update checks point at `ACS-lessgo/EchoVault`, while `enhancer-manifest.json` downloads from `EchoVaultHQ/EchoVault`. Confirm which is intended and make every URL agree.

## P2

- [ ] **Logging convention.** `console.*` is still used in `library.js`, `player.js`, `playlists.js`, `tracks.js`, `embeddedLyrics.js`, `lastfmClient.js`, `db/index.js` and the player store. Use `electron-log`.
- [ ] **Stale docs.** `SPEC.md` still describes Electron 38 and "no test framework". The CHANGELOG "Known Bugs" list was last updated 2026-07-12 (repeat, for one, is implemented now). The README says formats were verified on Electron 38. A `TODO` in `scanner.js` asks for recursion that already exists.
- [ ] **OpenSpec housekeeping.** `equalizer-normalization` shows 0 of 22 tasks done although the feature shipped; several `fix-*` changes have unchecked tasks. Archive or close them.
- [ ] **Accessibility pass.** Keyboard navigation, focus rings and screen-reader labels on the player controls, and a check that every animation respects reduced motion.
- [ ] **Large components.** `Artists.vue`, `TrackList.vue`, `PlayerBar.vue` and `SideNav.vue` are each close to 1000 lines or more.
- [ ] **Hide-to-tray on close.** Check behaviour on Linux and macOS where a tray may be missing, and consider making it a setting.

## Roadmap items that are not blockers

Crossfade, ASIO and macOS exclusive output, automatic loudness scanning of new tracks, CUE sheets, APE, parametric EQ and other DSP, and analysis tools. See the table in docs/ARCHITECTURE.md.
