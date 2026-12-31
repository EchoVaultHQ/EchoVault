<div align="center">

<img src="docs/assets/app-icon.png" alt="" width="96">

# EchoVault

**One music player for all your music. Free and open source.**<br>
Your own files and Apple Music today, more sources in progress. Windows, macOS and Linux. No ads, no tracking.

[**⬇ Download**](https://github.com/EchoVaultHQ/EchoVault/releases/latest) · [Website](https://echovaulthq.github.io/EchoVault/) · [What's new](https://echovaulthq.github.io/EchoVault/changelog/) · [Roadmap](https://echovaulthq.github.io/EchoVault/roadmap/) · [Report a problem](https://github.com/EchoVaultHQ/EchoVault/issues)

[![Release](https://img.shields.io/github/v/release/EchoVaultHQ/EchoVault)](https://github.com/EchoVaultHQ/EchoVault/releases)
[![Downloads](https://img.shields.io/github/downloads/EchoVaultHQ/EchoVault/total)](https://github.com/EchoVaultHQ/EchoVault/releases)
[![Stars](https://img.shields.io/github/stars/EchoVaultHQ/EchoVault)](https://github.com/EchoVaultHQ/EchoVault/stargazers)
[![License](https://img.shields.io/github/license/EchoVaultHQ/EchoVault)](LICENSE)

<img src="docs/assets/screenshots/home.webp" alt="EchoVault home screen with library stats, the current song and recently played albums" width="100%">

</div>

Point EchoVault at your music folders and it builds a library with cover art, artists, albums and playlists. Your files stay on your computer. Connect Apple Music to play your subscription alongside them.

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
- **Apple Music:** stream your subscription in AAC 256 kbps on Linux and Windows ([requirements](#apple-music)).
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
Not for your own music. It goes online to check for updates, to look up lyrics (you can turn this off), and for features you choose to use: Last.fm, Apple Music, artist countries on the Map page (off until you turn it on), and the one-time downloads for Enhance Studio and the native engine.

**Does it change my music files?**<br>
No. The only things it writes are lyrics files (`.lrc`) saved next to a song, and the new FLAC copies made by Enhance Studio.

**A song won't play, or something looks wrong.**<br>
[Open an issue](https://github.com/EchoVaultHQ/EchoVault/issues) and say which system you use, the file type, and what happened.

<a id="apple-music"></a>

<details>
<summary><b>Apple Music requirements</b></summary>

- An active Apple Music subscription.
- **Windows, Linux, and Macs with Apple Silicon.**
- Quality is AAC 256 kbps; lossless is not available. The equalizer and volume normalization don't apply to Apple Music tracks.
- Unofficial integration, not supported by Apple. It may stop working at any time.

Sign in under **Settings → Connectors → Apple Music**. You sign in on Apple's own page. The first launch needs an internet connection so the Widevine component can install. EchoVault isn't affiliated with or endorsed by Apple.

</details>

The Map and Stats pages also count the Apple Music and YouTube Music songs you play; that list stays on your computer, in `sonic-analytics.db`.

## Privacy

- **Artist countries are looked up by default.** To place artists on the map, EchoVault sends artist names, and nothing else, to [Wikidata](https://www.wikidata.org) and [MusicBrainz](https://musicbrainz.org) to find their country and genres. Neither needs an account or key. You can switch this off in Settings.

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

Copyright (C) 2025-2026 EchoVault Contributors.

EchoVault is free software, released under the [GNU General Public License version 3 or later](LICENSE).

### Additional permission under GNU GPL version 3 section 7

If you modify this Program, or any covered work, by linking or combining it with the Widevine Content Decryption Module (or a modified version of that library), the licensors of this Program grant you additional permission to convey the resulting work. Corresponding Source for a non-source form of such a combination need not include the source code of that module.
