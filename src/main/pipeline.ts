// After a walkthrough: audio → words, words × gestures → notes, frames, muxed video, brief.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Annotation, Box, Mark, TimedWord } from "../shared/types";
import { formatTime, joinWords, applyReplacements, sentences } from "./annotate";
import { ffmpegPath, run } from "./recorder";

export async function audioToPcm(webm: string, pcm: string): Promise<void> {
  await run(ffmpegPath(), ["-hide_banner", "-y", "-i", webm, "-ac", "1", "-ar", "16000", "-f", "f32le", pcm]);
}

/** Seconds of audio in a 16 kHz mono f32 PCM file, and its peak level. */
export function pcmStats(buf: Buffer): { seconds: number; peak: number } {
  const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  let peak = 0;
  for (let i = 0; i < samples.length; i += 4) peak = Math.max(peak, Math.abs(samples[i]!));
  return { seconds: samples.length / 16000, peak };
}

/** One full frame per note (the review card's thumbnails), taken when the note's pointing ends. */
export async function extractFrames(video: string, dir: string, notes: Annotation[]): Promise<void> {
  const framesDir = join(dir, "frames");
  mkdirSync(framesDir, { recursive: true });
  let n = 0;
  await Promise.all(
    notes.map(async (note) => {
      if (note.frameMs < 0) return;
      const name = `${String(++n).padStart(2, "0")}.jpg`;
      await run(ffmpegPath(), [
        "-hide_banner",
        "-y",
        "-ss",
        (note.frameMs / 1000).toFixed(3),
        "-i",
        video,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        join(framesDir, name),
      ]);
      if (existsSync(join(framesDir, name))) note.frame = name;
    }),
  );
}

// ── Note images ("sheets") ──────────────────────────────────────────────────────────────

const SHEET_WIDTH = 1280;
const STRIP_FRAMES = 4;
const STRIP_TILE = { width: SHEET_WIDTH / STRIP_FRAMES, height: 180 };
/** The strip covers at most this long, ending when the pointing ends. */
const STRIP_MAX_MS = 4000;
const STRIP_MIN_MS = 1200;
/** The zoomed picture shows the stroke with this much room around it, and at least this much screen. */
const ZOOM_MARGIN = 1.6;
const ZOOM_MIN_WIDTH = 0.22;

