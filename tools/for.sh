#!/bin/sh
# Run after tools/build.sh. FOR_BASE_SRC can point at a previous library.
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist/for
if [ -n "${FOR_BASE_SRC:-}" ]; then
  c++ -std=c++11 -O2 -Itests/print -I"$FOR_BASE_SRC" tests/print/duplex.cpp -o dist/for/base
else
  c++ -std=c++11 -O2 -Itests/print -Iarduino/SateLink/src -DSATELINK_SCHEMA_FOR=0 tests/print/duplex.cpp -o dist/for/base
fi
c++ -std=c++11 -O2 -Itests/print -Iarduino/SateLink/src -DBINARY_MODE=1 tests/print/duplex.cpp -o dist/for/next
node tests/for.mjs
