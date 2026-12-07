#!/usr/bin/env bash
# Records the desktop and phone demos, then encodes each to MP4 (needs ffmpeg).
set -euo pipefail
cd "$(dirname "$0")/../.."
npm run build:web
OUT=demo-output
for mode in desktop phone; do
  DEMO=$mode npx playwright test -c scripts/demo/pw.config.ts
done
encode() {
  local mode=$1 size=$2
  ffmpeg -y -loglevel error -f concat -safe 0 -i "$OUT/$mode/list.txt" \
    -vf "fps=30,scale=$size:flags=lanczos,format=yuv420p" -c:v libx264 -crf 18 -preset veryfast \
    -pix_fmt yuv420p -movflags +faststart "$OUT/tmp-$mode.mp4"
  mv "$OUT/tmp-$mode.mp4" "$OUT/Matchday demo $mode.mp4"
}
encode desktop 1600:1000
encode phone 780:1688
echo "Done: $OUT/Matchday demo desktop.mp4 and $OUT/Matchday demo phone.mp4"
