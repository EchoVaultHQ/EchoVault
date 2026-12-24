# Immersive mode redesign: "full screen film"

## Intent
Immersive mode is bland and gives no reason to use it. Make it the place where the album fills the screen, using Apple Music's animated artwork where it exists, and replace its player bar.

## Goals
- Artwork (video or still) is the screen, not a thumbnail on a blurred backdrop.
- Looks complete without animated artwork. In a test of 8 albums, only 3 had it.
- Stays in immersive mode for everyday actions, including the queue.

Non-goals: per-song video, music videos, downloading or caching video, changes to the main-window player bar or mini player.

Anti-goals: a video that does not belong to the playing album; network calls the user did not opt into; lyrics unreadable over bright art.

## Approaches
1. **Full screen film (chosen).** Art fills the window, text sits on top, controls hide when idle. Most striking; crops square art.
2. Living record sleeve. Large cover beside lyrics. Never crops, but close to today's screen.

## Screen

```
+----------------------------------------------------------+
| v close                                                  |
|                                                          |
|          ALBUM ART / MOTION VIDEO, edge to edge          |
|                                                          |
|  previous line (dim)                                     |
|  CURRENT LYRIC LINE, large                               |
|  next line (dim)                                         |
|                                                          |
|  Track title (serif)                           [heart]   |
|  Artist - Album . format badge . signal chip             |
|  1:12 ================------------------------ 3:40      |
|  shuffle  prev  PLAY  next  repeat        queue  volume  |
+----------------------------------------------------------+
```

- A bottom-weighted dark scrim keeps text readable on any art.
- No floating pill and no glass card: the player bar is type and controls sitting on the scrim, with a full-width progress line.
- **Idle (3 s without pointer or key):** transport, progress, close and cursor fade out; art, lyric and title remain. Any input brings them back. They never hide while focused, while paused, or with the queue open.
- **No lyrics:** the lyric area is simply absent. No "no lyrics found" message.
- **Unsynced lyrics:** hidden behind a lyrics toggle that opens a scrollable column.
- **Queue:** slides in from the right inside immersive (`QueueSidebar embedded`); Esc closes it first, then immersive.
- **Removed:** the "More" menu (only repeated Like and Close) and the Equalizer button (it left immersive for Settings).
- Narrow windows: same layering, smaller type, volume collapses to its button.
- Keep the existing serif/mono type, tokens and `--album-accent` for progress and accent.

## Artwork sources, in order
1. Apple Music motion artwork (`editorialVideo.motionDetailSquare`, else `motionSquareVideo1x1`), looped, muted, `object-fit: cover`, with the preview frame as poster.
2. The local cover at full resolution with a slow drift (transform only).
3. No cover: `--album-*` colour field with the aurora shader.

Reduced motion: still image only, no video, no drift. Video pauses when playback pauses or the window is hidden.

## Motion artwork lookup
- Setting in Settings > Connectors, **off by default**: "Animated album art". Its description says album and artist names are sent to Apple.
- Main process, one new method on the existing `appleClient` and one IPC call. Works without signing in to Apple Music.
- Apple Music tracks: resolve the album from the song's catalog ID.
- Local tracks: catalog album search, accepted only if normalised album and artist names match (edition suffixes such as "(Deluxe)" ignored). No match means still cover.
- Results, including "none", are remembered in memory for the session.
- Any failure (offline, Apple changes something) silently falls back to the still cover and is logged.
- Allow only Apple's video host in `media-src`, in both `index.html` and `vite.main.config.mjs`.

## Constraints and risk
- Unofficial: relies on the web player token the app already uses. Apple's developer agreement does not sanction showing its artwork over local playback, and Apple can break it at any time.
- To confirm first in the build: Electron 45 plays the `.m3u8` natively. If it does not, stop and choose between adding `hls.js` and another route.
- New strings in `en.json` and `ja.json`.

## Checks
- Unit: name matching accepts and rejects correctly; no request when the setting is off.
- Component: video, still and no-cover states; controls hide on idle and return on input; Esc order.
- By eye: bright and dark art, with and without lyrics, at wide and narrow sizes.

## Left to the builder
Exact sizes, scrim stops, transition timing.
