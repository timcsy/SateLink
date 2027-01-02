#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist
(cd station && cargo test --locked && cargo build --release --locked && cargo build --lib --release --target wasm32-unknown-unknown --locked)
cp station/target/release/satelink dist/
cp station/client.mjs station/store.mjs dist/
cp station/target/wasm32-unknown-unknown/release/satelink.wasm dist/
c++ -std=c++11 -Iarduino/SateLink/src tests/encoder.cpp -o dist/encoder
dist/encoder messages >dist/messages.bin
dist/encoder 1 >dist/sparse.bin
dist/encoder 10 >dist/full.bin
node tests/check.mjs
node tests/messages.mjs
c++ -std=c++11 -O2 -Itests/print -Iarduino/SateLink/src tests/print/transcript.cpp -o dist/transcript
node tests/transcript.mjs
c++ -std=c++11 -O2 -Itests/print -Iarduino/SateLink/src tests/print/inferred.cpp -o dist/inferred
node tests/inferred.mjs
c++ -std=c++11 -O2 -DSATELINK_SCHEMA_SYNC=0 -Itests/print -Iarduino/SateLink/src tests/print/fixture.cpp -o dist/fixture
c++ -std=c++11 -O2 -DSATELINK_SCHEMA_BATCH=0 -Itests/print -Iarduino/SateLink/src tests/print/fixture.cpp -o dist/immediate
node tests/schema.mjs
node tests/schema-batch.mjs
c++ -std=c++11 -O2 -DSATELINK_STABLE_SCHEMA=0 -Itests/print -Iarduino/SateLink/src tests/print/duplex.cpp -o dist/duplex
# Test the shipped default without a carousel override.
c++ -std=c++11 -O2 -DBINARY_MODE=1 -Itests/print -Iarduino/SateLink/src tests/print/duplex.cpp -o dist/carousel-3
for mode in 0 1 2; do
  c++ -std=c++11 -O2 -DSATELINK_CAROUSEL=$mode -Itests/print -Iarduino/SateLink/src tests/print/duplex.cpp -o dist/carousel-$mode
done
cp dist/carousel-0 dist/stable
c++ -std=c++11 -O2 -Itests/print -Iarduino/SateLink/src tests/print/fixture.cpp -o dist/sync-print
node tests/schema-sync.mjs
node tests/stable.mjs
node tests/carousel.mjs
tools/for.sh
for flag in 0 1; do
  c++ -std=c++11 -O2 -DBINARY_MODE=$flag -Itests/print -Iarduino/SateLink/src tests/print/student.cpp -o dist/student-$flag
done
node tests/student.mjs
node tools/pack.mjs
(cd arduino && rm -f ../dist/SateLink-Arduino.zip && zip -qr ../dist/SateLink-Arduino.zip SateLink -x '*/.DS_Store')
cp dist/SateLink-Arduino.zip dist/SateLink.zip
