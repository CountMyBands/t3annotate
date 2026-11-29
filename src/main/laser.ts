// Runs the low-level mouse hook worker while a walkthrough is recording and turns its
// physical-pixel events into DIP points for the overlays.
import { fork, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { screen } from "electron";
import type { LaserPoint } from "../shared/types";
import type { HookConfig, MouseButton } from "./workers/hookWorker";

export interface HookEvent {
  type: "ready" | "down" | "move" | "up" | "press" | "error";
  button?: MouseButton;
  x: number;
  y: number;
  t: number;
  app?: string | null;
  error?: string;
}

export interface LaserHandlers {
  onDown(point: LaserPoint, app: string | null): void;
  onMove(point: LaserPoint): void;
  onUp(point: LaserPoint): void;
  /** A watched shortcut button was pressed. */
  onPress?(button: MouseButton): void;
}

export class LaserHook {
  private child: ChildProcess | null = null;
  /** Foreground app when the hook started, e.g. "RobloxPlayerBeta.exe". */
  startApp: string | null = null;

  async start(config: HookConfig, handlers: LaserHandlers): Promise<void> {
    this.stop();
    const args = [JSON.stringify({ ...config, allowInjected: process.env.T3ANNOTATE_ALLOW_INJECTED === "1" })];
    const child = fork(join(import.meta.dirname, "hookWorker.js"), args, { stdio: ["ignore", "pipe", "pipe", "ipc"] });
    this.child = child;
    child.stderr?.on("data", (d) => console.error("[hook]", String(d).trim()));
    const ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The mouse hook did not start in time.")), 5000);
      createInterface({ input: child.stdout! }).on("line", (line) => {
        let event: HookEvent;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        if (event.type === "ready") {
          clearTimeout(timer);
          this.startApp = event.app ?? null;
          resolve();
          return;
        }
        if (event.type === "error") {
          clearTimeout(timer);
          reject(new Error(event.error));
          return;
        }
        if (event.type === "press") {
          if (event.button) handlers.onPress?.(event.button);
          return;
        }
        const point = toDip(event);
        if (event.type === "down") handlers.onDown(point, event.app ?? null);
        else if (event.type === "move") handlers.onMove(point);
        else if (event.type === "up") handlers.onUp(point);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        if (this.child === child) this.child = null;
        reject(new Error(`The mouse hook exited (${code}).`));
      });
    });
    await ready;
  }

  stop(): void {
    const child = this.child;
    this.child = null;
    if (child && child.exitCode === null) child.kill();
  }
}

/** The hook reports physical pixels; Electron windows are laid out in DIPs. */
function toDip(event: HookEvent): LaserPoint {
  const dip = process.platform === "win32" ? screen.screenToDipPoint({ x: event.x, y: event.y }) : event;
  return { x: Math.round(dip.x), y: Math.round(dip.y), t: event.t };
}
