// Main-process side of the Parakeet worker: load once at startup, then transcribe PCM files.
import { fork, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { MODELS, modelsDir } from "./paths";

export interface RawWord {
  text: string;
  /** Milliseconds from the start of the audio. */
  startMs: number;
  endMs: number;
}

type WorkerMessage =
  | { kind: "loaded"; backend: string; vad: boolean }
  | { kind: "transcribed"; id: number; words: RawWord[] }
  | { kind: "error"; id?: number; error: string };

/**
 * In the installed app the native library is unpacked next to app.asar, but transcribe-cpp
 * resolves its path inside the archive, where it can't be loaded; point it at the real file.
 */
function packagedLibraryEnv(): Record<string, string> {
  if (!app.isPackaged) return {};
  const dll = join(
    process.resourcesPath,
    "app.asar.unpacked",
    "node_modules",
    "@transcribe-cpp",
    `${process.platform}-${process.arch}-cpu-vulkan`,
    process.platform === "win32" ? "transcribe.dll" : "libtranscribe.so",
  );
  return existsSync(dll) ? { TRANSCRIBE_LIBRARY: dll } : {};
}

export class Speech {
  private child: ChildProcess | null = null;
  private loading: Promise<{ backend: string; vad: boolean }> | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve(words: RawWord[]): void; reject(error: Error): void }>();
  backend: string | null = null;

  load(): Promise<{ backend: string; vad: boolean }> {
    if (this.loading) return this.loading;
    const modelPath = join(modelsDir(), MODELS.parakeet.filename);
    const vadPath = join(modelsDir(), MODELS.silero.filename);
    if (!existsSync(modelPath)) {
      return Promise.reject(new Error(`Parakeet model missing: ${modelPath}`));
    }
    const child = fork(join(import.meta.dirname, "speechWorker.js"), [], {
      stdio: ["ignore", "inherit", "pipe", "ipc"],
      env: { ...process.env, ...packagedLibraryEnv() },
    });
    this.child = child;
    child.stderr?.on("data", (d) => console.error("[speech]", String(d).trim()));
    this.loading = new Promise((resolve, reject) => {
      child.on("message", (message: WorkerMessage) => {
        if (message.kind === "loaded") {
          this.backend = message.backend;
          resolve(message);
        } else if (message.kind === "transcribed") {
          this.pending.get(message.id)?.resolve(message.words);
          this.pending.delete(message.id);
        } else if (message.kind === "error") {
          if (message.id === undefined) reject(new Error(message.error));
          else {
            this.pending.get(message.id)?.reject(new Error(message.error));
            this.pending.delete(message.id);
          }
        }
      });
      child.once("exit", (code) => {
        const error = new Error(`The speech worker exited (${code}).`);
        reject(error);
        for (const p of this.pending.values()) p.reject(error);
        this.pending.clear();
        this.child = null;
        this.loading = null;
      });
    });
    child.send({ kind: "load", modelPath, vadPath });
    return this.loading;
  }

  async transcribe(pcmPath: string): Promise<RawWord[]> {
    await this.load();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child!.send({ kind: "transcribe", id, pcmPath });
    });
  }

  dispose(): void {
    this.child?.kill();
    this.child = null;
  }
}
