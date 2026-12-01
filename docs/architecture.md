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
5. **Pair.** `annotate.ts` splits the words into sentences and gives each laser stroke the sentences said while it was drawn (±0.7 s). A sentence over several strokes stays whole, as one note with all of them. Speech with no stroke becomes its own note. Hesitations ("um") come out, scraps ("Like", "Here.") join the note next to them, and talk about stopping the recording at the end is dropped. `inputLog.ts` turns the keys and clicks into short spans for each note, and the hook worker's window events say which window each note is about.
6. **Images.** Frames are taken just after each stroke ends, so the full trail is in the picture (a new stroke clears the old ones on screen). After the review card opens, `pipeline.ts` makes one image per note with ffmpeg: the full frame; a zoom on each stroke (with one stroke, next to the same spot just before it was drawn); four frames across the note. A browser's tabs and address bar are blurred. When there are more notes than images allowed, neighbouring notes' images are stacked.
7. **Review.** The pill becomes the review card: name the annotation, fix words, remove notes, mark it as a test, pick a thread.
8. **Send.** T3 takes 8 attachments of up to 50 MB each. The note images come first. The video goes as it is when it fits, or cut at keyframes into up to three playable parts (`splitVideo`, no re-encoding); longer than that, a smaller copy (`shrinkVideo`) is cut instead. `bundle.ts` zips everything else into `annotation-<id>.zip` (`zip.ts`, no dependencies): a README with every note in full, the note images and full frames numbered like the notes, the transcript, `input.md`, `words.json`, `laser.json` and `notes.json`. Over T3 Code's MCP server with OAuth (PKCE, loopback redirect), the files are uploaded with `t3_attachment_prepare_upload` and the message goes out with `t3_thread_send_attachments`. The message only says what the recording is, where everything is and what to do; the notes, the video parts' times and the file guide are in the zip's README, so nothing is said twice. The copies made for sending are deleted once it's sent. Without a sign-in, the `t3` command line sends the text and names the zip's and video's paths on this PC.

## Source map

| Path | Role |
| ---- | ---- |
| `src/main/index.ts` | App lifecycle, windows, tray, shortcuts, the session state machine, IPC |
| `src/main/recorder.ts` | ffmpeg screen capture and probing |
| `src/main/laser.ts`, `workers/hookWorker.ts`, `workers/triggerState.ts` | Laser trigger and cursor hooks |
| `src/main/speech.ts`, `workers/speechWorker.ts` | Parakeet transcription in a child process |
| `src/main/annotate.ts` | Pairing strokes with speech (unit tested) |
| `src/main/inputLog.ts` | Keys and clicks as short spans per note (unit tested) |
| `src/main/windows.ts` | Browser and T3 Code detection, the browser bars to blur (unit tested) |
| `src/main/pipeline.ts` | Frames, note images, audio mux, smaller video, transcript, the message and the zip's README |
| `src/main/bundle.ts`, `src/main/zip.ts` | The zip and the video parts sent with each message (the zip writer is unit tested) |
| `src/main/t3.ts` | T3 Code MCP client, OAuth, thread list, sending |
| `src/main/setup.ts` | First-run model download (sha256-checked) and ffmpeg check |
| `src/main/updater.ts` | Updates from GitHub Releases |
| `src/renderer/src/views` | Overlay, pill, review card and the home window |
| `src/renderer/src/components/ui` | UI components copied from T3 Code |
