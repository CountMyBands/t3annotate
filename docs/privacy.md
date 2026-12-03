# Privacy

T3 Annotate records your screen and microphone, so here is exactly what happens to that data.

## Stored on your PC

Everything lives in `%APPDATA%\t3annotate`:

| Path | Contents |
| ---- | -------- |
| `sessions\<date>\` | One folder per annotation: the video (`session.mp4`), mic audio, frames and note images, transcript, laser strokes, the windows in front, the keys and clicks log (`input.md`) and the message that was sent |
| `models\` | The speech models |
| `settings.json` | Your settings and a cached list of T3 thread titles |
| `t3-auth.json` | The T3 Code sign-in token (valid 30 days) |
| `logs\main.log` | What the app did, for troubleshooting |

Recordings stay until you delete them (History, or Settings > Capture & laser > Delete old recordings). Uninstalling leaves this folder in place; delete it to remove everything.

## Sent over the network

- **To your T3 Code server** (normally on the same PC, or another device you picked a thread on): for each annotation you send, the message, the video with your voice (in parts of up to 50 MB, or a smaller copy when it's longer than three parts) and a zip with the rest of the recording: the note images, the transcript, the keys and clicks log, every frame, the laser strokes and the windows that were in front. The message names this PC, when it was recorded and the program and title of the window you pointed at. Also requests to list your projects and threads.

## While recording

- **Keys and clicks.** While an annotation records (never otherwise), T3 Annotate notes which keys and mouse buttons you press, so a note can say "W held 0:40.2–0:41.0" or "left click at 812,440". Quick typing is counted ("typed 12 keys") and never spelled out, so a password or message you type while recording isn't in the note. Turn it off in Settings > Capture & laser > Recording > Keys and clicks.
- **Browsers.** In the images sent, a browser's tabs, address bar and bookmarks bar are blurred, so sign-in codes in addresses and your other tabs don't go out. Only that strip is blurred; anything else on the page shows as recorded.
- **To Hugging Face**, once: the speech model download.
- **To GitHub**, once and only if ffmpeg isn't installed: ffmpeg from [Gyan's builds](https://github.com/GyanD/codexffmpeg), checked against its published sha256 and stored in `%APPDATA%	3annotatein`.
- **To GitHub**: update checks and update downloads.

Transcription runs on your PC. Nothing you say is sent to a speech service, and T3 Annotate has no analytics or telemetry.
