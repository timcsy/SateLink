#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unzip -q dist/SateLink-Arduino.zip -d "$tmp"
lib="$tmp/SateLink"
for example in "$lib"/examples/*;do
 board=uno
 case "$(basename "$example")" in AdaptiveRadio|EventRecovery) board=mega ;; esac
 for mode in 0 1;do
 arduino-cli compile --fqbn "arduino:avr:$board" --library "$lib" --build-property "compiler.cpp.extra_flags=-DBINARY_MODE=$mode" "$example"
 done
done
for flag in PROGRESSIVE LAYERED SLIDING FOUNTAIN ADAPTIVE HYBRID ARQ;do
 arduino-cli compile --fqbn arduino:avr:mega --library "$lib" --build-property "compiler.cpp.extra_flags=-DSATELINK_$flag=1" "$lib/examples/EventRecovery"
done
