// Pins the native audio engine the app downloads: one release of
// EchoVaultHQ/Echovault-Engine, with the size and sha256 of each platform's
// binary (copied from that release's engine-manifest.json). Bump it by
// pasting the new release's manifest and running the app against it.
//
// The binary ships inside the app: scripts/fetch-engine.mjs downloads it at
// package time and verifies it against the sha256 below.
export const ENGINE_MANIFEST = {
  version: "0.1.0-beta.2",
  protocolVersion: 1,
  baseUrl: "https://github.com/EchoVaultHQ/Echovault-Engine/releases/download/v0.1.0-beta.2",
  binaries: {
    "darwin-arm64": {
      file: "echovault-engine-darwin-arm64",
      sha256: "b9a6d280f214237d9eb155d69c28fa49d6397a9e529283c4697833063af84952",
      bytes: 3232752,
    },
    "linux-x64": {
      file: "echovault-engine-linux-x64",
      sha256: "77e583904eddb4d444470ac70107d37fe89085258910748455e102427bd945d5",
      bytes: 4110816,
    },
    "win32-x64": {
      file: "echovault-engine-win32-x64.exe",
      sha256: "27804217627409e559cc4063016a44799b149bc3cb0550cd11026e751be5f667",
      bytes: 4427264,
    },
  },
}
