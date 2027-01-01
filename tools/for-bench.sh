#!/bin/sh
# Measure equal host workloads in alternating order, outside concurrent builds.
set -eu
cd "$(dirname "$0")/.."
mkdir -p dist/for
compile_profile() {
  target=$1
  shift
  c++ -std=c++11 -O2 -Itests/print "$@" tests/print/schema-perf.cpp -o "dist/for/perf-$target"
}
if [ -n "${FOR_BASE_SRC:-}" ]; then
  compile_profile base -I"$FOR_BASE_SRC"
else
  compile_profile base -Iarduino/SateLink/src -DSATELINK_SCHEMA_FOR=0
fi
compile_profile next -Iarduino/SateLink/src
echo 'run,profile,version,ns_per_row,check'
for i in 1 2 3 4 5 6 7 8 9; do
  order="base next"
  if [ $((i%2)) = 0 ]; then order="next base"; fi
  for p in 8 17 22 16; do
    for mode in $order; do
      result=$("dist/for/perf-$mode" ack "$p")
      echo "$i,$p,$mode,${result% *},${result#* }"
    done
  done
done
