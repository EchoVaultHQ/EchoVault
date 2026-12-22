<div align="center">

<img src="docs/assets/app-icon.png" alt="" width="96">

# EchoVault

**Apple Music in Lossless and Hi-Res Lossless, on Linux.**<br>
A free, open-source music player for your Apple Music subscription and your own FLAC, WAV and MP3 files.<br>
Apple Music works on Linux and on Windows (via WSL2). Your own files play on Windows, macOS and Linux.

[**⬇ Download**](https://github.com/EchoVaultHQ/EchoVault/releases/latest) · [Website](https://echovaulthq.github.io/EchoVault/) · [What's new](https://echovaulthq.github.io/EchoVault/changelog/) · [Roadmap](https://echovaulthq.github.io/EchoVault/roadmap/) · [Report a problem](https://github.com/EchoVaultHQ/EchoVault/issues)

[![Release](https://img.shields.io/github/v/release/EchoVaultHQ/EchoVault)](https://github.com/EchoVaultHQ/EchoVault/releases)
[![Downloads](https://img.shields.io/github/downloads/EchoVaultHQ/EchoVault/total)](https://github.com/EchoVaultHQ/EchoVault/releases)
[![Stars](https://img.shields.io/github/stars/EchoVaultHQ/EchoVault)](https://github.com/EchoVaultHQ/EchoVault/stargazers)
[![License](https://img.shields.io/github/license/EchoVaultHQ/EchoVault)](LICENSE)

<img src="docs/assets/screenshots/apple-album.webp" alt="An Apple Music album playing in EchoVault, with Hi-Res and Lossless tracks" width="100%">

</div>

## 🎧 Apple Music on Linux, in Lossless and Hi-Res

Apple doesn't make an Apple Music app for Linux. EchoVault plays your subscription there, in full quality:

- **Lossless and Hi-Res Lossless**, up to 24-bit / 192 kHz depending on the track
- **Your whole Apple Music**: home, search, library, albums, playlists, artists and radio
- **Synced lyrics, queue, shuffle, favorites and the equalizer**
- **Next to your own files**, in the same app and the same player bar

![Apple Music home in EchoVault with Hi-Res Lossless selected](docs/assets/screenshots/apple-home.webp)

**To start:** install EchoVault, open **Settings → Connectors → Apple Music** and sign in (two-factor codes work). You need an Apple Music subscription; [check the system requirements](#apple-music).

<sub>Apple Music plays through the standard player, so it isn't bit-perfect. EchoVault isn't affiliated with or endorsed by Apple.</sub>

## Your own music too

Point EchoVault at your music folders and it builds a library with cover art, artists, albums and playlists. Your files stay on your computer, and you don't need an account or a subscription for them.

![EchoVault home screen with library stats and recently played albums](docs/assets/screenshots/home.webp)

## Install

Open the [**latest release**](https://github.com/EchoVaultHQ/EchoVault/releases/latest) and download the file for your computer. EchoVault is currently in beta.

| Your computer | Download the file ending in |
| --- | --- |
| Windows (64-bit) | `Setup.exe` |
| Mac with Apple Silicon (M1 or newer) | `.dmg` |
| Ubuntu or Debian (64-bit) | `.deb` |
| Other Linux (64-bit) | `.AppImage` |

Intel Macs don't have a ready-made download yet.

<details>
<summary><b>Windows:</b> "Windows protected your PC"</summary>

Run the `Setup.exe` file. If Windows shows this warning, click **More info**, then **Run anyway**.

</details>

<details>
<summary><b>macOS:</b> "EchoVault is damaged" or "unidentified developer"</summary>

The app isn't signed by Apple yet, so macOS blocks it the first time.

1. Open the `.dmg` and drag **EchoVault** into **Applications**.
2. Right-click EchoVault in Applications, choose **Open**, then click **Open** again.
3. Still "damaged"? Run this once in Terminal, then open the app:

   ```bash
   xattr -cr /Applications/EchoVault.app
   ```

4. If it closes right after opening, run these two:

   ```bash
   codesign --force --deep --sign - /Applications/EchoVault.app
   xattr -cr /Applications/EchoVault.app
   ```

</details>

<details>
<summary><b>Linux:</b> how to install or run it</summary>

From the folder you downloaded into:

```bash
# Ubuntu / Debian
sudo apt install ./echovault_*.deb

# AppImage (any distribution)
chmod +x EchoVault-*.AppImage
./EchoVault-*.AppImage
```

</details>

## Get started

1. **Add your music.** Click **Add Folder** and choose the folder that holds your music.
2. **Wait for the scan.** Songs, artists, albums and covers appear on their own. New files are picked up automatically.
3. **Press play.** Press `Ctrl+K` (`⌘K` on Mac) any time to search or jump to a page.

> [!TIP]
> EchoVault looks up to 3 folders deep. If songs are missing, add the folder closer to them.

## What you can do

**Listen your way**
- A 10-band equalizer with ready-made presets
- Volume leveling, so quiet and loud songs sound even
- Choose your speakers, headphones or DAC
- A mini player and a system tray menu

**Enjoy your collection**
- Playlists and Liked Songs
- Full-screen Now Playing with lyrics that scroll with the song
- Recently played and most played
- Six themes, including one that takes its colors from the album cover
- English and Japanese

**Optional extras**
- **Enhance Studio:** converts MP3s to FLAC with an AI model that runs on your computer. It rebuilds some of the high frequencies MP3 removes, but it can't recover the original recording. Your MP3s are left untouched.
- **Last.fm:** scrobble what you play.
- **Native audio engine** (experimental): gapless playback, Apple Lossless (ALAC), and exclusive or bit-perfect output. Turn it on in **Settings → Audio**.

## Screenshots

| Albums | Now Playing |
| :---: | :---: |
| ![Album grid](docs/assets/screenshots/library.webp) | ![Full-screen Now Playing with synced lyrics](docs/assets/screenshots/now-playing.webp) |
| **Playlists** | **Search** |
| ![Playlists](docs/assets/screenshots/playlists.webp) | ![Search results](docs/assets/screenshots/search.webp) |
| **Enhance Studio** | **Settings** |
| ![Enhance Studio queue](docs/assets/screenshots/enhance-queue.webp) | ![Settings](docs/assets/screenshots/settings.webp) |

## Keyboard shortcuts

On a Mac, use `⌘` in place of `Ctrl`. You can change these in Settings.

| Action | Keys |
| --- | --- |
| Play / pause | `Space` |
| Next / previous song | `Ctrl` + `→` / `←` |
| Skip forward / back | `→` / `←` |
| Volume up / down | `↑` / `↓` |
| Mute · Shuffle · Repeat | `M` · `S` · `R` |
| Search | `/` |

## Questions

**Which files can it play?**<br>
FLAC, WAV, MP3, M4A/AAC, OGG and Opus. Apple Lossless (ALAC) needs the native audio engine.

**Does it need the internet?**<br>
Not for your own music. It goes online to check for updates, to look up lyrics (you can turn this off), and for features you choose to use: Last.fm, Apple Music, and the one-time downloads for Enhance Studio and the native engine.

**Does it change my music files?**<br>
No. The only things it writes are lyrics files (`.lrc`) saved next to a song, and the new FLAC copies made by Enhance Studio.

**A song won't play, or something looks wrong.**<br>
[Open an issue](https://github.com/EchoVaultHQ/EchoVault/issues) and say which system you use, the file type, and what happened.

<a id="apple-music"></a>

<details>
<summary><b>Apple Music requirements</b></summary>

- An active Apple Music subscription.
- **Linux:** 64-bit Intel/AMD, with Ubuntu 24.04+, Debian 13+, Fedora 40+, Arch or similar.
- **Windows:** 64-bit Intel/AMD, with [WSL2](https://learn.microsoft.com/windows/wsl/install) and a recent Linux distribution installed.
- **macOS:** not available.

The first time, EchoVault downloads about 65 MB of Apple's playback libraries and checks them before using them.

</details>

## Command line

Prefer the terminal? Install [EchoVault CLI](https://pypi.org/project/EchoVault-CLI/):

```bash
pip install EchoVault-CLI
echovault
```

## For developers

EchoVault is built with Electron, Vite and Vue 3. With Node 24:

```bash
git clone https://github.com/EchoVaultHQ/EchoVault.git
cd EchoVault
npm install
npm start
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to help out and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works.

## Support the project

If EchoVault is useful to you, **[give it a star ⭐](https://github.com/EchoVaultHQ/EchoVault)** and share it with someone who still keeps a music folder.

Released under the [MIT License](LICENSE).
