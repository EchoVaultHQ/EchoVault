# Spotify source (experimental)

Status: parked, for reference during the planned move to Rust. **Never run against real Spotify**: playback needs a Premium account and none was available.

## Risk

This is an unofficial client built on [librespot](https://github.com/librespot-org/librespot). It signs in with librespot's default Spotify client id and decrypts the streams, which is against Spotify's terms: a listener's account can be suspended and the project could receive a takedown. No audio is written to disk. Accounts without Premium are refused by librespot, and nothing here works around that.

## Shape

```
SpotifyView / SpotifyCard / SpotifyBackend   renderer
  -> window.api.spotify                      src/preload.js
  -> src/backend/spotify/ipc.js, helper.js   main process
  -> spotify/src/main.rs                     helper process: librespot, sound output
```

The helper exists because librespot is a Rust library. In a Rust app it becomes an ordinary module and the process boundary goes away.

## Protocol

One JSON object per line over stdin and stdout. The only argument is the data folder that holds the sign-in. Logs go to stderr.

- Request: `{"id": 1, "cmd": "search", "arg": "..."}`
- Reply: `{"id": 1, "ok": true, "data": ...}` or `{"id": 1, "ok": false, "error": "..."}`
- Event: `{"event": "playing", "uri": "spotify:track:...", "positionMs": 0}`

| Command | Argument | Data |
| --- | --- | --- |
| `status` | | `{signedIn}` |
| `signIn` | | opens the browser |
| `search` | query | songs |
| `liked` | | songs |
| `playlists` | | `[{uri, name}]` |
| `playlist` | playlist URI | songs |
| `play` | `{uri, positionMs}` | |
| `pause`, `resume`, `stop` | | |
| `seek` | milliseconds | |
| `volume` | 0 to 100 | |

A song is `{uri, title, artist, album, duration, cover}`, `duration` in seconds. Events are `playing`, `paused`, `seeked`, `ended` and `unavailable`; the main process adds `gone` when the helper exits.

## Where the data comes from

| Need | librespot call |
| --- | --- |
| Search | `spclient().get_context("spotify:search:<words+joined>")` |
| Liked songs | `spclient().get_context("spotify:user:<name>:collection")` |
| Playlist list | `spclient().get_rootlist` |
| Playlist and song details | `metadata::Playlist::get`, `metadata::Track::get` |

## Things that bite

- librespot **exits the process** for a free account. `helper.js` recognises its log line and reports `premium`.
- `vergen` is pinned to 9.0.6 in `spotify/Cargo.lock`; 9.1.0 does not compile with librespot 0.8.
- Sound bypasses the app's audio path, so EQ, normalization and output device settings do nothing.

## Run it

Needs a Rust toolchain.

```sh
npm run spotify:build
npm run start
```

`ECHOVAULT_SPOTIFY_PATH` points the app at another helper binary.

## Not done

- A test against a Premium account.
- Shipping the helper in installers (a per-OS CI build).
- Liking, playlist editing, album and artist pages, global search, Map and Stats, Spotify Connect.
- More than 100 songs per list.
- Keeping the sign-in encrypted: librespot stores it as a plain file in `userData/spotify`.

## The other route

Spotify's own headless player, [Soloist](https://developer.spotify.com/documentation/soloist), is driven over a local WebSocket. It stays within Spotify's terms, but each listener needs Premium, their own API key and their own download of the program (it may not be redistributed, and builds expire after 90 days). Catalogue and library would then come from the Web API.

## Prior art

[Sonora](https://github.com/sonorahq/sonora) (GPL-3) does both in Rust. No code was copied from it; EchoVault is MIT.
