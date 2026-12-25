# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
People whose music is spread across sources (files on disk, streaming subscriptions) and who want one player for all of it. Audiophiles with large lossless (FLAC/WAV) collections stay central: they listen at a desk with good headphones or a DAC and care about output-device control, EQ, loudness handling, signal path visibility and clean tags. Casual listeners matter too; the UI stays approachable.

## Product Purpose
EchoVault is one music player for all: a cross-platform desktop app (Electron + Vue 3) for local lossless and common formats (FLAC, WAV, MP3, M4A/AAC, OGG, Opus) and for streaming sources (Apple Music today; Spotify, YouTube Music, Tidal, Deezer, Jellyfin, Plex and Subsonic in progress). It scans user-chosen folders into a local SQLite library and offers browsing, queue, playlists, lyrics, play stats, theming, a 10-band EQ, adaptive loudness normalization, output-device selection and an opt-in on-device AI enhancer (MP3 to FLAC). Success: a user's local collection feels as good to browse and hear as a premium streaming app, without giving up audiophile control.

## Positioning
One music player for all: every source in one library and queue, with audiophile-grade control (EQ, device selection, loudness, signal path) in a polished, modern interface. No account is needed for your own files; services are connected only if the user chooses.

## Operating Context
Desktop app on a frameless window, with a mini-player mode. Used for long listening sessions, often with the window docked beside other work. Library is a local folder tree scanned (3 levels deep) with live file watching. Audio plays through WebAudio in the renderer; a native Rust engine (EchoVaultHQ/echovault-engine) is in development.

## Capabilities and Constraints
- Platforms: Windows, macOS, Linux.
- Locales: English and Japanese; every user-facing string needs keys in both `en.json` and `ja.json`.
- Renderer talks to the main process only through the `window.api` preload bridge.
- ALAC files import but are not yet playable.
- Enhancer model and binary are not bundled; they download on first use and are verified by sha256.
- Existing visual system is recorded in DESIGN.md (the project's "Hi-Fi Listening Room"); init does not change it.

## Brand Commitments
Name: EchoVault. Existing design system and tokens in DESIGN.md and `src/frontend/styles/` are binding for refinement work.

## Evidence on Hand
README.md, SPEC.md, `screenshots/`, DESIGN.md. No user testimonials, benchmarks or usage data exist in the repo; do not invent any.

## Product Principles
1. Audiophile control should be reachable without being intrusive: power is available, the default view stays calm.
2. The music and its cover art lead; chrome recedes.
3. Every source is first-class, and private: no analytics, and services are connected only by choice.
4. Honest about fidelity: show real signal-path and format facts, and never imply support that does not exist (e.g. ALAC).
5. Long sessions: scanable, consistent, low-fatigue, keyboard-friendly.

## Accessibility & Inclusion
Respect reduced motion (`prefers-reduced-motion` and in-app motion setting), full keyboard navigation, and English plus Japanese localization. No formal WCAG standard has been declared.
