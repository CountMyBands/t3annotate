#!/usr/bin/env bash
# Restarts the built app in test mode (control server on 127.0.0.1:47290, TTS clip as the mic).
cd "$(dirname "$0")/.."
taskkill //F //IM electron.exe >/dev/null 2>&1
sleep 1
export T3ANNOTATE_TEST_NO_FOCUS=1 T3ANNOTATE_TEST=1 T3ANNOTATE_ALLOW_INJECTED=1 T3ANNOTATE_PILL_CAPTURABLE=${T3ANNOTATE_PILL_CAPTURABLE:-1}
[ "$T3ANNOTATE_REAL_MIC" = 1 ] || export T3ANNOTATE_TEST_AUDIO="${T3ANNOTATE_TEST_AUDIO:-$(cygpath -w "$PWD/.test/walkthrough.wav")}"
./node_modules/electron/dist/electron.exe . > .test/app.log 2>&1 &
until grep -q "Parakeet ready\|load failed" .test/app.log; do sleep 0.5; done
cat .test/app.log
