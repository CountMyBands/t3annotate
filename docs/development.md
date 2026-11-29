# Building from source

You need Windows 10 or 11 (x64), Node.js 22 or newer, and T3 Code for sending. ffmpeg is found on the PC or downloaded on first run.

```powershell
npm install
npm run dev        # hot-reloading app
npm run typecheck
npm test           # unit tests (Vitest)
npm run dist       # installer in dist\
```

`t3annotate.cmd` builds and starts the app without a dev server.

## Icons

`build/logo.svg` is the source. `npm run icons` renders `build/icon.png` (the installer and `.ico`) and `resources/` (window and tray icons).

## Testing without touching the mouse

Setting `T3ANNOTATE_TEST=1` opens a control server on `127.0.0.1:47290` (`/toggle`, `/state`, `/laser` for synthetic strokes, `/capture` for window screenshots, `/eval`, `/signIn`). It is off unless that variable is set.

```bash
powershell -File scripts/make-test-audio.ps1   # text-to-speech clip that stands in for the mic
scripts/test-app.sh                            # start the built app in test mode
node scripts/e2e.mjs                           # a full annotation with synthetic laser strokes
scripts/capture-ui.sh .test/shots              # screenshots of every screen
```

`e2e.mjs --real-input` drives the real side button with `SendInput` instead. It moves the real cursor, so only use it when nobody is using the PC.

## Releasing

Releases are built by GitHub Actions. Bump `version` in `package.json`, commit, then push a tag:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

The release workflow builds the installer and publishes it with `latest.yml`. Installed copies find it on their next update check.
