# How it works

T3 Annotate is an Electron app (Electron, electron-vite, React, Tailwind and Base UI, the same stack as T3 Code). It runs in the tray and has four kinds of window, all from one renderer bundle routed by `?view=`:

| Window | What it is |
| ------ | ---------- |
| `overlay` | One per display: full-screen, transparent, click-through, always on top. Draws the laser on a canvas. It **is** captured by the recording, so frames show your strokes. |
| `pill` | The small recording pill at the bottom of the screen, which grows into the review card. Hidden from screen capture (`setContentProtection`). Also records the microphone. |
| `home` | The main window: Home, History, Vocabulary, and Settings (General, Capture & laser, Audio & speech, Connect). |

## One annotation, start to finish

1. **Start.** The global shortcut (Electron `globalShortcut`, or a mouse-button hook for mouse shortcuts) starts a session folder in `%APPDATA%\t3annotate\sessions\<date>\`.
2. **Record.** `ffmpeg` captures the display with Desktop Duplication (`ddagrab`, NVENC with an x264 fallback). The pill records the mic with `MediaRecorder` (webm/opus). Both start times are logged with `Date.now()` so they can be lined up afterwards.
3. **Point.** `hookWorker` (a child process with Windows low-level mouse and keyboard hooks via koffi) reports the laser trigger and cursor. It swallows the trigger so the app underneath doesn't see it, and only runs while recording. Hold and toggle modes live in `triggerState.ts`.
4. **Finish.** ffmpeg stops (its start time is the stop time minus the video length), the audio is decoded to 16 kHz PCM, and `speechWorker` transcribes it with Parakeet (transcribe-cpp, Vulkan on the GPU or the CPU), cutting long speech into pieces with Silero voice detection. Every word gets a timestamp.
5. **Pair.** `annotate.ts` splits the words into sentences and gives each laser stroke the sentences said while it was drawn (±0.7 s). Speech with no stroke becomes its own note. Frames are taken just after each stroke ends, so the full trail is in the picture.
6. **Review.** The pill becomes the review card: name the annotation, fix words, remove notes, pick a thread.
7. **Send.** Over T3 Code's MCP server with OAuth (PKCE, loopback redirect), each frame is uploaded with `t3_attachment_prepare_upload` and the message goes out with `t3_thread_send_attachments`. Without a sign-in, the `t3` command line sends the text, with frames as file paths.

## Source map

| Path | Role |
| ---- | ---- |
| `src/main/index.ts` | App lifecycle, windows, tray, shortcuts, the session state machine, IPC |
| `src/main/recorder.ts` | ffmpeg screen capture and probing |
| `src/main/laser.ts`, `workers/hookWorker.ts`, `workers/triggerState.ts` | Laser trigger and cursor hooks |
| `src/main/speech.ts`, `workers/speechWorker.ts` | Parakeet transcription in a child process |
| `src/main/annotate.ts` | Pairing strokes with speech (unit tested) |
| `src/main/pipeline.ts` | Frames, audio mux, transcript, the message text |
| `src/main/t3.ts` | T3 Code MCP client, OAuth, thread list, sending |
| `src/main/setup.ts` | First-run model download (sha256-checked) and ffmpeg check |
| `src/main/updater.ts` | Updates from GitHub Releases |
| `src/renderer/src/views` | Overlay, pill, review card and the home window |
| `src/renderer/src/components/ui` | UI components copied from T3 Code |
