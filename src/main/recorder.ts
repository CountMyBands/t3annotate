// Screen recording with ffmpeg's Desktop Duplication grabber (ddagrab).
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";

export interface RecordingResult {
  path: string;
  /** Date.now() of the video's first frame, estimated as stop time − duration. */
  startedAt: number;
  durationMs: number;
  width: number;
  height: number;
  log: string;
}

let ffmpegExe = process.env.T3ANNOTATE_FFMPEG ?? "ffmpeg";
let ffprobeExe = process.env.T3ANNOTATE_FFPROBE ?? "ffprobe";

/** Set by setup.ts to the ffmpeg it found or downloaded. */
export function setFfmpegPaths(ffmpeg: string, ffprobe: string): void {
  ffmpegExe = ffmpeg;
  ffprobeExe = ffprobe;
}
export const ffmpegPath = () => ffmpegExe;
export const ffprobePath = () => ffprobeExe;

export class ScreenRecorder {
  private child: ChildProcess | null = null;
  private spawnedAt = 0;
  private log = "";
  private outPath = "";
  private exited: Promise<number | null> = Promise.resolve(null);

  start(outPath: string, opts: { outputIdx: number; framerate: number; encoder?: string }): void {
    this.outPath = outPath;
    this.log = "";
    const encoder = opts.encoder ?? "h264_nvenc";
    const encode =
      encoder === "h264_nvenc"
        ? ["-c:v", "h264_nvenc", "-preset", "p4", "-tune", "ll", "-rc", "vbr", "-cq", "30", "-g", "60"]
        : ["-vf", "hwdownload,format=bgra", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p"];
    const args = [
      "-hide_banner",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `ddagrab=output_idx=${opts.outputIdx}:framerate=${opts.framerate}:draw_mouse=1`,
      ...encode,
      // No +faststart: it rewrites the whole file when recording stops, and the copy that's sent
      // (with the mic audio) is written with it anyway.
      outPath,
    ];
    this.spawnedAt = Date.now();
    const child = spawn(ffmpegPath(), args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
    this.child = child;
    child.stderr?.on("data", (d) => {
      this.log = (this.log + String(d)).slice(-20_000);
    });
    this.exited = new Promise((resolve) => {
      child.once("exit", (code) => resolve(code));
      child.once("error", (error) => {
        this.log += `\n${String(error)}`;
        resolve(-1);
      });
    });
  }

  /** True when ffmpeg died on its own, e.g. the encoder is unavailable. */
  get failedEarly(): boolean {
    return this.child !== null && this.child.exitCode !== null;
  }

  get stderr(): string {
    return this.log;
  }

  async stop(): Promise<RecordingResult> {
    const child = this.child;
    if (!child) throw new Error("Not recording.");
    const stoppedAt = Date.now();
    if (child.exitCode === null) {
      child.stdin?.write("q");
      child.stdin?.end();
    }
    const timer = setTimeout(() => child.kill(), 10_000);
    const code = await this.exited;
    clearTimeout(timer);
    this.child = null;
    if (!existsSync(this.outPath)) throw new Error(`ffmpeg wrote no video (exit ${code}).\n${this.log.slice(-1500)}`);
    const info = await probe(this.outPath);
    const startedAt = Math.max(this.spawnedAt, stoppedAt - info.durationMs);
    return { path: this.outPath, startedAt, durationMs: info.durationMs, width: info.width, height: info.height, log: this.log };
  }

  kill(): void {
    this.child?.kill();
    this.child = null;
  }
}

export async function probe(path: string): Promise<{ durationMs: number; width: number; height: number }> {
  const out = await run(ffprobePath(), [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height:format=duration",
    "-of",
    "json",
    path,
  ]);
  const json = JSON.parse(out) as { streams?: Array<{ width: number; height: number }>; format?: { duration?: string } };
  return {
    durationMs: Math.round(Number(json.format?.duration ?? 0) * 1000),
    width: json.streams?.[0]?.width ?? 0,
    height: json.streams?.[0]?.height ?? 0,
  };
}

/** Runs a tool to completion and returns stdout; rejects with stderr on failure. */
export function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (err += String(d)));
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-1500)}`)),
    );
  });
}
