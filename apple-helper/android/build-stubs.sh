#!/usr/bin/env bash
# Builds the empty Android libraries Apple's libraries depend on into DIR
# (default: android/stubs/out). fetch-fairplay-libs.sh installs them next to Apple's.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="${1:-$here/stubs/out}"
cc="${CC:-cc}"
flags=(-shared -fPIC -nostdlib -O2 -Wl,--hash-style=both)
mkdir -p "$out"
for lib in libandroid.so libOpenSLES.so; do
    "$cc" "${flags[@]}" -Wl,-soname,"$lib" -o "$out/$lib" "$here/stubs/stub.c"
done
"$cc" "${flags[@]}" -Wl,-soname,libdl.so -Wl,--version-script="$here/stubs/libdl.map" \
    -o "$out/libdl.so" "$here/stubs/stub.c"
