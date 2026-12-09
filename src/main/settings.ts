import { readFileSync, writeFileSync } from "node:fs";
import type { ProjectOption, ThreadOption } from "../shared/types";
import { settingsPath } from "./paths";

/** Laser trigger: a mouse button (x1 = Mouse 4, back; x2 = Mouse 5, forward) or a keyboard key. */
export type LaserButton = "x1" | "x2" | "middle" | "right" | "key";

export interface Settings {
  /** Electron accelerator that starts and finishes an annotation. */
  hotkey: string;
  /** Electron accelerator that throws away the annotation being recorded; "" = none. */
  cancelHotkey: string;
  laserButton: LaserButton;
  /** The keyboard key used when laserButton is "key". */
  laserKey: { vk: number; label: string } | null;
  /** "hold": draw while the trigger is held. "toggle": press once to start, again to stop. */
  laserMode: "hold" | "toggle";
  /** How long a laser stroke takes to fade after you let go. */
  laserFadeMs: number;
  laserColor: "red" | "yellow" | "green" | "cyan" | "magenta" | "white";
  laserWidth: "thin" | "medium" | "thick";
  /** Speech with no laser stroke becomes its own note. */
  includeUnpointed: boolean;
  /** Notes say which keys and mouse buttons were pressed (typing is counted, not spelled out). */
  logInput: boolean;
  pillPosition: "bottom" | "top";
  /** Where the pill was dragged: its bottom centre, as fractions of the screen. null = pillPosition. */
  pillAnchor: { x: number; y: number } | null;
  /** Short tones when recording starts and stops. */
  soundCues: boolean;
  /** Recordings older than this are deleted at startup; 0 keeps them forever. */
  keepDays: number;
  framerate: number;
  lastThreadId: string | null;
  /** Threads from the last successful listing, shown when T3 can't be reached. */
  threadCache: ThreadOption[];
  /** Projects from the last successful listing, for "New thread in …" before T3 answers. */
  projectCache: ProjectOption[];
  /** ddagrab output index of the monitor to record (0 = first DXGI output, normally the main one). */
  captureOutput: number;
  /** Word fixes applied to transcripts, e.g. { "row blocks": "Roblox" }. */
  replacements: Record<string, string>;
  /** MCP URLs of other devices' T3 Code, reached through T3 Connect (besides this PC's). */
  t3Servers: string[];
  /**
   * Machines linked to T3 Code on this PC (Settings > Labs > Linked environments), from the last
   * look, with the MCP URL that answered. They sign in through the link, with no browser.
   */
  linkedServers: Array<{ environmentId: string; mcpUrl: string; label: string }>;
  /** Microphone deviceId from the home window; null = Windows default. */
  micDeviceId: string | null;
  micLabel: string | null;
}

const DEFAULTS: Settings = {
  hotkey: "Control+Alt+A",
  cancelHotkey: "",
  laserButton: "x2",
  laserKey: null,
  laserMode: "hold",
  laserFadeMs: 1400,
  laserColor: "red",
  laserWidth: "medium",
  includeUnpointed: true,
  logInput: true,
  pillPosition: "bottom",
  pillAnchor: null,
  soundCues: false,
  keepDays: 0,
  framerate: 30,
  lastThreadId: null,
  threadCache: [],
  projectCache: [],
  captureOutput: 0,
  replacements: { "row blocks": "Roblox", "roblocks": "Roblox", "t three": "T3" },
  micDeviceId: null,
  micLabel: null,
  t3Servers: [],
  linkedServers: [],
};

let cached: Settings | null = null;

export function getSettings(): Settings {
  if (cached) return cached;
  try {
    cached = { ...DEFAULTS, ...JSON.parse(readFileSync(settingsPath(), "utf8")) };
  } catch {
    cached = { ...DEFAULTS };
    saveSettings({});
  }
  return cached!;
}

export function saveSettings(patch: Partial<Settings>): Settings {
  cached = { ...(cached ?? DEFAULTS), ...patch };
  writeFileSync(settingsPath(), JSON.stringify(cached, null, 2));
  return cached;
}
