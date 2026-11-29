#!/usr/bin/env bash
# Screenshots every T3 Annotate screen into one folder, for before/after design reviews.
# Usage: scripts/capture-ui.sh <outDir>. Builds, restarts in test mode, never touches the real mouse.
set -e
cd "$(dirname "$0")/.."
OUT="$(cygpath -m "$(realpath -m "${1:?outDir}")")"
mkdir -p "$OUT"
npx electron-vite build >/dev/null 2>&1
scripts/test-app.sh >/dev/null
P='curl -s -X POST localhost:47290'
ev() { $P/eval -d "{\"view\":\"${2:-home}\",\"js\":$(node -e 'console.log(JSON.stringify(process.argv[1]))' "$1")}" >/dev/null; }
cap() { $P/capture -d "{\"view\":\"$1\",\"out\":\"$OUT/$2.png\"}" >/dev/null; }

# Pill + review card: a TTS walkthrough with synthetic laser strokes, then discarded.
node scripts/e2e.mjs "$OUT/e2e" >/dev/null
cp "$OUT/e2e/pill-recording.png" "$OUT/pill-recording.png"
# Wait until the thread list has loaded and the last-used thread is picked.
for i in $(seq 1 40); do
  $P/eval -d '{"view":"pill","js":"document.body.innerText.includes(\"Loading threads\")"}' | grep -q false && break
  sleep 0.5
done
sleep 0.5
cap pill review
ev '[...document.querySelectorAll("button")].find(b=>b.textContent==="Discard").click()' pill
sleep 0.3
cap pill review-discard
# Discard asks once before deleting the recording.
ev '[...document.querySelectorAll("button")].find(b=>b.textContent==="Delete recording").click()' pill
sleep 1.5

# Home window pages.
$P/home -d '{"width":780,"height":620}' >/dev/null
sleep 2.5
cap home home
for page in History Vocabulary General "Capture & laser" "Audio & speech" Connect; do
  ev "[...document.querySelectorAll('nav button')].find(b=>b.textContent.trim()==='$page').click()"
  sleep 1.2
  cap home "$(echo "$page" | tr -d '&' | tr -s ' ' '-' | tr A-Z a-z)"
done
rm -rf "$OUT/e2e"
ls "$OUT"
