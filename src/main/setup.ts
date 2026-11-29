// First-run setup, done by the app itself with no terminal: the speech models and ffmpeg are
// found or downloaded (checksum-verified) automatically when T3 Annotate starts.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { app } from "electron";
import type { SetupState } from "../shared/types";
import { MODELS, modelsDir } from "./paths";
import { setFfmpegPaths } from "./recorder";

/**
 * The ffmpeg T3 Annotate downloads when none is installed: Gyan's Windows "essentials" build,
 * which has the Desktop Duplication grabber (ddagrab), NVENC and x264. Pinned with its sha256.
 */
const FFMPEG_DOWNLOAD = {
  url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
  sha256: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
  size: 119_467_219,
};

let state: SetupState = { models: "checking", ffmpeg: "checking" };
let onChange: (s: SetupState) => void = () => {};
let modelsJob: Promise<void> | null = null;
let ffmpegJob: Promise<void> | null = null;

function set(patch: Partial<SetupState>): void {
  state = { ...state, ...patch };
  onChange(state);
}

export const getSetupState = (): SetupState => state;

export function watchSetup(notify: (s: SetupState) => void): void {
  onChange = notify;
}

const modelPath = (m: (typeof MODELS)[keyof typeof MODELS]) => join(modelsDir(), m.filename);
const appBinDir = () => join(app.getPath("userData"), "bin");

/** True when every model file is present at its expected size. */
export function modelsPresent(): boolean {
  return Object.values(MODELS).every((m) => existsSync(modelPath(m)) && statSync(modelPath(m)).size === m.size);
}

/**
 * Where ffmpeg.exe is, without trusting PATH alone: an app started before ffmpeg was installed
 * (winget only updates PATH for new processes) would otherwise never see it.
 */
function findFfmpeg(): string | null {
  const exe = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const local = process.env.LOCALAPPDATA ?? "";
  // Tests of a first run on a PC that has ffmpeg: only look in T3 Annotate's own folder.
  if (process.env.T3ANNOTATE_TEST_FRESH_SETUP === "1") return existsSync(join(appBinDir(), exe)) ? join(appBinDir(), exe) : null;
  const candidates = [
    process.env.T3ANNOTATE_FFMPEG,
    join(appBinDir(), exe),
    ...(process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":").filter(Boolean).map((d) => join(d, exe)),
    join(local, "Microsoft", "WinGet", "Links", exe),
    ...wingetPackageBins(join(local, "Microsoft", "WinGet", "Packages")).map((d) => join(d, exe)),
    "C:\\ffmpeg\\bin\\" + exe,
    join(process.env.ProgramFiles ?? "C:\\Program Files", "ffmpeg", "bin", exe),
    join(process.env.ProgramData ?? "C:\\ProgramData", "chocolatey", "bin", exe),
    join(process.env.USERPROFILE ?? "", "scoop", "shims", exe),
  ];
  return candidates.find((p): p is string => !!p && existsSync(p)) ?? null;
}

/** bin folders of ffmpeg packages installed by winget (e.g. Gyan.FFmpeg_*\ffmpeg-9.1-full_build\bin). */
function wingetPackageBins(packages: string): string[] {
  try {
    return readdirSync(packages)
      .filter((p) => /ffmpeg/i.test(p))
      .flatMap((p) => readdirSync(join(packages, p)).map((inner) => join(packages, p, inner, "bin")));
  } catch {
    return [];
  }
}

function runs(exe: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(exe, ["-hide_banner", "-version"], { stdio: "ignore", windowsHide: true });
    child.once("error", () => resolve(false));
    child.once("exit", (code) => resolve(code === 0));
  });
}

