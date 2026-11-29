// After a walkthrough: audio → words, words × gestures → notes, frames, muxed video, brief.
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Annotation, TimedWord } from "../shared/types";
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

export function transcriptMarkdown(words: TimedWord[], replacements: Record<string, string>): string {
  const lines = sentences(words).map(
    (s) => `[${formatTime(s.startMs)}] ${applyReplacements(joinWords(s.words), replacements)}`,
  );
  return `# Transcript\n\n${lines.join("\n") || "(nothing was said)"}\n`;
}

export interface BriefInput {
  /** Name given in the review card; the header says "Screen annotation" without one. */
  title?: string | null;
  durationMs: number;
  app: string | null;
  notes: Annotation[];
  videoPath: string;
  transcriptPath: string;
  framesDir: string;
  /** Notes whose frame is attached as an image, in attachment order. */
  attached: Annotation[];
  /** When images can't be attached, frames are listed by path instead. */
  inlinePaths: boolean;
  /** Set when the thread is on another device: names the PC that recorded this. */
  recordedOn?: string;
  /** Names the video and transcript were attached under, when they were. */
  attachedFiles?: { video?: string; transcript?: string };
}

export function brief(input: BriefInput): string {
  const name = input.title?.trim() ? `${input.title.trim()} (screen annotation)` : "Screen annotation";
  const header = [name, formatTime(input.durationMs), input.app].filter(Boolean).join(" · ");
  const lines = input.notes.map((note, i) => {
    const said = note.text.trim() ? `"${note.text.trim()}"` : "(nothing said)";
    const how = note.laser ? `(laser, ${note.where})` : "(no laser)";
    let image = "";
    const idx = input.attached.indexOf(note);
    if (note.frame) {
      const path = join(input.framesDir, note.frame);
      image = input.inlinePaths ? ` → ${path}` : idx >= 0 ? ` → image ${idx + 1}` : ` → ${path}`;
    }
    return `${i + 1}. [${formatTime(note.startMs)}–${formatTime(note.endMs)}] ${said}  ${how}${image}`;
  });
  return [
    header,
    ...(lines.length ? lines : ["(no notes)"]),
    ...fileLines(input),
  ].join("\n");
}

function fileLines(input: BriefInput): string[] {
  const { video, transcript } = input.attachedFiles ?? {};
  // Files left behind on another PC are named with that PC, so nobody looks for them here.
  const where = input.recordedOn ? ` (on ${input.recordedOn}, the PC that recorded this)` : "";
  return [
    video ? `Video: attached (${video})` : `Video${where}: ${input.videoPath}`,
    transcript ? `Full transcript: attached (${transcript})` : `Full transcript${where}: ${input.transcriptPath}`,
  ];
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
