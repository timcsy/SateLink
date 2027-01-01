#!/bin/sh
# 110 s of narration, one 5 s line per scene. Keep the private source outside the site.
set -eu
: "${1:?Supply the 110-second narration WAV}"
offset=0
for name in usb binary batch connect; do
  case "$name" in binary) duration=30;; connect) duration=40;; *) duration=20;; esac
  test -s "dist/visuals/$name.mp4"
  ffmpeg -v error -y -i "dist/visuals/$name.mp4" -ss "$offset" -t "$duration" -i "$1" \
    -map 0:v -map 1:a -c:v copy -af 'loudnorm=I=-16:TP=-1.5:LRA=8,apad' \
    -t "$duration" -c:a aac -ar 48000 -b:a 128k -movflags +faststart "site/media/$name.mp4"
  cp "dist/visuals/$name.png" site/media/
  offset=$((offset+duration))
done
