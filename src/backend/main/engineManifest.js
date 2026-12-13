// Pins the native audio engine the app downloads: one release of
// EchoVaultHQ/Echovault-Engine, with the size and sha256 of each platform's
// binary (copied from that release's engine-manifest.json). Bump it by
// pasting the new release's manifest and running the app against it.
//
// The binary is not shipped inside the app: it is downloaded on first use of
// the native engine, verified against the sha256 below, and kept in
// <userData>/engine/<version>/.
export const ENGINE_MANIFEST = {
  version: "0.1.0-alpha.2",
  protocolVersion: 1,
  baseUrl: "https://github.com/EchoVaultHQ/Echovault-Engine/releases/download/v0.1.0-alpha.2",
  binaries: {
    "darwin-arm64": {
      file: "echovault-engine-darwin-arm64",
      sha256: "fa43d16659b29071285d69c19c065e028f5f550917569bdc1615a7fa1eb6fcce",
      bytes: 2514016,
    },
    "linux-x64": {
      file: "echovault-engine-linux-x64",
      sha256: "271cc334b0014a9aba20078baae23be8078458a73ea74ca754685f023396f59c",
      bytes: 3483672,
    },
    "win32-x64": {
      file: "echovault-engine-win32-x64.exe",
      sha256: "d7d8d16b9eb8dfdf1274cc5f4b6c0fc4f926138a05374855ea93522015f3cb0f",
      bytes: 3127296,
    },
  },
}
