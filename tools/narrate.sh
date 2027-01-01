#!/bin/sh
# 60 s of narration, one 5 s line per scene. Keep the private source outside the site.
set -eu
: "${1:?Supply the 60-second narration WAV}"
offset=0
for name in usb binary batch; do
  test -s "dist/visuals/$name.mp4"
  ffmpeg -v error -y -i "dist/visuals/$name.mp4" -ss "$offset" -t 20 -i "$1" \
    -map 0:v -map 1:a -c:v copy -af 'loudnorm=I=-16:TP=-1.5:LRA=8,apad' \
    -t 20 -c:a aac -ar 48000 -b:a 128k -movflags +faststart "site/media/$name.mp4"
  cp "dist/visuals/$name.png" site/media/
  offset=$((offset+20))
done
