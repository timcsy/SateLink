#!/bin/sh
# Pass "teensy" to additionally compile the same sketch for Teensy 4.1.
set -eu
cd "$(dirname "$0")/.."
dir=dist/carousel-bench
mkdir -p "$dir/AutoMessage"
for m in 0 1 2 3; do
  echo "SATELINK_CAROUSEL=$m"
  c++ -std=c++11 -O2 -DSATELINK_CAROUSEL=$m -Itests/print -Iarduino/SateLink/src \
    tests/print/carousel-bench.cpp -o "$dir/host-$m"
  "$dir/host-$m" > "$dir/results-$m"
  sort -n "$dir/results-$m" | sed -n '5p'
  if [ "${1:-}" = teensy ]; then
    {
      echo "#define SATELINK_CAROUSEL $m"
      echo '#define BINARY_MODE 1'
      cat arduino/SateLink/examples/AutoMessage/AutoMessage.ino
    } > "$dir/AutoMessage/AutoMessage.ino"
    arduino-cli compile --jobs 4 -b teensy:avr:teensy41:usb=serial \
      --library "$PWD/arduino/SateLink" "$dir/AutoMessage"
  fi
done
