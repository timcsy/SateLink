#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tools/build.sh
mkdir -p dist/research
for f in source radio edges schedule; do
  c++ -O2 -std=c++11 -Iarduino/SateLink/src -Itests/research "tests/research/$f.cpp" -o "dist/research/$f"
done
(cd dist/research && ./source && ./edges && ./schedule)
node tests/research/check.mjs
node tests/research/run.mjs
SL_HOLDOFF=1 node tests/research/run.mjs
node tests/research/summary.mjs
if [ "${1:-}" != "--host" ]; then
  node tests/research/avr.mjs
  node tests/research/cores.mjs
fi
