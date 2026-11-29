import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app } from "electron";

/** %APPDATA%\T3Annotate — settings, models, auth and recorded sessions. */
export const dataDir = (): string => app.getPath("userData");
export const modelsDir = (): string => ensure(join(dataDir(), "models"));
export const sessionsDir = (): string => ensure(join(dataDir(), "sessions"));
export const settingsPath = (): string => join(dataDir(), "settings.json");
export const authPath = (): string => join(dataDir(), "t3-auth.json");

/** The T3 Code data directory (T3CODE_HOME), where the running server publishes its address. */
export const t3Home = (): string => process.env.T3CODE_HOME ?? join(homedir(), ".t3");

export const MODELS = {
  // Same files and revisions T3 Code's own speech settings download (apps/server/src/speech).
  parakeet: {
    filename: "parakeet-tdt-0.6b-v3-Q8_0.gguf",
    url: "https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/resolve/85ac09ea12fc4b1112fa76810059364bc6adc9de/parakeet-tdt-0.6b-v3-Q8_0.gguf",
    size: 739_508_576,
    sha256: "5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7",
  },
  silero: {
    filename: "silero-vad-v6.2-F32.gguf",
    url: "https://huggingface.co/handy-computer/silero-vad-v6.2-gguf/resolve/97bbd75179f535e4708bccdf61e9278b8b60dfc7/silero-vad-v6.2-F32.gguf",
    size: 1_241_056,
    sha256: "0d871a800c420fdd5d1b17a3aea4296d1c39608f0ff4a9295eb76457eb1c88e6",
  },
} as const;

function ensure(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}