/** Looks for the models and ffmpeg; points the recorder at the ffmpeg it finds. */
export async function checkSetup(): Promise<SetupState> {
  const ffmpeg = findFfmpeg();
  const ok = ffmpeg !== null && (await runs(ffmpeg));
  if (ok) {
    const probe = join(ffmpeg!, "..", process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
    setFfmpegPaths(ffmpeg!, existsSync(probe) ? probe : "ffprobe");
    console.log(`[setup] ffmpeg: ${ffmpeg}`);
  } else console.warn("[setup] ffmpeg not found");
  set({
    models: modelsJob ? "downloading" : modelsPresent() ? "ready" : "missing",
    ffmpeg: ffmpegJob ? "downloading" : ok ? "ready" : "missing",
  });
  return state;
}

/** Checks, then downloads whatever is missing, in parallel. Called at startup and by Retry. */
export async function ensureSetup(onModelsReady: () => void): Promise<SetupState> {
  await checkSetup();
  const jobs: Promise<unknown>[] = [];
  if (state.models === "missing") jobs.push(downloadModels().then(onModelsReady, () => {}));
  if (state.ffmpeg === "missing") jobs.push(downloadFfmpeg().catch(() => {}));
  await Promise.all(jobs);
  return state;
}

/** Streams a URL to a file, reporting bytes, and checks its sha256. */
async function download(url: string, sha256: string, dest: string, onBytes: (n: number) => void): Promise<void> {
  const part = `${dest}.part`;
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const hash = createHash("sha256");
  const body = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
  body.on("data", (chunk: Buffer) => {
    hash.update(chunk);
    onBytes(chunk.length);
  });
  await pipeline(body, createWriteStream(part));
  if (hash.digest("hex") !== sha256) {
    rmSync(part, { force: true });
    throw new Error("The download was damaged (checksum mismatch). Try again.");
  }
  renameSync(part, dest);
}

/** Downloads any missing model, reporting progress, and verifies its sha256. */
export function downloadModels(): Promise<void> {
  modelsJob ??= (async () => {
    const missing = Object.values(MODELS).filter((m) => !(existsSync(modelPath(m)) && statSync(modelPath(m)).size === m.size));
    const total = missing.reduce((n, m) => n + m.size, 0);
    let done = 0;
    set({ models: "downloading", modelProgress: 0, modelError: undefined });
    try {
      for (const m of missing) {
        await download(m.url, m.sha256, modelPath(m), (n) => {
          done += n;
          set({ modelProgress: total ? done / total : 1 });
        });
      }
      set({ models: "ready", modelProgress: 1 });
    } catch (error) {
      set({ models: "missing", modelError: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      modelsJob = null;
    }
  })();
  return modelsJob;
}

/** Downloads ffmpeg and ffprobe into T3 Annotate's own folder (%APPDATA%\t3annotate\bin). */
export function downloadFfmpeg(): Promise<void> {
  ffmpegJob ??= (async () => {
    const work = join(app.getPath("userData"), "ffmpeg-download");
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    let done = 0;
    set({ ffmpeg: "downloading", ffmpegProgress: 0, ffmpegError: undefined });
    try {
      const zip = join(work, "ffmpeg.zip");
      await download(FFMPEG_DOWNLOAD.url, FFMPEG_DOWNLOAD.sha256, zip, (n) => {
        done += n;
        set({ ffmpegProgress: Math.min(1, done / FFMPEG_DOWNLOAD.size) });
      });
      // Windows' own tar.exe (bsdtar) reads zip files.
      const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
      await new Promise<void>((resolve, reject) => {
        const child = spawn(tar, ["-xf", zip, "-C", work], { stdio: "ignore", windowsHide: true });
        child.once("error", reject);
        child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Unpacking ffmpeg failed (${code})`))));
      });
      const bin = readdirSync(work)
        .map((d) => join(work, d, "bin"))
        .find((d) => existsSync(join(d, "ffmpeg.exe")));
      if (!bin) throw new Error("The ffmpeg download had no ffmpeg.exe in it.");
      mkdirSync(appBinDir(), { recursive: true });
      for (const exe of ["ffmpeg.exe", "ffprobe.exe"]) renameSync(join(bin, exe), join(appBinDir(), exe));
      ffmpegJob = null;
      await checkSetup();
    } catch (error) {
      set({ ffmpeg: "missing", ffmpegError: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      ffmpegJob = null;
      rmSync(work, { recursive: true, force: true });
    }
  })();
  return ffmpegJob;
}
