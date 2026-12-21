// Pins the native audio engine the app downloads: one release of
// EchoVaultHQ/Echovault-Engine, with the size and sha256 of each platform's
// binary (copied from that release's engine-manifest.json). Bump it by
// pasting the new release's manifest and running the app against it.
//
// The binary is not shipped inside the app: it is downloaded on first use of
// the native engine, verified against the sha256 below, and kept in
// <userData>/engine/<version>/.
export const ENGINE_MANIFEST = {
  version: "0.1.0-alpha.3",
  protocolVersion: 1,
  baseUrl: "https://github.com/EchoVaultHQ/Echovault-Engine/releases/download/v0.1.0-alpha.3",
  binaries: {
    "darwin-arm64": {
      file: "echovault-engine-darwin-arm64",
      sha256: "d2a11549d0d9b58c062abf36cbef106dd610636e2c7447237c5b510c0bc777c0",
      bytes: 2565344,
    },
    "linux-x64": {
      file: "echovault-engine-linux-x64",
      sha256: "558c0de968672851f44af1189ebcd390e494a41a84cb5adfea5aa7b507d57fef",
      bytes: 3563224,
    },
    "win32-x64": {
      file: "echovault-engine-win32-x64.exe",
      sha256: "a9474d6a3761bcf00c1f3cef12746cf51e3ea2ca3811520d8c8b133ccbfcbcde",
      bytes: 3227136,
    },
  },
}
