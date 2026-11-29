// First-run requirements: the speech models (downloaded and checksum-verified) and ffmpeg.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { SetupState } from "../shared/types";
import { MODELS, modelsDir } from "./paths";
import { FFMPEG } from "./recorder";

let state: SetupState = { models: "checking", ffmpeg: "checking" };
let onChange: (s: SetupState) => void = () => {};
let downloading: Promise<void> | null = null;

function set(patch: Partial<SetupState>): void {
  state = { ...state, ...patch };
  onChange(state);
}

export const getSetupState = (): SetupState => state;

export function watchSetup(notify: (s: SetupState) => void): void {
  onChange = notify;
}

const modelPath = (m: (typeof MODELS)[keyof typeof MODELS]) => join(modelsDir(), m.filename);

/** True when every model file is present at its expected size. */
export function modelsPresent(): boolean {
  return Object.values(MODELS).every((m) => existsSync(modelPath(m)) && statSync(modelPath(m)).size === m.size);
}

export async function checkSetup(): Promise<SetupState> {
  set({ models: modelsPresent() ? "ready" : "missing", ffmpeg: (await hasFfmpeg()) ? "ready" : "missing" });
  return state;
}

function hasFfmpeg(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, ["-hide_banner", "-version"], { stdio: "ignore", windowsHide: true });
    child.once("error", () => resolve(false));
    child.once("exit", (code) => resolve(code === 0));
  });
}

/** Downloads any missing model, reporting progress, and verifies its sha256. */
export function downloadModels(): Promise<void> {
  downloading ??= (async () => {
    const missing = Object.values(MODELS).filter((m) => !(existsSync(modelPath(m)) && statSync(modelPath(m)).size === m.size));
    const total = missing.reduce((n, m) => n + m.size, 0);
    let done = 0;
    set({ models: "downloading", modelProgress: 0, modelError: undefined });
    try {
      for (const m of missing) {
        const part = `${modelPath(m)}.part`;
        const res = await fetch(m.url);
        if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${m.filename}`);
        const hash = createHash("sha256");
        const body = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
        body.on("data", (chunk: Buffer) => {
          hash.update(chunk);
          done += chunk.length;
          set({ modelProgress: total ? done / total : 1 });
        });
        await pipeline(body, createWriteStream(part));
        if (hash.digest("hex") !== m.sha256) {
          rmSync(part, { force: true });
          throw new Error(`${m.filename} did not match its checksum. Try again.`);
        }
        renameSync(part, modelPath(m));
      }
      set({ models: "ready", modelProgress: 1 });
    } catch (error) {
      set({ models: "missing", modelError: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      downloading = null;
    }
  })();
  return downloading;
}

/** sha256 of a file, for checking models copied in by hand. */
export async function fileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}
