# echovault-apple-helper

Linux x86_64 sidecar binary for EchoVault's Apple Music integration (runs natively on Linux x86_64, or via WSL2 on Windows x86_64).

- **Protocol:** JSON-lines on `stdin`/`stdout` (`protocol_version: 1`); logs on `stderr` only (secrets redacted).
- **Proprietary binaries:** Apple's Android FairPlay `.so` libraries are **never** bundled here — EchoVault downloads and SHA-256-verifies them on first use using `apple-fairplay-manifest.json`.
- **Attribution:** The FairPlay/HLS design and `libhybris-core.so` / `hybris-linker/q.so` integration are derived from [Lyra](https://github.com/vekhyat/lyra) (MIT; libhybris/bionic linker Apache-2.0).

## Build

```bash
# Protocol-only check (any platform):
cargo check

# Full FairPlay build (Linux x86_64 / WSL2 with ev-apple-fairplay & ev-apple-stream vendored or path-linked):
cargo build --release --features fairplay
```

Copy the compiled Linux x86_64 binary to `resources/apple/echovault-apple-helper` (alongside `libhybris-core.so`, `hybris-linker/q.so`, and `NOTICE`) when packaging EchoVault.
In development, point `ECHOVAULT_APPLE_HELPER_PATH` at your compiled binary.
