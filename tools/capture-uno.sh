#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unzip -q "${1:-dist/web/SateLink.zip}" -d "$tmp"
out="$PWD/dist/uart"
mkdir -p "$out"
if command -v brew >/dev/null && [ -d "$(brew --prefix)/opt/libelf/lib" ]; then
  export LIBRARY_PATH="$(brew --prefix)/opt/libelf/lib:${LIBRARY_PATH:-}"
fi
cc tests/uno-uart.c $(pkg-config --cflags --libs simavr) -o "$tmp/read"
for mode in 0 1; do
  arduino-cli compile --fqbn arduino:avr:uno --library "$tmp/SateLink" --output-dir "$tmp/firmware" --build-property "compiler.cpp.extra_flags=-DBINARY_MODE=$mode" "$tmp/SateLink/examples/TelemetryBasic"
  "$tmp/read" "$tmp/firmware/TelemetryBasic.ino.elf" >"$out/$mode.bin"
done
