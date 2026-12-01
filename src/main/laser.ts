// Runs the low-level mouse hook worker while a walkthrough is recording and turns its
// physical-pixel events into DIP points for the overlays.
import { fork, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { screen } from "electron";
import type { InputEvent, LaserPoint, WindowInfo } from "../shared/types";
import type { HookConfig, MouseButton } from "./workers/hookWorker";

export interface HookEvent {
  type: "ready" | "down" | "move" | "up" | "press" | "error" | "key" | "button" | "wheel" | "window";
  button?: MouseButton | "left";
  x: number;
  y: number;
  t: number;
  app?: string | null;
  window?: WindowInfo | null;
  vk?: number;
  edge?: "down" | "up";
  delta?: number;
  error?: string;
}

export interface LaserHandlers {
  onDown(point: LaserPoint, app: string | null, window?: WindowInfo | null): void;
  onMove(point: LaserPoint): void;
  onUp(point: LaserPoint): void;
  /** A watched shortcut button was pressed. */
  onPress?(button: MouseButton): void;
  /** Another key or mouse button went down or up (positions in global DIPs). */
  onInput?(event: InputEvent): void;
  /** The window in front changed. */
  onWindow?(window: WindowInfo | null, t: number): void;
}

export class LaserHook {
  private child: ChildProcess | null = null;
  /** Foreground app when the hook started, e.g. "RobloxPlayerBeta.exe". */
  startApp: string | null = null;
  /** The window in front when the hook started. */
  startWindow: WindowInfo | null = null;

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
          this.startWindow = event.window ?? null;
          resolve();
          return;
        }
        if (event.type === "error") {
          clearTimeout(timer);
          reject(new Error(event.error));
          return;
        }
        if (event.type === "press") {
          if (event.button && event.button !== "left") handlers.onPress?.(event.button);
          return;
        }
        if (event.type === "window") {
          handlers.onWindow?.(event.window ?? null, event.t);
          return;
        }
        if (event.type === "key") {
          if (event.vk !== undefined && event.edge) handlers.onInput?.({ kind: "key", vk: event.vk, edge: event.edge, t: event.t });
          return;
        }
        if (event.type === "button" || event.type === "wheel") {
          const at = toDip(event);
          handlers.onInput?.(
            event.type === "button"
              ? { kind: "button", button: event.button ?? "left", edge: event.edge ?? "down", x: at.x, y: at.y, t: event.t }
              : { kind: "wheel", delta: event.delta ?? 0, x: at.x, y: at.y, t: event.t },
          );
          return;
        }
        const point = toDip(event);
        if (event.type === "down") handlers.onDown(point, event.app ?? null, event.window ?? null);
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
function toDip(event: { x: number; y: number; t: number }): LaserPoint {
  const dip = process.platform === "win32" ? screen.screenToDipPoint({ x: event.x, y: event.y }) : event;
  return { x: Math.round(dip.x), y: Math.round(dip.y), t: event.t };
}
