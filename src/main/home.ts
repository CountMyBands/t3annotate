// The home window (opened from the tray): stats, recent walkthroughs and settings,
// laid out like Superwhisper's main window and styled with T3 Code's components.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BrowserWindow, nativeTheme, screen } from "electron";
import type { SessionSummary } from "../shared/types";
import { sessionsDir } from "./paths";

export function createHomeWindow(opts: {
  preload: string;
  icon?: Electron.NativeImage;
  load: (win: BrowserWindow) => void;
  isQuitting: () => boolean;
}): BrowserWindow {
  nativeTheme.themeSource = "dark";
  const win = new BrowserWindow({
    width: 780,
    height: 620,
    minWidth: 640,
    minHeight: 460,
    show: false,
    title: "T3 Annotate",
    backgroundColor: "#0a0a0a",
    // Frameless with Windows' own caption buttons drawn over the top bar, like T3 Code's desktop app.
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#00000000", symbolColor: "#a1a1aa", height: 40 },
    autoHideMenuBar: true,
    icon: opts.icon,
    webPreferences: { preload: opts.preload, sandbox: true, contextIsolation: true },
  });
  win.on("close", (e) => {
    // Closing hides it back to the tray; T3 Annotate keeps running.
    if (!opts.isQuitting()) {
      e.preventDefault();
      win.hide();
    }
  });
  opts.load(win);
  return win;
}

export function showHome(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const [w, h] = win.getSize() as [number, number];
    win.setPosition(Math.round(area.x + (area.width - w) / 2), Math.round(area.y + (area.height - h) / 2));
  }
  win.show();
  win.focus();
}

const readJson = <T>(path: string): T | null => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
};

interface SessionFile {
  id: string;
  title?: string | null;
  app: string | null;
  startedAt: number;
  video?: { durationMs: number };
  annotations?: Array<{ focus?: { x: number; y: number }; frame?: string }>;
  sentTo?: SessionSummary["sentTo"];
  sends?: SessionSummary["sends"];
}

/** Every finished walkthrough on disk, newest first. */
export function listSessions(): SessionSummary[] {
  const root = sessionsDir();
  const out: SessionSummary[] = [];
  for (const name of readdirSync(root)) {
    const dir = join(root, name);
    const meta = readJson<SessionFile>(join(dir, "session.json"));
    if (!meta) continue;
    const words = readJson<{ words: unknown[] }>(join(dir, "words.json"))?.words.length ?? 0;
    let preview = "";
    try {
      preview =
        readFileSync(join(dir, "transcript.md"), "utf8")
          .split("\n")
          .find((l) => l.startsWith("["))
          ?.replace(/^\[[^\]]*\]\s*/, "") ?? "";
    } catch {
      // no transcript
    }
    const first = meta.annotations?.find((a) => a.frame);
    // Walkthroughs sent before sentTo was recorded still have the brief that went out.
    const sentTo: SessionSummary["sentTo"] =
      meta.sentTo ??
      (existsSync(join(dir, "brief.md")) ? { threadId: "", title: "a T3 thread", via: "cli", at: meta.startedAt } : null);
    const video = ["session.mp4", "screen.mp4"].map((f) => join(dir, f)).find((p) => existsSync(p)) ?? null;
    out.push({
      id: meta.id ?? name,
      title: meta.title ?? null,
      dir,
      startedAt: meta.startedAt,
      durationMs: meta.video?.durationMs ?? 0,
      app: meta.app ?? null,
      notes: meta.annotations?.length ?? 0,
      words,
      preview,
      thumb: first?.frame && existsSync(join(dir, "frames", first.frame)) ? join(dir, "frames", first.frame) : null,
      focus: first?.focus ?? null,
      video,
      sentTo,
      sends: meta.sends ?? (sentTo ? [sentTo] : []),
    });
  }
  return out.sort((a, b) => b.startedAt - a.startedAt);
}
