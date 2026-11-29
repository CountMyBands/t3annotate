// Mirrors console output into %APPDATA%\T3Annotate\logs\main.log (rotated at 5 MB), so problems on
// other PCs can be diagnosed from a file. Also records crashes that would otherwise vanish.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";

const MAX_BYTES = 5 * 1024 * 1024;

export function installFileLog(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "main.log");
  const write = (level: string, args: unknown[]) => {
    try {
      if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, join(dir, "main.old.log"));
      appendFileSync(file, `${new Date().toISOString()} ${level} ${format(...args)}\n`);
    } catch {
      // logging must never take the app down
    }
  };
  for (const level of ["log", "info", "warn", "error"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      write(level.toUpperCase(), args);
    };
  }
  process.on("uncaughtException", (error) => console.error("[crash] uncaught exception", error));
  process.on("unhandledRejection", (reason) => console.error("[crash] unhandled rejection", reason));
  return file;
}
