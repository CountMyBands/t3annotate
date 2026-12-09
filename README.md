<p align="center">
  <img src="./build/icon.png" width="80" height="80" alt="T3 Annotate logo" />
</p>

<h1 align="center">T3 Annotate</h1>

<p align="center">Point at your screen with a laser, talk over it, and send it to a T3 Code thread.</p>

<p align="center">
  <a href="https://github.com/CountMyBands/t3annotate/releases/latest"><strong>Download</strong></a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://github.com/CountMyBands/t3annotate/releases">Releases</a>
</p>

<p align="center">
  <img src="./.github/readme/hero.png" width="100%" alt="The T3 Annotate window: recent annotations, shortcuts and setup" />
</p>

> **Unofficial.** T3 Annotate is an independent companion app for [T3 Code](https://t3.codes). It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. "T3 Code" is a trademark of T3 Tools, Inc.

T3 Annotate turns "look at this" into a message your coding agent can act on. Press a shortcut, hold a mouse button and circle things on screen while you talk, then press the shortcut again. Each circle becomes a picture of that moment, paired with what you were saying while you drew it, and lands in the T3 Code thread you pick.

It was built for playtesting games: walk through your game, circle the health bar that's too small and the buttons that overlap, and send the whole list to the agent working on it.

## What you get

- **A laser that stays out of the way.** A glowing trail follows your cursor while you hold the trigger and fades when you let go. Your game keeps every other click.
- **Your words, matched to what you pointed at.** Speech is transcribed on your PC with Parakeet, with a timestamp on every word, so each circle gets the sentence you said while drawing it.
- **A picture for every note.** Each note gets an image: the moment you pointed, a zoom on what you circled and a strip of frames across the note.
- **The whole recording goes too.** The video is attached (in parts of up to 50 MB when it's long), and the note images, transcript, keys and clicks and every full-size frame come in a zip, so an agent on any device has everything.
- **Only goes where you send it.** Recording, transcription and storage are local. The message and its zip go to the T3 Code server the thread is on.
- **Out of the frame.** While recording, the pill is hidden from screen capture, so it never covers what you're showing. Drag it anywhere; it stays where you leave it.
- **Configurable.** Shortcuts and the laser trigger take any key or mouse button; hold-to-draw or click-to-toggle; fade, colour, thickness and more.

## Install

**Requirements:** Windows 10 or 11 (x64) and [T3 Code](https://t3.codes) running on the same PC.

1. Download `T3-Annotate-<version>-x64.exe` from the [latest release](https://github.com/CountMyBands/t3annotate/releases/latest) and run it.
2. On first launch T3 Annotate sets itself up: it downloads the speech model (about 740 MB) and, if you don't already have ffmpeg, a copy of ffmpeg for screen recording. Home shows the progress; there's nothing to click.
3. There's no sign-in for T3 Code on this PC: T3 Annotate connects on its own, with Full access, whenever T3 Code is running. It gets a one-time code from T3 Code's `t3` command and approves itself with it, and does it again when the connection's 30 days run out.
4. Threads on another computer? Link it to this PC in T3 Code, with **Full access** (T3 Code > Settings > Labs > Linked environments, then link the other machine). T3 Annotate finds linked machines on its own and connects to them through the link, again with no sign-in, so their threads show in the same picker and annotations go to them with the video and zip. A device can also be added by hand on the **T3 Code** page with the MCP URL from T3 Code on that computer (Settings > Sharing & access > Use T3 Code in another app); those sign in once through T3 Connect.

T3 Annotate updates itself: when a new version is out, the button in the bottom-left corner downloads it, then restarts to install.

> The installer is not code-signed yet, so Windows SmartScreen may warn the first time. Choose **More info**, then **Run anyway**.

## Use

| Step | Default |
| ---- | ------- |
| Start an annotation | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> |
| Point | Hold the forward side button (Mouse 5) and circle things while you talk |
| Finish | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> again |
| Send | Pick a thread (or type a project name for a new thread), fix any words, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> |

Everything above can be changed under **Settings** in the sidebar. Words the transcriber gets wrong, like game or character names, can be fixed for good in **Vocabulary**.

## Documentation

- [How it works](./docs/architecture.md)
- [Privacy: what is stored and what is sent](./docs/privacy.md)
- [Building from source](./docs/development.md)

## Contributing

Bug reports and small, focused pull requests are welcome. Read [development](./docs/development.md) to build and test it locally.

## License

The source code is licensed under the [MIT License](./LICENSE). The UI components in `src/renderer/src/components/ui` are copied from T3 Code under its MIT license (see [LICENSE-T3CODE](./src/renderer/src/components/ui/LICENSE-T3CODE)).

## Trademarks

T3 Annotate is unofficial. "T3 Code", "T3" and the T3 logo are trademarks of T3 Tools, Inc., used here only to describe what T3 Annotate works with. The MIT license does not grant rights to any of those marks. See T3 Code's [trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md).
