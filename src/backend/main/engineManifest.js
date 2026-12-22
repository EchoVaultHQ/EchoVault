// Pins the native audio engine the app downloads: one release of
// EchoVaultHQ/Echovault-Engine, with the size and sha256 of each platform's
// binary (copied from that release's engine-manifest.json). Bump it by
// pasting the new release's manifest and running the app against it.
//
// The binary is not shipped inside the app: it is downloaded on first use of
// the native engine, verified against the sha256 below, and kept in
// <userData>/engine/<version>/.
// No "darwin-arm64" in alpha.4: it was released without a macOS binary, so
// Macs use the standard player until a release has one.
export const ENGINE_MANIFEST = {
  version: "0.1.0-alpha.4",
  protocolVersion: 1,
  baseUrl: "https://github.com/EchoVaultHQ/Echovault-Engine/releases/download/v0.1.0-alpha.4",
  binaries: {
    "linux-x64": {
      file: "echovault-engine-linux-x64",
      sha256: "27e65b2546b6d59f9dfcff8277fb4da0c3396cea0e99fc3c52d230c21c0bd4c2",
      bytes: 3663000,
    },
    "win32-x64": {
      file: "echovault-engine-win32-x64.exe",
      sha256: "eb2d9d596175c59b13d90521d8f1a2e3805e944396fd2204f75550734c3de14e",
      bytes: 3329024,
    },
  },
}