export interface SheetOptions {
  /** Video size in pixels. */
  width: number;
  height: number;
  durationMs: number;
  /** Part of the screen to blur in this note's pictures (a browser's tabs and address bar). */
  blur?: Box | null;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** The zoomed area around a stroke: 16:9, with room around it, inside the video. */
export function zoomRect(box: Box, width: number, height: number): { x: number; y: number; w: number; h: number } {
  const cx = ((box.x0 + box.x1) / 2) * width;
  const cy = ((box.y0 + box.y1) / 2) * height;
  const bw = Math.abs(box.x1 - box.x0) * width;
  const bh = Math.abs(box.y1 - box.y0) * height;
  let w = Math.max(bw * ZOOM_MARGIN, ((bh * ZOOM_MARGIN) * 16) / 9, width * ZOOM_MIN_WIDTH);
  w = Math.min(w, width);
  let h = (w * 9) / 16;
  if (h > height) {
    h = height;
    w = Math.min(width, (h * 16) / 9);
  }
  w = even(w);
  h = even(h);
  const x = Math.min(Math.max(0, cx - w / 2), width - w);
  const y = Math.min(Math.max(0, cy - h / 2), height - h);
  return { x: Math.floor(x / 2) * 2, y: Math.floor(y / 2) * 2, w, h };
}

/** Times of the strip's frames: across the pointing (±0.5 s) or across the speech with no laser. */
export function stripTimes(note: Annotation, durationMs: number): number[] {
  const marks = note.marks ?? [];
  let start = marks.length ? marks[0]!.startMs - 500 : note.startMs;
  let end = marks.length ? marks.at(-1)!.endMs + 500 : note.endMs;
  if (end - start > STRIP_MAX_MS) {
    if (marks.length) start = end - STRIP_MAX_MS;
    else {
      const mid = (start + end) / 2;
      start = mid - STRIP_MAX_MS / 2;
      end = mid + STRIP_MAX_MS / 2;
    }
  }
  if (end - start < STRIP_MIN_MS) {
    const mid = (start + end) / 2;
    start = mid - STRIP_MIN_MS / 2;
    end = mid + STRIP_MIN_MS / 2;
  }
  const clamp = (ms: number) => Math.max(0, Math.min(durationMs - 50, Math.round(ms)));
  return Array.from({ length: STRIP_FRAMES }, (_, i) => clamp(start + ((end - start) * i) / (STRIP_FRAMES - 1)));
}

/**
 * ffmpeg arguments for one note's image, top to bottom: the screen when the pointing ends; the
 * zoom on each stroke (with one stroke, beside the same spot just before it was drawn); four
 * frames across the note. No text is drawn: the message explains the layout.
 */
export function sheetArgs(note: Annotation, video: string, out: string, opts: SheetOptions): string[] {
  const inputs: string[] = [];
  const filters: string[] = [];
  let count = 0;
  const blur = opts.blur;
  /** A one-frame input at a time, blurred where it should be, labelled `label`. */
  const frame = (ms: number, label: string) => {
    const i = count++;
    inputs.push("-ss", (Math.max(0, ms) / 1000).toFixed(3), "-i", video);
    const first = `[${i}:v]trim=end_frame=1,setpts=PTS-STARTPTS`;
    if (!blur) {
      filters.push(`${first}[${label}]`);
      return;
    }
    const w = (blur.x1 - blur.x0).toFixed(4);
    const h = (blur.y1 - blur.y0).toFixed(4);
    const x = blur.x0.toFixed(4);
    const y = blur.y0.toFixed(4);
    filters.push(
      `${first},split[${label}a][${label}b]`,
      `[${label}b]crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},gblur=sigma=18[${label}c]`,
      `[${label}a][${label}c]overlay=main_w*${x}:main_h*${y}[${label}]`,
    );
  };

  frame(note.frameMs, "f");
  filters.push(`[f]scale=${SHEET_WIDTH}:-2[top]`);
  const rows = ["[top]"];

  const marks: Mark[] = note.marks ?? [];
  if (marks.length) {
    const zooms: Array<{ ms: number; box: Box }> = marks.map((m) => ({ ms: m.frameMs, box: m.box }));
    if (marks.length === 1) zooms.push({ ms: marks[0]!.startMs - 150, box: marks[0]!.box });
    const tileW = even(SHEET_WIDTH / zooms.length - 1);
    const tileH = even((tileW * 9) / 16);
    zooms.forEach((z, k) => {
      frame(z.ms, `z${k}`);
      const r = zoomRect(z.box, opts.width, opts.height);
      filters.push(`[z${k}]crop=${r.w}:${r.h}:${r.x}:${r.y},scale=${tileW}:${tileH}[zt${k}]`);
    });
    filters.push(
      `${zooms.map((_, k) => `[zt${k}]`).join("")}hstack=inputs=${zooms.length},pad=${SHEET_WIDTH}:${tileH + 6}:(ow-iw)/2:6:color=0x202020[mid]`,
    );
    rows.push("[mid]");
  }

  stripTimes(note, opts.durationMs).forEach((ms, k) => {
    frame(ms, `s${k}`);
    filters.push(
      `[s${k}]scale=${STRIP_TILE.width}:${STRIP_TILE.height}:force_original_aspect_ratio=decrease,pad=${STRIP_TILE.width}:${STRIP_TILE.height}:(ow-iw)/2:(oh-ih)/2[st${k}]`,
    );
  });
  filters.push(
    `${Array.from({ length: STRIP_FRAMES }, (_, k) => `[st${k}]`).join("")}hstack=inputs=${STRIP_FRAMES},pad=${SHEET_WIDTH}:${STRIP_TILE.height + 6}:0:6:color=0x202020[strip]`,
  );
  rows.push("[strip]");
  filters.push(`${rows.join("")}vstack=inputs=${rows.length}[out]`);

  return ["-hide_banner", "-y", ...inputs, "-filter_complex", filters.join(";"), "-map", "[out]", "-frames:v", "1", "-q:v", "3", out];
}

/** Makes every note's image under sheets/, a few at a time. Notes whose image fails keep their frame. */
export async function buildSheets(
  video: string,
  dir: string,
  notes: Annotation[],
  opts: Omit<SheetOptions, "blur"> & { blurFor?: (note: Annotation) => Box | null },
): Promise<void> {
  const sheetsDir = join(dir, "sheets");
  mkdirSync(sheetsDir, { recursive: true });
  const queue = notes.filter((n) => n.frameMs >= 0);
  const work = async () => {
    for (let note = queue.shift(); note; note = queue.shift()) {
      const name = `${note.id}.jpg`;
      try {
        await run(ffmpegPath(), sheetArgs(note, video, join(sheetsDir, name), { ...opts, blur: opts.blurFor?.(note) ?? null }));
        if (existsSync(join(sheetsDir, name))) note.sheet = name;
      } catch (error) {
        console.error(`[sheets] ${note.id}`, error);
      }
    }
  };
  await Promise.all([work(), work(), work()]);
}

/** One attached image: its file, and the notes it shows, top to bottom. */
export interface PackedImage {
  path: string;
  notes: string[];
}

/** How many notes share each image so they all fit in `slots` images. */
export function notesPerImage(count: number, slots: number): number {
  return slots <= 0 ? 0 : Math.max(1, Math.ceil(count / slots));
}

/**
 * The images to attach for these notes, at most `slots` of them. When there are more notes than
 * slots, neighbouring notes' images are stacked into one.
 */
export async function packImages(
  dir: string,
  notes: Array<{ id: string; path: string }>,
  slots: number,
): Promise<PackedImage[]> {
  const per = notesPerImage(notes.length, slots);
  if (per === 0) return [];
  if (per === 1) return notes.map((n) => ({ path: n.path, notes: [n.id] }));
  const out: PackedImage[] = [];
  for (let i = 0; i < notes.length; i += per) {
    const group = notes.slice(i, i + per);
    if (group.length === 1) {
      out.push({ path: group[0]!.path, notes: [group[0]!.id] });
      continue;
    }
    const path = join(dir, "sheets", `pack-${group.map((g) => g.id).join("-")}.jpg`);
    const args = ["-hide_banner", "-y"];
    for (const g of group) args.push("-i", g.path);
    // Images can be different widths (old frames, new sheets): scale each to one width first.
    const scaled = group.map((_, k) => `[${k}:v]scale=${SHEET_WIDTH}:-2[p${k}]`).join(";");
    args.push(
      "-filter_complex",
      `${scaled};${group.map((_, k) => `[p${k}]`).join("")}vstack=inputs=${group.length}[out]`,
      "-map",
      "[out]",
      "-frames:v",
      "1",
      "-q:v",
      "3",
      path,
    );
    try {
      await run(ffmpegPath(), args);
      out.push({ path, notes: group.map((g) => g.id) });
    } catch (error) {
      console.error("[pack]", error);
      // Stacking failed: send as many single images as fit.
      for (const g of group) out.push({ path: g.path, notes: [g.id] });
    }
  }
  return out.slice(0, slots);
}

/** "image 3", or "image 3 (top)" when notes share it. */
export function imageLabels(images: PackedImage[]): Record<string, string> {
  const labels: Record<string, string> = {};
  images.forEach((img, i) => {
    const parts =
      img.notes.length === 2 ? ["top", "bottom"] : img.notes.length === 3 ? ["top", "middle", "bottom"] : img.notes.map((_, k) => `part ${k + 1} of ${img.notes.length}`);
    img.notes.forEach((id, k) => {
      labels[id] = img.notes.length === 1 ? `image ${i + 1}` : `image ${i + 1} (${parts[k]})`;
    });
  });
  return labels;
}

/** Puts the mic audio into the screen video at the measured offset (audio start − video start). */
export async function muxAudio(video: string, audio: string, out: string, offsetMs: number): Promise<void> {
  const audioInput =
    offsetMs >= 0
      ? ["-itsoffset", (offsetMs / 1000).toFixed(3), "-i", audio]
      : ["-ss", (-offsetMs / 1000).toFixed(3), "-i", audio];
  const tmp = `${out}.tmp.mp4`;
  await run(ffmpegPath(), [
    "-hide_banner",
    "-y",
    "-i",
    video,
    ...audioInput,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "96k",
    "-movflags",
    "+faststart",
    tmp,
  ]);
  renameSync(tmp, out);
}

/**
 * A smaller copy of the video, aimed at `targetBytes`: at most 1280 wide, 15 fps, the bitrate
 * picked from the length.
 */
export async function shrinkVideo(video: string, out: string, durationMs: number, targetBytes: number): Promise<void> {
  const seconds = Math.max(1, durationMs / 1000);
  const audioKbps = 64;
  const videoKbps = Math.max(120, Math.floor((targetBytes * 8 * 0.9) / seconds / 1000 - audioKbps));
  const tmp = `${out}.tmp.mp4`;
  await run(ffmpegPath(), [
    "-hide_banner",
    "-y",
    "-i",
    video,
    "-vf",
    "scale='min(1280,iw)':-2,fps=15",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-b:v",
    `${videoKbps}k`,
    "-maxrate",
    `${videoKbps * 2}k`,
    "-bufsize",
    `${videoKbps * 2}k`,
    "-c:a",
    "aac",
    "-b:a",
    `${audioKbps}k`,
    "-movflags",
    "+faststart",
    tmp,
  ]);
  renameSync(tmp, out);
}

/**
 * Cuts the video into about `parts` playable pieces (at keyframes, without re-encoding), as
 * `video-partNN.mp4` in `dir`, with each piece's place in the recording.
 */
export async function splitVideo(
  video: string,
  dir: string,
  parts: number,
  durationMs: number,
): Promise<Array<{ path: string; startMs: number; endMs: number }>> {
  for (const name of readdirSync(dir)) if (/^video-part\d+\.mp4$/.test(name)) rmSync(join(dir, name), { force: true });
  const list = join(dir, "video-parts.csv");
  await run(ffmpegPath(), [
    "-hide_banner",
    "-y",
    "-i",
    video,
    "-map",
    "0",
    "-c",
    "copy",
    "-f",
    "segment",
    "-segment_time",
    (durationMs / parts / 1000).toFixed(3),
    "-reset_timestamps",
    "1",
    "-segment_list",
    list,
    "-segment_list_type",
    "csv",
    join(dir, "video-part%02d.mp4"),
  ]);
  // Each line: file,start,end (seconds).
  const rows = readFileSync(list, "utf8").trim().split(/\r?\n/).filter(Boolean);
  return rows.map((row) => {
    const [file, start, end] = row.split(",");
    return {
      path: join(dir, file!),
      startMs: Math.round(Number(start) * 1000),
      endMs: Math.min(durationMs, Math.round(Number(end) * 1000)),
    };
  });
}

export function transcriptMarkdown(words: TimedWord[], replacements: Record<string, string>): string {
  const lines = sentences(words).map(
    (s) => `[${formatTime(s.startMs)}] ${applyReplacements(joinWords(s.words), replacements)}`,
  );
  return `# Transcript\n\n${lines.join("\n") || "(nothing was said)"}\n`;
}

// ── The message, and the README in the zip ───────────────────────────────────────────────

/** The zip that carries everything about a recording but the video (see bundle.ts). */
export interface BundleInfo {
  /** The zip's file name. */
  name: string;
  /** The folder inside it that holds everything. */
  folder: string;
  /** Set when it isn't attached: where it is on the PC that recorded this. */
  path?: string;
  /** What's in the folder: file names, and "images/" and "frames/" for the folders. */
  contents: string[];
  /** Each note's image and full-screen frame in the zip, by note id. */
  files: Record<string, { image?: string; frame?: string }>;
}

/** The video as attached: one file, or parts in order, each with its place in the recording. */
export interface VideoInfo {
  /** "smaller" when the attached copy was made smaller to fit. */
  kind: "full" | "smaller";
  parts: Array<{ name: string; startMs: number; endMs: number }>;
}

export interface BriefInput {
  /** Name given in the review card; the header says "Screen annotation" without one. */
  title?: string | null;
  durationMs: number;
  app: string | null;
  /** The window most of the pointing was at, or the one in front. */
  window?: { app: string | null; title: string | null } | null;
  /** The PC that recorded it, and when. */
  machine?: string;
  recordedAt?: number;
  /** Marked as a test in the review card. */
  test?: boolean;
  notes: Annotation[];
  /** Where each note's picture is in the message, by note id: "image 2" or "image 2 (top)". */
  images: Record<string, string>;
  /** The pictures are note images (sheets), so the message explains their layout. */
  sheets?: boolean;
  /** The zip with everything but the video, or null when it couldn't be made. */
  bundle: BundleInfo | null;
  /** The video as attached, or null when it wasn't. */
  video?: VideoInfo | null;
  /** It wasn't attached because even a smaller copy was too big. */
  videoTooBig?: boolean;
  /** The recording's folder and video on the PC that recorded it. */
  dir: string;
  videoPath: string;
}

/** "2026-11-30 15:45 (UTC-05:00)" in this PC's time zone. */
export function formatWhen(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const zone = `UTC${off >= 0 ? "+" : "-"}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())} (${zone})`;
}

const describeWindow = (w: { app: string | null; title: string | null } | null | undefined) =>
  w ? [w.app, w.title ? `"${w.title}"` : null].filter(Boolean).join(" ") : "";

/** "x 740–1080, y 360–530 of 1920×1080", or the box as percentages without the screen size. */
export function markPixels(mark: Mark, withSize = true): string {
  const { box, screen } = mark;
  if (!screen) {
    const pc = (v: number) => `${Math.round(v * 100)}%`;
    return `x ${pc(box.x0)}–${pc(box.x1)}, y ${pc(box.y0)}–${pc(box.y1)}${withSize ? " of the screen" : ""}`;
  }
  const px = (v: number, size: number) => Math.round(v * size);
  const size = withSize ? ` of ${screen.width}×${screen.height}` : "";
  return `x ${px(box.x0, screen.width)}–${px(box.x1, screen.width)}, y ${px(box.y0, screen.height)}–${px(box.y1, screen.height)}${size}`;
}

function laserText(note: Annotation): string {
  if (!note.laser) return "no laser";
  const marks = note.marks ?? [];
  if (marks.length === 0) return `laser, ${note.where ?? "centre"}`;
  const where = note.where ? `${note.where}: ` : "";
  if (marks.length === 1) return `laser, ${where}${markPixels(marks[0]!)}`;
  // Several strokes on one screen: its size once, at the end.
  const sameScreen = marks.every((m) => m.screen && JSON.stringify(m.screen) === JSON.stringify(marks[0]!.screen));
  const boxes = marks.map((m) => markPixels(m, !sameScreen)).join("; ");
  const size = sameScreen ? (marks[0]!.screen ? ` of ${marks[0]!.screen.width}×${marks[0]!.screen.height}` : "") : "";
  return `laser ×${marks.length}, ${where}${boxes}${size}`;
}

function headerOf(input: BriefInput): { name: string; header: string; shown: BriefInput["window"] } {
  const name = input.title?.trim() ? `${input.title.trim()} (screen annotation)` : "Screen annotation";
  const shown = input.window ?? (input.app ? { app: input.app, title: null } : null);
  const header = [name, formatTime(input.durationMs), describeWindow(shown) || null].filter(Boolean).join(" · ");
  return { name, header, shown };
}

const SHEET_LAYOUT =
  "Each note image, top to bottom: the screen when the note's pointing ends (the glowing line is the laser); for notes with the laser, a zoom on each stroke (with one stroke, the right side is the same spot just before it was drawn); four frames across the note, left to right.";

function noteHead(note: Annotation, i: number): string {
  const said = note.text.trim() ? `"${note.text.trim()}"` : "(nothing said)";
  return `${i + 1}. [${formatTime(note.startMs)}–${formatTime(note.endMs)}] ${said}  (${laserText(note)})`;
}

/** A note's window, when it isn't the one in the header (a missing title doesn't count). */
function ownWindow(note: Annotation, shown: BriefInput["window"]): string | null {
  const own = note.window;
  const differs = own && (own.app !== shown?.app || (own.title && own.title !== shown?.title));
  return differs ? describeWindow(own) || null : null;
}

/** What each file in the zip is. */
function contentLines(bundle: BundleInfo): string[] {
  const has = (name: string) => bundle.contents.includes(name);
  const lines: string[] = [];
  if (has("README.md")) lines.push("- README.md: every note in full, with the window it was about and the keys and clicks pressed");
  if (has("images/")) lines.push("- images/: each note's image, numbered like the notes (01.jpg is note 1)");
  if (has("frames/")) lines.push("- frames/: the whole screen at each note's frame, full size, numbered like the notes");
  if (has("transcript.md")) lines.push("- transcript.md: everything said, word for word, with times");
  if (has("input.md")) lines.push("- input.md: every key and click during the recording, with times (typing is counted, not spelled out)");
  if (has("words.json")) lines.push("- words.json: each word with its start and end (ms after audioStartedAt)");
  if (has("laser.json")) {
    lines.push(
      "- laser.json: the laser strokes (desktop points in DIPs, t in epoch ms; subtract videoStartedAt for the video time), the displays, and the window in front over time",
    );
  }
  if (has("notes.json")) lines.push("- notes.json: the notes as data (times in ms from the start of the video, boxes as fractions of the screen)");
  return lines;
}

/** The video in the README: attached (in parts when it's long), or on the PC that recorded it. */
function videoLines(input: BriefInput): string[] {
  const machine = input.machine ?? "the PC that recorded this";
  const what = `The screen with the mic, ${formatTime(input.durationMs)}`;
  const v = input.video;
  if (!v || v.parts.length === 0) {
    return input.videoTooBig
      ? [`${what}. Too big to send: it's ${input.videoPath} on ${machine}.`]
      : [`${what}: ${input.videoPath} on ${machine}.`];
  }
  const smaller = v.kind === "smaller" ? ` Made smaller to fit; the original is ${input.videoPath} on ${machine}.` : "";
  if (v.parts.length === 1) return [`${what}, attached to the message as ${v.parts[0]!.name}.${smaller}`];
  return [
    `${what}, attached to the message in ${v.parts.length} parts. Each part starts at 0:00, so add its start to get the recording time.${smaller}`,
    "",
    ...v.parts.map((p) => `- ${p.name}: ${formatTime(p.startMs)}–${formatTime(p.endMs)}`),
  ];
}

/** "annotation-x.mp4" or "annotation-x-video-1.mp4 to -3.mp4", as attached; null when it isn't. */
function attachedVideo(input: BriefInput): string | null {
  const parts = input.video?.parts ?? [];
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0]!.name;
  return `${parts[0]!.name} to ${parts[parts.length - 1]!.name}`;
}

