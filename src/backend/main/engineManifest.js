// Pins the native audio engine the app downloads: one release of
// EchoVaultHQ/Echovault-Engine, with the size and sha256 of each platform's
// binary (copied from that release's engine-manifest.json). Bump it by
// pasting the new release's manifest and running the app against it.
//
// The binary ships inside the app: scripts/fetch-engine.mjs downloads it at
// package time and verifies it against the sha256 below.
// No "darwin-arm64" in 0.1.0-beta.1: it was released without a macOS binary, so
// macOS cannot be packaged until a release has one.
export const ENGINE_MANIFEST = {
  version: "0.1.0-beta.1",
  protocolVersion: 1,
  baseUrl: "https://github.com/EchoVaultHQ/Echovault-Engine/releases/download/v0.1.0-beta.1",
  binaries: {
    "linux-x64": {
      file: "echovault-engine-linux-x64",
      sha256: "d9cca3fdba8df1c39d5e641ef3aff01d7935f9cfd9bed67b8b8e74d62d358990",
      bytes: 4108448,
    },
    "win32-x64": {
      file: "echovault-engine-win32-x64.exe",
      sha256: "3ebf2786eea21e9852b87a6464b9d1d606555e747df55161e9c3a02b407e0312",
      bytes: 4421632,
    },
  },
}
