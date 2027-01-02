#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive "${1:-0098d0f}" arduino/SateLink/src |tar -xf - -C "$tmp"
for slot in old new; do
  dir=.
  if [ "$slot" = old ]; then dir="$tmp"; fi
  c++ -O2 -std=c++11 -Itests/print -I"$dir/arduino/SateLink/src" tests/print/path-bench.cpp -o "$tmp/$slot"
done
for run in 1 2 3 4 5;do
  for slot in old new;do echo "$slot";"$tmp/$slot";done
done