/**
 * The message sent to the thread: what this is, where everything is and what to do. Everything
 * else (the notes, what was said, the files) is in the zip's README, so it isn't repeated here.
 */
export function brief(input: BriefInput): string {
  const { header } = headerOf(input);
  const machine = input.machine ?? "the PC that recorded this";
  const when = [input.machine ? `on ${input.machine}` : null, input.recordedAt ? formatWhen(input.recordedAt) : null]
    .filter(Boolean)
    .join(", ");
  const count = input.notes.length === 1 ? "1 note" : `${input.notes.length} notes`;
  const intro = `Recorded with T3 Annotate${when ? ` ${when}` : ""}: the person pointed at their screen with a laser and talked through ${count}, each something for you to look at or change.`;

  const b = input.bundle;
  const video = attachedVideo(input);
  const steps: string[] = [];
  if (b) {
    const zip = b.path ? `${b.path} on ${machine}` : `the attached ${b.name}`;
    steps.push(`Unzip ${zip} (\`unzip ${b.name}\`, or \`Expand-Archive ${b.name}\` in PowerShell).`);
    steps.push(`Read ${b.folder}/README.md: every note, ${b.path ? "its picture" : "which attached image shows it"}, and what each other file is.`);
  } else {
    steps.push(`Open ${input.dir} on ${machine}: transcript.md has what was said and frames/ a picture for each note.`);
  }
  const check = video ? `the video (${video}, attached)` : b ? "the video (the README says where it is)" : `the video (${input.videoPath})`;
  steps.push(`Work through the notes in order. When one isn't clear from its picture, check ${check} and the other files.`);

  const lines = [header, "", intro, "", ...steps.map((s, i) => `${i + 1}. ${s}`)];
  if (input.test) lines.push("", "TEST ONLY: this was sent to try T3 Annotate. Don't change anything. Say what you would do and what was unclear.");
  return lines.join("\n");
}

