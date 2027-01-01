#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unzip -q "${1:-dist/web/SateLink.zip}" -d "$tmp"
cp -R site/RadioTemperature "$tmp/"
for dir in "$tmp"/SateLink/examples/* "$tmp/RadioTemperature"; do
  name=$(basename "$dir")
  sketch="$dir/$name.ino"
  [ -f "$sketch" ] || continue
  for mode in 0 1; do
    if [ "$mode" = 1 ]; then
      grep -q '^#define BINARY_MODE 0' "$sketch" || continue
      sed 's/^#define BINARY_MODE 0/#define BINARY_MODE 1/' "$sketch" > "$tmp/new"
      mv "$tmp/new" "$sketch"
    fi
    echo "Testing $name mode $mode"
    arduino-cli compile --jobs 4 -b teensy:avr:teensy41:usb=serial --library "$tmp/SateLink" "$dir"
  done
done
