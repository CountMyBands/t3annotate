# Privacy

T3 Annotate records your screen and microphone, so here is exactly what happens to that data.

## Stored on your PC

Everything lives in `%APPDATA%\t3annotate`:

| Path | Contents |
| ---- | -------- |
| `sessions\<date>\` | One folder per annotation: the video (`session.mp4`), mic audio, frames, transcript, laser strokes and the message that was sent |
| `models\` | The speech models |
| `settings.json` | Your settings and a cached list of T3 thread titles |
| `t3-auth.json` | The T3 Code sign-in token (valid 30 days) |
| `logs\main.log` | What the app did, for troubleshooting |

Recordings stay until you delete them (History, or Settings > Capture & laser > Delete old recordings). Uninstalling leaves this folder in place; delete it to remove everything.

## Sent over the network

- **To your T3 Code server** (normally on the same PC): the message text and the frame images of annotations you send, and requests to list your projects and threads.
- **To Hugging Face**, once: the speech model download.
- **To GitHub**, once and only if ffmpeg isn't installed: ffmpeg from [Gyan's builds](https://github.com/GyanD/codexffmpeg), checked against its published sha256 and stored in `%APPDATA%	3annotatein`.
- **To GitHub**: update checks and update downloads.

Transcription runs on your PC. Nothing you say is sent to a speech service, and T3 Annotate has no analytics or telemetry.
