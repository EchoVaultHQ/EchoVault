# Contributing to EchoVault

Bug reports, ideas and pull requests are welcome. For how the app is put together, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Set up

Follow these steps to clone the repository and set up your development environment.

### 1. Clone the repository

```bash
git clone https://github.com/EchoVaultHQ/EchoVault.git
cd EchoVault
```

### 2. Install dependencies

Make sure you have Node.js **v24** installed (see `.nvmrc`), then run:

```bash
npm install
```

### 3. Start the development environment

This will start the Vite renderer and Electron main process:

```bash
npm run start
```

After the build completes, an Electron window should open automatically.

### Available Commands

```bash
npm run start         | Run EchoVault in development mode using Vite + Electron
npm run make          | Build and package the app for your current platform
npm run publish       | Package and publish to GitHub Releases (requires GITHUB_TOKEN)
npm run package       | Create a distributable package without publishing
npm test              | Run all unit and component tests once
npm run test:watch    | Run tests in watch mode
npm run test:coverage | Run tests with a coverage report
npm run test:e2e      | Run Playwright end-to-end tests (no specs yet)
```

`npm run lint` is currently a no-op.

## Testing

```bash
npm test
```

`better-sqlite3` is rebuilt against Electron on install, but Vitest runs under plain Node. If the database tests fail to load the native module, rebuild it for Node first:

```bash
npm rebuild better-sqlite3
```

## Build & Distribution

To create a packaged release version for your OS:

```bash
npm run make
```

Output builds are generated in:

```bash
out/make/
```

Typical build outputs:

- Windows: `.exe` installer
- macOS: `.dmg`
- Linux: `.AppImage` and `.deb`

If you want to publish directly to GitHub Releases:

```bash
export GITHUB_TOKEN=your_token_here
npm run publish
```

## Project Structure

```bash
EchoVault/
├── src/
│   ├── main.js                  # Electron main process: window, protocols, startup
│   ├── preload.js               # Renderer <-> main bridge (window.api.*)
│   ├── renderer.js              # Renderer entry: Vue app, router, Pinia, i18n
│   ├── logger.js                # electron-log setup
│   ├── locales/                 # en.json, ja.json
│   ├── frontend/
│   │   ├── App.vue
│   │   ├── router/              # Routes
│   │   ├── store/               # Pinia stores (player, search, theme, ...)
│   │   ├── components/          # Views, player bar, queue, equalizer, lyrics, ...
│   │   │   ├── settings/        # Settings pages
│   │   │   └── ui/              # Small shared controls
│   │   └── utils/               # Playback errors, EQ presets, sorting, formatting
│   ├── shared/                  # Code used by both processes (enhance eligibility)
│   └── backend/
│       ├── db/                  # schema.sql, queries.js, migrations.js, SQLite setup
│       ├── main/                # IPC handlers, scanner, watcher, enhance, lastfm, tray, updates
│       └── utils/               # Audio streaming, FLAC header rebuild, format list,
│                                #   Range parsing, LRC/LRCLIB, Last.fm client
│
├── apple-helper/                # Rust workspace for the Apple Music helper process (FairPlay, HLS streaming)
├── resources/                   # Packaged extras (Apple helper stubs and linker shims)
├── onnx/                        # Enhancement model export, inference script, PyInstaller spec
├── e2e/                         # Playwright tests (none yet)
├── docs/                        # Landing page and changelog (GitHub Pages); design specs in docs/superpowers/
├── openspec/                    # Spec-driven change proposals
├── .github/workflows/           # test, release, changelog, linux-build, build-enhancer
│
├── forge.config.js              # Electron Forge configuration
├── vite.main.config.mjs         # Vite configuration for main process
├── vite.preload.config.mjs      # Vite configuration for preload
├── vite.renderer.config.mjs     # Vite configuration for renderer
├── vitest.config.mjs            # Test projects (backend, frontend)
├── playwright.config.js         # End-to-end test configuration
├── enhancer-manifest.json       # Pinned AI enhancement model/binary manifest
├── apple-fairplay-manifest.json # Pinned Apple FairPlay library hashes (downloaded on first use)
├── package.json
├── CHANGELOG.md
└── README.md
```

## Open a pull request

1. Fork the repository and create a branch: `git checkout -b feature/your-feature-name`
2. Make your change, with a test for new behaviour or a bug fix.
3. Add any new interface text to both `src/locales/en.json` and `src/locales/ja.json`.
4. Run `npm test`, commit, push and open a pull request.