/** README.md in the zip: every note in full, the video and what each file is. */
export function bundleReadme(input: BriefInput, bundle: BundleInfo): string {
  const { header, shown } = headerOf(input);
  const notes = input.notes.map((note, i) => {
    const out = [`### ${noteHead(note, i)}`, ""];
    const own = ownWindow(note, shown);
    if (own) out.push(`- Window: ${own}`);
    if (note.input) out.push(`- Pressed: ${note.input}`);
    const files = bundle.files[note.id] ?? {};
    const pictures = [
      input.images[note.id] ? `${input.images[note.id]} in the message` : null,
      files.image ?? null,
      files.frame ? `whole screen ${files.frame}` : null,
    ].filter(Boolean);
    if (pictures.length) out.push(`- Picture: ${pictures.join(", ")}`);
    if (out.length === 2) out.pop();
    return out.join("\n");
  });
  return [
    `# ${header}`,
    "",
    "## Notes",
    "",
    "Each note is what was said and where the laser pointed. Times are from the start of the recording.",
    "",
    notes.length ? notes.join("\n\n") : "(no notes)",
    "",
    "## Video",
    "",
    ...videoLines(input),
    "",
    "## Files",
    "",
    ...contentLines(bundle).filter((l) => !l.startsWith("- README.md")),
    ...(bundle.contents.includes("images/") ? ["", SHEET_LAYOUT] : []),
    "",
  ].join("\n");
}

export function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2));
}

export function removeQuietly(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    // ignore
  }
}
