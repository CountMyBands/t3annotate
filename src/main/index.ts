// T3 Annotate main process: tray, global hotkey, overlay + pill windows, and the walkthrough
// state machine (record → transcribe → review → send).
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, type WriteStream } from "node:fs";
import { createServer } from "node:http";
import { hostname } from "node:os";
import { basename, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  net,
  protocol,
  screen,
  session as electronSession,
  shell,
  Tray,
  type Display,
} from "electron";
import type {
  Annotation,
  HomeSettings,
  LaserPoint,
  Overview,
  MicStartRequest,
  PillState,
  ReviewSession,
  SendRequest,
  SendResult,
  ThreadListResult,
  ThreadOption,
  TimedWord,
  Box,
  InputEvent,
  WindowInfo,
} from "../shared/types";
import { buildAnnotations, type GestureSpan } from "./annotate";
import { makeBundle, prepareVideo, removeVideoCopies, type PreparedVideo } from "./bundle";
import { describeInput, inputLogMarkdown, inputSpans, type RawInput } from "./inputLog";
import { browserBarsBox, isBrowser, mostCommonBy } from "./windows";
import { createHomeWindow, listSessions, showHome } from "./home";
import { appIcon, trayIcon } from "./icon";
import { checkForUpdates, downloadUpdate, getUpdateState, installUpdate, startUpdater } from "./updater";
import { installFileLog } from "./log";
import { downloadModels, ensureSetup, getSetupState, modelsPresent, watchSetup } from "./setup";
import { LaserHook, type LaserHandlers } from "./laser";
import { mouseShortcutButton, shortcutLabel, triggerLabel } from "../shared/labels";
import { dataDir, sessionsDir } from "./paths";
import {
  audioToPcm,
  brief,
  buildSheets,
  bundleReadme,
  extractFrames,
  muxAudio,
  pcmStats,
  removeQuietly,
  transcriptMarkdown,
  writeJson,
  type BriefInput,
  type VideoInfo,
} from "./pipeline";
import { ScreenRecorder } from "./recorder";
import { getSettings, saveSettings, type Settings } from "./settings";
import { Speech, type RawWord } from "./speech";
import {
  allowedIconPaths,
  checkT3ServerUrl,
  createPairingCode,
  listLinkedEnvironments,
  localMcpUrl,
  localT3Present,
  MAX_FILE_BYTES,
  sendViaCli,
  T3,
  UnauthorizedError,
  type PairingCode,
  type Upload,
  type Uploaded,
} from "./t3";

const TEST = process.env.T3ANNOTATE_TEST === "1";
const TEST_AUDIO = process.env.T3ANNOTATE_TEST_AUDIO;
/** Screenshots/tests only: let screen capture see the pill. */
const PILL_VISIBLE_TO_CAPTURE = process.env.T3ANNOTATE_PILL_CAPTURABLE === "1";

// Like T3 Code ("T3 Code" on screen, a lowercase slug on disk): the name people see has a
// space, the data folder is %APPDATA%/t3annotate.
// An explicit --user-data-dir (clean test profiles) still wins.
if (!app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", join(app.getPath("appData"), "t3annotate"));
if (!app.requestSingleInstanceLock()) app.exit(0);
const logFile = installFileLog(join(app.getPath("userData"), "logs"));
app.setAppUserModelId("dev.t3annotate");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "t3annotate",
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true },
  },
]);

const speech = new Speech();
/** One client per T3 server: this PC's, and each device added through T3 Connect. */
const t3Clients = new Map<string, T3>();
function t3For(mcpUrl: string): T3 {
  const linkedId = getSettings().linkedServers.find((l) => l.mcpUrl === mcpUrl)?.environmentId;
  let client = t3Clients.get(mcpUrl);
  if (!client || client.linkedEnvironmentId !== linkedId) t3Clients.set(mcpUrl, (client = new T3(mcpUrl, linkedId)));
  return client;
}
/**
 * Every T3 server T3 Annotate knows: this PC's (when T3 Code runs here), machines linked to it in
 * T3 Code, then devices added by hand.
 */
function t3Servers(): T3[] {
  const settings = getSettings();
  const remote = settings.t3Servers;
  const linked = settings.linkedServers.map((l) => l.mcpUrl);
  const local = localT3Present() || (remote.length === 0 && linked.length === 0) ? [localMcpUrl()] : [];
  const servers = [...new Set([...local, ...linked, ...remote])].map(t3For);
  // One machine can be both linked and added by hand (or reached at two addresses): keep the first.
  return servers.filter((s, i) => servers.findIndex((o) => o.origin === s.origin) === i);
}
const signedInServers = () => t3Servers().filter((s) => s.signedIn);
const localServer = (): T3 | undefined => t3Servers().find((s) => s.isLocal);

let linkedLookedAt = 0;
let linkedLooking: Promise<void> | null = null;
/** Linked machines are looked up again after this long. */
const LINKED_FRESH_MS = 60_000;

/**
 * Learns which machines are linked to T3 Code on this PC (`t3 environment list`) and which of each
 * one's addresses answers, and saves them, so their threads list and they sign in through the link.
 */
function refreshLinkedServers(force = false): Promise<void> {
  if (!localT3Present()) return Promise.resolve();
  if (!force && Date.now() - linkedLookedAt < LINKED_FRESH_MS) return Promise.resolve();
  linkedLooking ??= (async () => {
    try {
      const envs = await listLinkedEnvironments();
      const before = getSettings().linkedServers;
      const found = await Promise.all(
        envs.map(async (env) => {
          // Keep the address that answered last time while it still does; else the first that does.
          const known = before.find((b) => b.environmentId === env.environmentId)?.mcpUrl;
          const candidates = [...new Set([...(known ? [known] : []), ...env.urls.map((u) => `${u.replace(/\/+$/, "")}/mcp`)])];
          for (const url of candidates) {
            const ok = await checkT3ServerUrl(url).catch(() => null);
            if (ok) return { environmentId: env.environmentId, mcpUrl: ok, label: env.label };
          }
          // Not answering now: keep what worked before, so its threads still show from the cache.
          return known ? { environmentId: env.environmentId, mcpUrl: known, label: env.label } : null;
        }),
      );
      const linkedServers = found.filter((l): l is NonNullable<typeof l> => l !== null);
      if (JSON.stringify(linkedServers) !== JSON.stringify(before)) {
        saveSettings({ linkedServers });
        notifyHome();
        // A machine was linked or unlinked: list again so its threads come (or go) without waiting.
        // (After any listing already under way, which started without the change.)
        void Promise.resolve(listing)
          .catch(() => {})
          .then(() => listThreads(true))
          .then(notifyHome, () => {});
      }
      linkedLookedAt = Date.now();
    } catch (error) {
      console.warn(`[t3] couldn't list linked machines: ${errorText(error)}`);
      linkedLookedAt = Date.now();
    }
  })().finally(() => {
    linkedLooking = null;
  });
  return linkedLooking;
}

const autoSignIns = new Map<string, Promise<boolean>>();
const autoSignInFailures = new Map<string, { at: number; message: string }>();
/** After a failed try (T3 Code not running, say), wait this long before trying again on its own. */
const AUTO_SIGN_IN_RETRY_MS = 30_000;

/**
 * Signs in on its own, with no browser, whenever a server that can isn't signed in (first run, or
 * the 30-day sign-in ran out): T3 Code on this PC, and machines linked to it. True when signed in.
 */
function ensureSignedIn(server: T3 | undefined): Promise<boolean> {
  if (!server) return Promise.resolve(false);
  if (server.signedIn) return Promise.resolve(true);
  if (!server.signsInSilently) return Promise.resolve(false);
  const failed = autoSignInFailures.get(server.origin);
  if (failed && Date.now() - failed.at < AUTO_SIGN_IN_RETRY_MS) return Promise.resolve(false);
  let running = autoSignIns.get(server.origin);
  if (!running) {
    running = server
      .signInSilently()
      .then(
        () => {
          console.log(`[t3] signed in to ${serverLabel(server)}`);
          autoSignInFailures.delete(server.origin);
          updateTray();
          notifyHome();
          return true;
        },
        (error) => {
          autoSignInFailures.set(server.origin, { at: Date.now(), message: errorText(error) });
          console.warn(`[t3] automatic sign-in to ${serverLabel(server)} failed: ${errorText(error)}`);
          return false;
        },
      )
      .finally(() => autoSignIns.delete(server.origin));
    autoSignIns.set(server.origin, running);
  }
  return running;
}

/** This PC's server and every linked machine, signed in where they aren't. */
async function ensureSignIns(): Promise<void> {
  // Looking up linked machines takes a second or two (the t3 command), so listings never wait for
  // it: they use the machines found last time, and a change found here lists again.
  void refreshLinkedServers();
  await Promise.all(t3Servers().filter((s) => s.signsInSilently).map(ensureSignedIn));
}
const anySignedIn = () => signedInServers().length > 0;
/** The server a thread lives on (threads from older caches have no server: this PC's). */
const serverOf = (url: string | undefined): T3 => t3For(url || localMcpUrl());
/** Name of a server for people: its T3 environment name, "This PC", or its host. */
const serverLabel = (s: T3): string =>
  s.isLocal
    ? "This PC"
    : (s.label ?? getSettings().linkedServers.find((l) => l.mcpUrl === s.mcpUrl)?.label ?? new URL(s.mcpUrl).host);
const laser = new LaserHook();
/** Always-on hook for shortcuts bound to a mouse button (globalShortcut only takes keys). */
const buttonWatcher = new LaserHook();

let tray: Tray | null = null;
let pill: BrowserWindow | null = null;
let home: BrowserWindow | null = null;
let speechStatus: Overview["speech"] = {
  status: "loading",
  backend: null,
  error: null,
  model: "Parakeet TDT 0.6B v3",
  vad: false,
};
const overlays = new Map<number, BrowserWindow>();
let pillState: PillState = { phase: "hidden" };

// ── Windows ────────────────────────────────────────────────────────────────────────────

function rendererUrl(view: string, extra: Record<string, string> = {}): { url?: string; file?: string; query: Record<string, string> } {
  const query = { view, ...extra };
  if (process.env.ELECTRON_RENDERER_URL) {
    return { url: `${process.env.ELECTRON_RENDERER_URL}?${new URLSearchParams(query)}`, query };
  }
  return { file: join(import.meta.dirname, "../renderer/index.html"), query };
}

function load(win: BrowserWindow, view: string, extra?: Record<string, string>): void {
  const target = rendererUrl(view, extra);
  if (target.url) void win.loadURL(target.url);
  else void win.loadFile(target.file!, { query: target.query });
}

const webPreferences = () => ({
  preload: join(import.meta.dirname, "../preload/index.cjs"),
  sandbox: true,
  contextIsolation: true,
  backgroundThrottling: false,
});

function createOverlay(display: Display): BrowserWindow {
  const { x, y, width, height } = display.bounds;
  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    webPreferences: webPreferences(),
  });
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, "screen-saver");
  win.setBounds(display.bounds);
  load(win, "overlay", { display: String(display.id) });
  return win;
}

function rebuildOverlays(): void {
  for (const win of overlays.values()) win.destroy();
  overlays.clear();
  for (const display of screen.getAllDisplays()) overlays.set(display.id, createOverlay(display));
}

function showOverlays(show: boolean): void {
  for (const [id, win] of overlays) {
    if (win.isDestroyed()) continue;
    if (show) {
      const display = screen.getAllDisplays().find((d) => d.id === id);
      if (display) win.setBounds(display.bounds);
      const s = getSettings();
      win.webContents.send("overlay:style", { fadeMs: s.laserFadeMs, color: s.laserColor, width: s.laserWidth });
      win.showInactive();
      win.setAlwaysOnTop(true, "screen-saver");
    } else win.hide();
  }
}

let pillSize = { width: 320, height: 64 };
let pillDisplay: Display | null = null;

function createPill(): BrowserWindow {
  const win = new BrowserWindow({
    width: pillSize.width,
    height: pillSize.height,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    title: "T3 Annotate",
    webPreferences: webPreferences(),
  });
  win.setAlwaysOnTop(true, "screen-saver", 1);
  // Superwhisper-style: the pill is on screen for you, but kept out of the recording (setPill
  // lifts this outside recording so screenshot tools can capture the review card).
  if (!PILL_VISIBLE_TO_CAPTURE) win.setContentProtection(true);
  load(win, "pill");
  win.on("close", (e) => {
    if (!quitting) e.preventDefault();
  });
  return win;
}

/** Transparent room kept beside the review card for the thread picker (see Pill.tsx). */
const PICKER_ROOM = 340;
const SHADOW_PAD = 14;
/** True when that room is below the card (the card is near the top of the screen). */
let pickerRoomBelow = false;

function placePill(): void {
  if (!pill || pill.isDestroyed() || pillDrag) return;
  const display = pillDisplay ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  const width = Math.min(pillSize.width, area.width - 16);
  const height = Math.min(pillSize.height, area.height - 16);
  const anchor = getSettings().pillAnchor;
  const review = pillState.phase === "review";
  let x = area.x + (area.width - width) / 2;
  let y: number;
  let roomBelow: boolean;
  if (anchor) {
    // Dragged: the card keeps its bottom centre where it was left. The picker's room goes
    // above the card, or below it when above would be off the top of the screen.
    const bottom = area.y + anchor.y * area.height;
    roomBelow = review && bottom - height < area.y;
    const shift = roomBelow ? PICKER_ROOM - SHADOW_PAD : 0;
    const room = review ? PICKER_ROOM - SHADOW_PAD : 0;
    x = clamp(area.x + anchor.x * area.width - width / 2, area.x, area.x + area.width - width);
    y = roomBelow
      ? clamp(bottom - height + shift, area.y, area.y + area.height - height + room)
      : clamp(bottom - height, area.y - room, area.y + area.height - height);
  } else {
    // Top placement mirrors the bottom one: the card sits at the edge, the picker room inside.
    const top = getSettings().pillPosition === "top";
    roomBelow = review && top;
    y = top ? area.y + 12 : area.y + area.height - height - 12;
  }
  if (roomBelow !== pickerRoomBelow) {
    pickerRoomBelow = roomBelow;
    pill.webContents.send("pill:layout", { roomBelow });
  }
  pill.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
}

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max));

/** Tests drag with a stand-in cursor instead of moving the real one. */
let testCursor: Electron.Point | null = null;
const cursorPoint = (): Electron.Point => testCursor ?? screen.getCursorScreenPoint();

/** A drag of the pill or review card in progress: where the cursor and window started. */
let pillDrag: { cursor: Electron.Point; bounds: Electron.Rectangle; timer: NodeJS.Timeout } | null = null;

function startPillDrag(): void {
  if (!pill || pill.isDestroyed() || pillDrag) return;
  const cursor = cursorPoint();
  const bounds = pill.getBounds();
  // Follow the cursor from here (its DIP position), not from renderer events, which stop at the edge.
  const timer = setInterval(() => {
    if (!pill || pill.isDestroyed()) return endPillDrag();
    const now = cursorPoint();
    pill.setBounds({ ...bounds, x: bounds.x + now.x - cursor.x, y: bounds.y + now.y - cursor.y });
  }, 8);
  pillDrag = { cursor, bounds, timer };
}

function endPillDrag(): void {
  if (!pillDrag) return;
  clearInterval(pillDrag.timer);
  pillDrag = null;
  if (!pill || pill.isDestroyed()) return;
  const b = pill.getBounds();
  // The card's bottom centre, measured as if the picker room were above it.
  const bottomCentre = { x: b.x + b.width / 2, y: b.y + b.height - (pickerRoomBelow ? PICKER_ROOM - SHADOW_PAD : 0) };
  const display = screen.getDisplayNearestPoint({ x: Math.round(bottomCentre.x), y: Math.round(b.y + b.height - 20) });
  const area = display.workArea;
  pillDisplay = display;
  saveSettings({
    pillAnchor: {
      x: clamp((bottomCentre.x - area.x) / area.width, 0, 1),
      y: clamp((bottomCentre.y - area.y) / area.height, 0, 1),
    },
  });
  placePill(); // pull it back on screen if it was dropped half off
}

function setPill(state: PillState): void {
  pillState = state;
  // First, so hiding the pill (a cancelled recording) puts the tray back too.
  updateTray();
  if (!pill || pill.isDestroyed()) return;
  pill.webContents.send("pill:state", state);
  if (state.phase === "hidden") {
    pill.hide();
    pill.setFocusable(false);
    return;
  }
  const interactive = state.phase === "review" || state.phase === "error";
  pill.setFocusable(interactive);
  // Kept out of screen capture only while recording (so it is not in the video); otherwise
  // screenshot tools such as ShareX can see it.
  const capturing = state.phase === "recording" || state.phase === "transcribing";
  pill.setContentProtection(capturing && !PILL_VISIBLE_TO_CAPTURE);
  // Review turns this on and off as the mouse crosses the card (see pill:mouse).
  if (state.phase !== "review") pill.setIgnoreMouseEvents(false);
  placePill();
  if (!pill.isVisible()) pill.showInactive();
  pill.setAlwaysOnTop(true, "screen-saver", 1);
  if (interactive && process.env.T3ANNOTATE_TEST_NO_FOCUS !== "1") {
    pill.focus();
    pill.moveTop();
  }
}

// ── Walkthrough session ────────────────────────────────────────────────────────────────

interface Stroke {
  displayId: number;
  points: LaserPoint[];
  app: string | null;
  /** The window the stroke started over. */
  window?: WindowInfo | null;
}

interface Live {
  id: string;
  dir: string;
  startedAt: number;
  recorder: ScreenRecorder;
  strokes: Stroke[];
  current: Stroke | null;
  /** Keys and mouse buttons pressed while recording (when "logInput" is on). */
  inputs: InputEvent[];
  /** The window in front, each time it changed. */
  windows: Array<{ t: number; window: WindowInfo | null }>;
  micStartedAt: number | null;
  micError: string | null;
  audio: WriteStream;
  audioBytes: number;
  micStopped: Promise<void>;
  resolveMicStopped: () => void;
  micStartedWait: Promise<void>;
  resolveMicStarted: () => void;
  hintTimer?: NodeJS.Timeout;
}

interface Finished {
  id: string;
  dir: string;
  app: string | null;
  window: { app: string | null; title: string | null } | null;
  startedAt: number;
  durationMs: number;
  videoPath: string;
  muxed: Promise<string>;
  /** Each note's image, made after the review card opens. */
  sheets: Promise<void>;
  /** The video as it's uploaded (parts, or a smaller copy), made once and reused. */
  prepare: () => Promise<PreparedVideo | null>;
  /** Removes those copies when they won't be sent (once they're made, if they're being made). */
  dropCopies: () => void;
  annotations: Annotation[];
}

let live: Live | null = null;
/** The running session's laser callbacks; tests feed synthetic points through them too. */
let laserHandlers: LaserHandlers | null = null;
let finished: Finished | null = null;
let busy = false;

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};

async function toggle(): Promise<void> {
  if (busy) return;
  if (live) return stopWalkthrough();
  if (pillState.phase === "review" || pillState.phase === "error") {
    pill?.focus();
    return;
  }
  return startWalkthrough();
}

async function startWalkthrough(): Promise<void> {
  const setup = getSetupState();
  if (setup.models !== "ready" || setup.ffmpeg === "missing") {
    // Missing speech model or ffmpeg: the home window shows how to fix it.
    openHome();
    return;
  }
  busy = true;
  try {
    const settings = getSettings();
    const id = stamp();
    const dir = join(sessionsDir(), id);
    mkdirSync(dir, { recursive: true });
    finished = null;
    pillDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    let resolveMicStopped!: () => void;
    let resolveMicStarted!: () => void;
    const session: Live = {
      id,
      dir,
      startedAt: Date.now(),
      recorder: new ScreenRecorder(),
      strokes: [],
      current: null,
      inputs: [],
      windows: [],
      micStartedAt: null,
      micError: null,
      audio: createWriteStream(join(dir, "audio.webm")),
      audioBytes: 0,
      micStopped: new Promise((r) => (resolveMicStopped = r)),
      resolveMicStopped: () => resolveMicStopped(),
      micStartedWait: new Promise((r) => (resolveMicStarted = r)),
      resolveMicStarted: () => resolveMicStarted(),
    };
    live = session;
    showOverlays(true);
    pillSize = { width: 340, height: 64 };
    if (settings.soundCues) pill?.webContents.send("pill:cue", "start");
    // List threads while recording, so the review card has them (and a warm connection) at once.
    if (anySignedIn() || localServer()) void listThreads(true).catch(() => {});
    setPill({
      phase: "recording",
      startedAt: session.startedAt,
      laserHint: laserHint(settings),
      finishKeys: settings.hotkey,
    });

    session.recorder.start(join(dir, "screen.mp4"), { outputIdx: settings.captureOutput, framerate: settings.framerate });
    const mic: MicStartRequest = TEST_AUDIO ? { testAudioUrl: fileUrl(TEST_AUDIO) } : { deviceId: settings.micDeviceId };
    pill?.webContents.send("mic:start", mic);

    laserHandlers = {
        onDown: (point, appName, window) => {
          if (live !== session) return;
          const display = screen.getDisplayNearestPoint(point);
          session.current = { displayId: display.id, points: [point], app: appName, window: window ?? null };
          sendLaser(display, "down", point);
        },
        onInput: (event) => {
          if (live === session) session.inputs.push(event);
        },
        onWindow: (window, t) => {
          if (live === session) session.windows.push({ t, window });
        },
        onMove: (point) => {
          const stroke = session.current;
          if (live !== session || !stroke) return;
          stroke.points.push(point);
          const display = screen.getAllDisplays().find((d) => d.id === stroke.displayId);
          if (display) sendLaser(display, "move", point);
        },
        onUp: (point) => {
          const stroke = session.current;
          if (live !== session || !stroke) return;
          stroke.points.push(point);
          session.current = null;
          session.strokes.push(stroke);
          const display = screen.getAllDisplays().find((d) => d.id === stroke.displayId);
          if (display) sendLaser(display, "up", point);
          maybeHintLockedCursor(session, stroke);
        },
      };
    await laser
      .start(
        {
          trigger: settings.laserButton === "key" && !settings.laserKey ? "x1" : settings.laserButton,
          vk: settings.laserKey?.vk,
          mode: settings.laserMode,
          logInput: settings.logInput,
          watchWindows: true,
        },
        laserHandlers,
      )
      .then(() => {
        session.windows.unshift({ t: session.startedAt, window: laser.startWindow });
      })
      .catch((error) => {
        console.error(error);
        if (live === session) setRecordingHint(session, "Laser unavailable: the mouse hook did not start.");
      });

    // NVENC can be missing (other GPUs, some RDP setups); fall back to software x264.
    setTimeout(() => {
      if (live === session && session.recorder.failedEarly) {
        console.error("[ffmpeg] nvenc failed, retrying with libx264\n", session.recorder.stderr.slice(-800));
        session.recorder = new ScreenRecorder();
        session.recorder.start(join(dir, "screen.mp4"), {
          outputIdx: settings.captureOutput,
          framerate: settings.framerate,
          encoder: "libx264",
        });
      }
    }, 1500);
  } finally {
    busy = false;
  }
}

function sendLaser(display: Display, type: "down" | "move" | "up", point: LaserPoint): void {
  const win = overlays.get(display.id);
  if (!win || win.isDestroyed()) return;
  win.webContents.send("laser", { type, x: point.x - display.bounds.x, y: point.y - display.bounds.y, t: point.t });
}

function setRecordingHint(session: Live, hint: string, ms = 6000): void {
  if (pillState.phase !== "recording" || live !== session) return;
  setPill({ ...pillState, hint });
  clearTimeout(session.hintTimer);
  session.hintTimer = setTimeout(() => {
    if (pillState.phase === "recording" && live === session) setPill({ ...pillState, hint: undefined });
  }, ms);
}

/** Some apps pin the cursor (games in first person, mouse-look), so a held laser can't move. */
function maybeHintLockedCursor(session: Live, stroke: Stroke): void {
  const first = stroke.points[0]!;
  const last = stroke.points.at(-1)!;
  if (last.t - first.t < 700) return;
  const xs = stroke.points.map((p) => p.x);
  const ys = stroke.points.map((p) => p.y);
  const spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (spread < 12) {
    setRecordingHint(session, "The cursor is locked. Unlock it in the app (mouse-look, first person) to point.");
  }
}

/** What the recording pill says about pointing, e.g. "Hold side button to point". */
function laserHint(s: Settings): string {
  const name = triggerLabel(s);
  return s.laserMode === "toggle" ? `Tap ${name} to point` : `Hold ${name} to point`;
}

/** Throws away the annotation being recorded (cancel shortcut). */
async function cancelWalkthrough(): Promise<void> {
  const session = live;
  if (!session || busy) return;
  live = null;
  lastAudio = session;
  clearTimeout(session.hintTimer);
  laser.stop();
  pill?.webContents.send("mic:stop");
  await Promise.race([session.micStopped, new Promise((r) => setTimeout(r, 3000))]);
  lastAudio = null;
  session.recorder.kill();
  await new Promise<void>((r) => session.audio.end(r));
  showOverlays(false);
  setPill({ phase: "hidden" });
  if (getSettings().soundCues) pill?.webContents.send("pill:cue", "stop");
  setTimeout(() => rmSync(session.dir, { recursive: true, force: true }), 1000);
}

/** Deletes recordings older than the keep setting. */
function cleanOldRecordings(): void {
  const days = getSettings().keepDays;
  if (!days) return;
  const cutoff = Date.now() - days * 86_400_000;
  for (const s of listSessions()) {
    if (s.startedAt && s.startedAt < cutoff) rmSync(s.dir, { recursive: true, force: true });
  }
}

async function stopWalkthrough(): Promise<void> {
  const session = live;
  if (!session) return;
  busy = true;
  live = null;
  lastAudio = session;
  clearTimeout(session.hintTimer);
  if (session.current) session.strokes.push(session.current);
  session.current = null;
  laser.stop();
  if (getSettings().soundCues) pill?.webContents.send("pill:cue", "stop");
  pillSize = { width: 340, height: 64 };
  setPill({ phase: "transcribing", detail: "Finishing recording…" });
  const t0 = Date.now();
  const step = (name: string) => console.log(`[stop] ${name} +${Date.now() - t0} ms`);
  try {
    pill?.webContents.send("mic:stop");
    const micTimeout = new Promise<void>((r) => setTimeout(r, 5000));
    const audioPath = join(session.dir, "audio.webm");
    // The speech is transcribed while ffmpeg finishes the video: only the words' times need it.
    const heard = Promise.race([session.micStopped, micTimeout])
      .then(() => {
        step("mic stopped");
        if (lastAudio === session) lastAudio = null;
        return new Promise<void>((r) => session.audio.end(r));
      })
      .then(async (): Promise<{ raw: RawWord[]; warning?: string }> => {
        if (session.micError || session.audioBytes === 0 || session.micStartedAt === null) {
          return { raw: [], warning: `No microphone audio was recorded${session.micError ? `: ${session.micError}` : "."}` };
        }
        if (pillState.phase === "transcribing") setPill({ phase: "transcribing", detail: "Transcribing…" });
        const pcmPath = join(session.dir, "audio.pcm");
        await audioToPcm(audioPath, pcmPath);
        step("audio decoded");
        const stats = pcmStats(readFileSync(pcmPath));
        const raw = await speech.transcribe(pcmPath);
        step(`transcribed ${raw.length} words`);
        removeQuietly(pcmPath);
        return stats.peak < 0.01
          ? { raw, warning: "The microphone was silent. Check the input device in Windows sound settings." }
          : { raw };
      });
    heard.catch(() => {}); // awaited below; this only stops an early failure counting as unhandled
    const video = await session.recorder.stop();
    step("recording stopped");
    setTimeout(() => showOverlays(false), getSettings().laserFadeMs + 200);
    const { raw, warning } = await heard;

    const settings = getSettings();
    const micAt = session.micStartedAt;
    const offset = (micAt ?? video.startedAt) - video.startedAt;
    const words: TimedWord[] = raw.map((w) => ({
      text: w.text,
      startMs: Math.round(w.startMs + offset),
      endMs: Math.round(w.endMs + offset),
    }));

    // The recorded display: where most of the pointing was, else the one the pill is on.
    const displays = screen.getAllDisplays();
    const displayOf = (id: number | null | undefined) =>
      displays.find((d) => d.id === id) ?? pillDisplay ?? screen.getPrimaryDisplay();
    const recorded = displayOf(mostCommon(session.strokes.map((s) => s.displayId)));
    const physical = (d: Display) => ({
      width: Math.round(d.bounds.width * d.scaleFactor),
      height: Math.round(d.bounds.height * d.scaleFactor),
    });
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

    const strokes = session.strokes.filter((s) => s.points.length > 0);
    const gestures: GestureSpan[] = strokes.map((s) => {
      const display = displayOf(s.displayId);
      const b = display.bounds;
      const xs = s.points.map((p) => clamp01((p.x - b.x) / b.width));
      const ys = s.points.map((p) => clamp01((p.y - b.y) / b.height));
      const window = s.window ? { app: s.window.app, title: s.window.title } : s.app ? { app: s.app, title: null } : undefined;
      return {
        startMs: s.points[0]!.t - video.startedAt,
        endMs: s.points.at(-1)!.t - video.startedAt,
        cx: xs.reduce((a, v) => a + v, 0) / xs.length,
        cy: ys.reduce((a, v) => a + v, 0) / ys.length,
        box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
        screen: physical(display),
        ...(window ? { window } : {}),
      };
    });

    setPill({ phase: "transcribing", detail: "Grabbing frames…" });
    const built = buildAnnotations(words, gestures, {
      durationMs: video.durationMs,
      replacements: settings.replacements,
    });
    const annotations = settings.includeUnpointed ? built : built.filter((n) => n.laser);

    // Which window each note is about: the one under the laser, else the one in front then.
    const frontAt = (ms: number): WindowInfo | null => {
      const t = video.startedAt + ms;
      let w = session.windows[0]?.window ?? laser.startWindow;
      for (const e of session.windows) {
        if (e.t <= t) w = e.window;
        else break;
      }
      return w;
    };
    const strokeAt = (ms: number) => strokes.find((s) => s.points[0]!.t - video.startedAt === ms);
    const windowFor = new Map<string, WindowInfo | null>();
    for (const note of annotations) {
      const first = note.marks?.[0];
      const w = (first ? strokeAt(first.startMs)?.window : null) ?? frontAt(note.frameMs);
      windowFor.set(note.id, w ?? null);
      if (w && !note.window) note.window = { app: w.app, title: w.title };
    }
    const front = laser.startWindow;
    const mainWindow =
      mostCommonBy(annotations.map((n) => n.window), (w) => `${w.app}|${w.title}`) ??
      (front ? { app: front.app, title: front.title } : null);
    const appName = mainWindow?.app ?? mostCommon(session.strokes.map((s) => s.app)) ?? laser.startApp;

    // What was pressed during each note (and up to 3 s before it, since people talk after acting).
    const spans = inputSpans(
      session.inputs.map((e) => ({ ...e, ms: e.t - video.startedAt })),
      {
        endMs: video.durationMs,
        hotkeys: [settings.hotkey, settings.cancelHotkey],
        toPx: (x, y) => {
          const d = screen.getDisplayNearestPoint({ x, y });
          return { x: Math.round((x - d.bounds.x) * d.scaleFactor), y: Math.round((y - d.bounds.y) * d.scaleFactor) };
        },
      },
    );
    let previousEnd = -Infinity;
    for (const note of annotations) {
      note.input = describeInput(spans, Math.max(note.startMs - 3000, previousEnd), note.endMs) ?? undefined;
      previousEnd = note.endMs;
    }
    if (settings.logInput) writeFileSync(join(session.dir, "input.md"), inputLogMarkdown(spans));

    await extractFrames(video.path, session.dir, annotations);
    step("frames extracted");

    writeJson(join(session.dir, "laser.json"), {
      videoStartedAt: video.startedAt,
      displays: displays.map((d) => ({ id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor })),
      strokes: session.strokes,
      windows: session.windows,
    });
    writeJson(join(session.dir, "words.json"), { audioStartedAt: micAt, videoStartedAt: video.startedAt, words });
    const transcript = transcriptMarkdown(words, settings.replacements);
    writeFileSync(join(session.dir, "transcript.md"), transcript);
    const writeSession = () =>
      writeJson(join(session.dir, "session.json"), {
        id: session.id,
        app: appName,
        window: mainWindow,
        machine: hostname(),
        startedAt: session.startedAt,
        video,
        micStartedAt: micAt,
        annotations,
      });
    writeSession();

    // A browser's tabs and address bar (sign-in codes, other tabs) are blurred in what's sent.
    const blurFor = (note: Annotation): Box | null => {
      const w = windowFor.get(note.id);
      if (!w?.rect || !isBrowser(w.app) || process.platform !== "win32") return null;
      const dip = screen.screenToDipRect(null, w.rect);
      if (screen.getDisplayMatching(dip).id !== recorded.id) return null;
      return browserBarsBox(dip, recorded.bounds);
    };
    // Each note's image is made while the review card is open; sending waits for it.
    const sheets = buildSheets(video.path, session.dir, annotations, {
      width: video.width || physical(recorded).width,
      height: video.height || physical(recorded).height,
      durationMs: video.durationMs,
      blurFor,
    })
      .then(() => step("note images made"))
      .catch((error) => console.error("[sheets]", error))
      .then(writeSession);

    const sessionMp4 = join(session.dir, "session.mp4");
    const muxed =
      micAt !== null && session.audioBytes > 0
        ? muxAudio(video.path, audioPath, sessionMp4, micAt - video.startedAt)
            .then(() => {
              step("audio added to the video");
              return sessionMp4;
            })
            .catch((error) => {
              console.error("[mux]", error);
              return video.path;
            })
        : Promise.resolve(video.path);
    // The note images are made from the silent video, so it goes once they're done.
    void Promise.all([muxed, sheets]).then(([path]) => path === sessionMp4 && removeQuietly(video.path));
    // The video is cut into parts T3 takes (or made smaller) now, so sending doesn't wait for it.
    let preparing: Promise<PreparedVideo | null> | null = null;
    const prepare = () =>
      (preparing ??= muxed.then((path) =>
        prepareVideo(path, session.dir, video.durationMs, MAX_FILE_BYTES, VIDEO_SLOTS).then((prepared) => {
          step("video ready to upload");
          return prepared;
        }),
      ));
    if (anySignedIn()) void prepare();
    const dropCopies = () => void preparing?.then(() => removeVideoCopies(session.dir, removeQuietly), () => {});

    finished = {
      id: session.id,
      dir: session.dir,
      app: appName,
      window: mainWindow,
      startedAt: session.startedAt,
      durationMs: video.durationMs,
      videoPath: sessionMp4,
      muxed,
      sheets,
      prepare,
      dropCopies,
      annotations,
    };
    const review: ReviewSession = {
      id: session.id,
      dir: session.dir,
      durationMs: video.durationMs,
      app: appName,
      annotations,
      empty: annotations.length === 0,
      warning,
    };
    pillSize = { width: 640, height: 520 };
    setPill({ phase: "review", session: review });
    notifyHome();
  } catch (error) {
    console.error(error);
    pillSize = { width: 420, height: 160 };
    setPill({ phase: "error", message: error instanceof Error ? error.message : String(error) });
  } finally {
    busy = false;
  }
}

function mostCommon<T>(values: Array<T | null | undefined>): T | null {
  const counts = new Map<T, number>();
  for (const v of values) if (v != null) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: T | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
}

// ── T3 ─────────────────────────────────────────────────────────────────────────────────

/** The last listing, shown at once while a fresh one loads (empty projects before any listing). */
function cachedThreads(): ThreadListResult {
  const settings = getSettings();
  const signedIn = anySignedIn();
  return {
    threads: settings.threadCache,
    projects: signedIn ? settings.projectCache : [],
    via: signedIn ? "mcp" : "cli",
    signedIn,
    lastThreadId: settings.lastThreadId,
  };
}

let listing: Promise<ThreadListResult> | null = null;
let listed: { at: number; result: ThreadListResult } | null = null;
/** A listing this recent is reused instead of asking T3 again. */
const LIST_FRESH_MS = 10_000;

/**
 * Threads from every signed-in T3 server, newest first. Calls that arrive together share one
 * listing, and one finished in the last few seconds is reused (`fresh` skips that reuse).
 */
function listThreads(fresh = false): Promise<ThreadListResult> {
  if (!fresh && listed && Date.now() - listed.at < LIST_FRESH_MS) {
    return Promise.resolve({ ...listed.result, lastThreadId: getSettings().lastThreadId });
  }
  const t0 = Date.now();
  listing ??= fetchThreads()
    .then((result) => {
      console.log(`[t3] listed ${result.threads.length} threads in ${Date.now() - t0} ms`);
      if (!result.error) listed = { at: Date.now(), result };
      return result;
    })
    .finally(() => {
      listing = null;
    });
  return listing;
}

async function fetchThreads(): Promise<ThreadListResult> {
  await ensureSignIns();
  const settings = getSettings();
  const servers = signedInServers();
  if (servers.length === 0) {
    return { threads: settings.threadCache, via: "cli", signedIn: false, lastThreadId: settings.lastThreadId };
  }
  const took: string[] = [];
  const results = await Promise.allSettled(
    servers.map(async (server) => {
      const t0 = Date.now();
      try {
        return await server.listThreads();
      } finally {
        took.push(`${serverLabel(server)} ${Date.now() - t0} ms`);
      }
    }),
  );
  console.log(`[t3] per machine: ${took.join(", ")}`);
  // A sign-in ran out (this PC's or a linked machine's): sign in again on its own, list once more.
  await Promise.all(
    servers.map(async (s, i) => {
      const r = results[i]!;
      if (s.signsInSilently && r.status === "rejected" && r.reason instanceof UnauthorizedError && (await ensureSignedIn(s))) {
        [results[i]] = await Promise.allSettled([s.listThreads()]);
      }
    }),
  );
  const threads = results.flatMap((r, i) =>
    r.status === "fulfilled" ? r.value.threads.map((t) => ({ ...t, serverLabel: serverLabel(servers[i]!) })) : [],
  );
  const projects = results.flatMap((r, i) =>
    r.status === "fulfilled" ? r.value.projects.map((p) => ({ ...p, serverLabel: serverLabel(servers[i]!) })) : [],
  );
  const failed = [
    ...results.flatMap((r, i) => (r.status === "rejected" ? [`${serverLabel(servers[i]!)}: ${errorText(r.reason)}`] : [])),
    // Linked machines that couldn't sign in say why (linked with less than Full access, say).
    ...t3Servers().flatMap((s) => {
      const f = !s.signedIn && s.isLinked ? autoSignInFailures.get(s.origin) : undefined;
      return f ? [`${serverLabel(s)}: ${f.message}`] : [];
    }),
  ];
  threads.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
  if (threads.length === 0 && failed.length) {
    return { threads: settings.threadCache, via: "cli", signedIn: anySignedIn(), lastThreadId: settings.lastThreadId, error: failed.join("; ") };
  }
  saveSettings({ threadCache: threads, projectCache: projects });
  return {
    threads,
    projects,
    via: "mcp",
    signedIn: true,
    lastThreadId: settings.lastThreadId,
    error: failed.length ? failed.join("; ") : undefined,
  };
}

interface Deliverable {
  id: string;
  dir: string;
  app: string | null;
  window?: { app: string | null; title: string | null } | null;
  startedAt?: number;
  durationMs: number;
  videoPath: string;
  title: string | null;
}

/** Where an annotation goes: a thread, or a new thread made in a project when it is sent. */
interface Target {
  threadId: string;
  threadTitle: string;
  serverUrl?: string;
  newThreadProjectId?: string;
}

/** T3 takes this many attachments per message. */
const MAX_ATTACHMENTS = 8;
/** At most this many video parts (50 MB each) go with one message; longer videos are made smaller. */
const MAX_VIDEO_PARTS = 3;
/** The note images are in the zip, so the video can have every slot but the zip's. */
const VIDEO_SLOTS = Math.min(MAX_VIDEO_PARTS, MAX_ATTACHMENTS - 1);

/**
 * Sends a walkthrough's notes to a T3 thread. Signed in, the message has the video (in parts of
 * up to 50 MB when it's long) and a zip with everything else: the note images, transcript, keys
 * and clicks, full frames and the notes in full. Without a sign-in the text goes through the t3
 * command line and names the files' paths on this PC.
 *
 * `notes` can still be on its way (their images are being made): the video uploads meanwhile.
 * `video` is the video already cut into parts; without it, it's done here.
 */
async function deliver(
  session: Deliverable,
  target: Target,
  notesReady: Annotation[] | Promise<Annotation[]>,
  video?: Promise<PreparedVideo | null>,
): Promise<SendResult> {
  const t0 = Date.now();
  const step = (name: string) => console.log(`[send] ${name} +${Date.now() - t0} ms`);
  const server = serverOf(target.serverUrl);
  type Extra = Pick<BriefInput, "video" | "videoTooBig">;
  const baseFor = (notes: Annotation[]) => ({
    title: session.title,
    durationMs: session.durationMs,
    app: session.app,
    window: session.window ?? null,
    machine: hostname(),
    recordedAt: session.startedAt,
    notes,
    sheets: notes.some((n) => n.sheet),
    dir: session.dir,
    videoPath: session.videoPath,
  });
  // The README in the zip says where the video is in the message, so it's written per send.
  const bundleFor = (notes: Annotation[], extra: Extra) =>
    makeBundle({
      id: session.id,
      dir: session.dir,
      notes,
      readme: (info) => bundleReadme({ ...baseFor(notes), ...extra, bundle: info }, info),
    });

  if (server.signsInSilently) await ensureSignedIn(server);
  if (server.signedIn) {
    try {
      const prepared = await (video ?? prepareVideo(session.videoPath, session.dir, session.durationMs, MAX_FILE_BYTES, VIDEO_SLOTS));
      step("video ready");
      const parts = prepared?.parts ?? [];
      const videos: Upload[] = parts.map((p, i) => ({
        path: p.path,
        name: parts.length === 1 ? `annotation-${session.id}.mp4` : `annotation-${session.id}-video-${i + 1}.mp4`,
        type: "file",
        mimeType: "video/mp4",
      }));
      // The video goes up while the note images are still being made.
      const videoUploads = server.upload(videos).then((uploaded) => {
        step(`video uploaded (${videos.length} part${videos.length === 1 ? "" : "s"})`);
        return uploaded;
      });
      videoUploads.catch(() => {}); // awaited below; this only stops a failure counting as unhandled
      const extra: Extra = {
        video: prepared
          ? { kind: prepared.kind, parts: parts.map((p, i) => ({ name: videos[i]!.name, startMs: p.startMs, endMs: p.endMs })) }
          : null,
        videoTooBig: !prepared && existsSync(session.videoPath),
      };
      const notes = await notesReady;
      step("note images ready");
      const bundle = await bundleFor(notes, extra);
      const sendable = bundle && bundle.size <= MAX_FILE_BYTES ? bundle : null;
      const zip: Upload[] = sendable
        ? [{ path: sendable.path, name: sendable.info.name, type: "file", mimeType: "application/zip" }]
        : [];
      const info = bundle ? (sendable ? bundle.info : { ...bundle.info, path: bundle.path }) : null;
      const message = brief({ ...baseFor(notes), ...extra, bundle: info });
      const attachments: Uploaded[] = [...(await videoUploads), ...(await server.upload(zip))];
      step("everything uploaded");
      let sentTo = target;
      if (target.newThreadProjectId) {
        const threadId = await server.newThread(
          target.newThreadProjectId,
          session.title,
          message,
          attachments,
          `t3annotate-${session.id}-${target.newThreadProjectId}`,
        );
        sentTo = { ...target, threadId, newThreadProjectId: undefined };
      } else {
        await server.sendWithFiles(target.threadId, message, attachments);
      }
      step("sent");
      saveSettings({ lastThreadId: sentTo.threadId });
      writeFileSync(join(session.dir, "brief.md"), message);
      // The zip and video copies are made again for each send.
      if (sendable) removeQuietly(sendable.path);
      removeVideoCopies(session.dir, removeQuietly);
      markSent(session.dir, sentTo, notes, "mcp", session.title);
      if (target.newThreadProjectId) void listThreads(true).then(notifyHome, () => {}); // learn its title
      return { ok: true, via: "mcp", threadId: sentTo.threadId };
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) return { ok: false, error: errorText(error) };
      // Expired sign-in: fall through to the text-only CLI.
    }
  }
  if (target.newThreadProjectId) {
    return { ok: false, error: `Sign in to ${serverLabel(server)} (Settings > Connect) to make a new thread.` };
  }
  // Without a sign-in, the t3 command line can only reach this PC's server.
  if (!server.isLocal) {
    return { ok: false, error: `Sign in to ${serverLabel(server)} (Settings > Connect) to send there.` };
  }
  // Text only: the zip stays on this PC with the video.
  const notes = await notesReady;
  const extra: Extra = { video: null };
  const bundle = await bundleFor(notes, extra);
  const message = brief({ ...baseFor(notes), ...extra, bundle: bundle ? { ...bundle.info, path: bundle.path } : null });
  // Parts made ahead for an upload aren't needed.
  void video?.then(() => removeVideoCopies(session.dir, removeQuietly), () => {});
  try {
    await sendViaCli(target.threadId, message);
    saveSettings({ lastThreadId: target.threadId });
    writeFileSync(join(session.dir, "brief.md"), message);
    markSent(session.dir, target, notes, "cli", session.title);
    return { ok: true, via: "cli", threadId: target.threadId };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

async function send(session: Finished, request: SendRequest): Promise<SendResult> {
  const videoPath = await session.muxed;
  // The review card has the notes as they were when it opened; their images are made meanwhile.
  const notes = session.sheets.then(() => {
    const made = new Map(session.annotations.map((n) => [n.id, n]));
    return request.annotations.map((n) => ({ ...n, sheet: made.get(n.id)?.sheet ?? n.sheet }));
  });
  return deliver({ ...session, videoPath, title: request.title }, request, notes, session.prepare());
}

/**
 * Sending happens behind the small pill: the card closes at once, says when it's sent, and opens
 * again as it was (with the error) if it couldn't be.
 */
function startSend(request: SendRequest): SendResult {
  const session = finished;
  if (!session || session.id !== request.sessionId) return { ok: false, error: "This annotation is no longer open." };
  const review = pillState.phase === "review" && pillState.session.id === session.id ? pillState.session : null;
  const sending: PillState = { phase: "sending", thread: request.thread };
  pillSize = { width: 360, height: 64 };
  setPill(sending);
  const t0 = Date.now();
  void send(session, request)
    .catch((error): SendResult => ({ ok: false, error: errorText(error) }))
    .then((result) => {
      console.log(`[send] ${result.ok ? "done" : `failed: ${result.error}`} in ${Date.now() - t0} ms`);
      const stillShowing = pillState === sending;
      if (result.ok) {
        const thread = request.newThreadProjectId
          ? {
              ...request.thread,
              id: result.threadId ?? request.thread.id,
              title: `New thread in ${request.thread.projectTitle}`,
              newThread: false,
            }
          : request.thread;
        if (stillShowing) showSent(thread);
        notifyHome();
        return;
      }
      const error = result.error ?? "Sending failed.";
      if (stillShowing && review && finished === session) {
        pillSize = { width: 640, height: 520 };
        setPill({
          phase: "review",
          session: { ...review, retry: { thread: request.thread, title: request.title, annotations: request.annotations, error } },
        });
      } else {
        // Something else has the pill now (a new recording): say so from the tray instead.
        if (stillShowing) setPill({ phase: "hidden" });
        session.dropCopies();
        tray?.displayBalloon?.({ title: "T3 Annotate couldn't send", content: `${error} It's in History to send again.` });
      }
    });
  return { ok: true };
}

function showSent(thread: ThreadOption): void {
  pillSize = { width: 360, height: 64 };
  setPill({ phase: "sent", thread });
  setTimeout(() => {
    if (pillState.phase === "sent") setPill({ phase: "hidden" });
  }, 2600);
}

/** Sends an earlier walkthrough again, from History, with the notes as they were last sent. */
async function resend(dir: string, target: Target): Promise<SendResult> {
  if (!normalize(dir).startsWith(normalize(sessionsDir()))) return { ok: false, error: "Not a T3 Annotate recording." };
  let meta: {
    id?: string;
    title?: string | null;
    app?: string | null;
    window?: { app: string | null; title: string | null } | null;
    startedAt?: number;
    video?: { durationMs?: number };
    annotations?: Annotation[];
  };
  try {
    meta = JSON.parse(readFileSync(join(dir, "session.json"), "utf8"));
  } catch {
    return { ok: false, error: "This annotation's files are missing." };
  }
  const videoPath = ["session.mp4", "screen.mp4"].map((f) => join(dir, f)).find((f) => existsSync(f)) ?? join(dir, "session.mp4");
  return deliver(
    {
      id: meta.id ?? basename(dir),
      dir,
      app: meta.app ?? null,
      window: meta.window ?? null,
      startedAt: meta.startedAt,
      durationMs: meta.video?.durationMs ?? 0,
      videoPath,
      title: meta.title ?? null,
    },
    target,
    meta.annotations ?? [],
  );
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Remembers every thread a walkthrough went to, for History. */
function markSent(
  dir: string,
  target: { threadId: string; threadTitle: string; serverUrl?: string },
  notes: Annotation[],
  via: "mcp" | "cli",
  title: string | null,
): void {
  try {
    const path = join(dir, "session.json");
    const meta = JSON.parse(readFileSync(path, "utf8"));
    const sent = { threadId: target.threadId, title: target.threadTitle, via, at: Date.now(), serverUrl: target.serverUrl };
    meta.sends = [...(meta.sends ?? (meta.sentTo ? [meta.sentTo] : [])), sent];
    meta.sentTo = sent;
    meta.annotations = notes;
    if (title) meta.title = title;
    writeFileSync(path, JSON.stringify(meta, null, 2));
  } catch (error) {
    console.error("[send] could not update session.json", error);
  }
  notifyHome();
}

/**
 * Signs in to T3 Code. T3's approval page asks for a one-time code when the browser isn't signed
 * in to T3, so T3 Annotate makes one, copies it to the clipboard and shows it until sign-in ends.
 */
async function signInToT3(mcpUrl?: string): Promise<void> {
  const server = mcpUrl ? t3For(mcpUrl) : (t3Servers().find((s) => s.isLocal) ?? t3Servers()[0]!);
  const show = (code: PairingCode | null) => {
    if (code) clipboard.writeText(code.code);
    for (const win of [home, pill]) if (win && !win.isDestroyed()) win.webContents.send("t3:pairingCode", code);
  };
  try {
    await server.signIn(show);
  } finally {
    show(null);
    updateTray();
    notifyHome();
  }
}

// ── Home window ────────────────────────────────────────────────────────────────────────

function homeSettings(s: Settings): HomeSettings {
  return {
    hotkey: s.hotkey,
    cancelHotkey: s.cancelHotkey,
    laserButton: s.laserButton,
    laserKey: s.laserKey,
    laserMode: s.laserMode,
    laserFadeMs: s.laserFadeMs,
    laserColor: s.laserColor,
    laserWidth: s.laserWidth,
    includeUnpointed: s.includeUnpointed,
    logInput: s.logInput,
    pillPosition: s.pillPosition,
    pillAnchor: s.pillAnchor,
    soundCues: s.soundCues,
    keepDays: s.keepDays,
    framerate: s.framerate,
    captureOutput: s.captureOutput,
    replacements: s.replacements,
    micDeviceId: s.micDeviceId,
    micLabel: s.micLabel,
  };
}

function overview(): Overview {
  const sessions = listSessions();
  const sent = sessions.filter((x) => x.sentTo);
  return {
    version: app.getVersion(),
    stats: {
      walkthroughs: sessions.length,
      notesSent: sent.reduce((n, x) => n + x.notes, 0),
      words: sessions.reduce((n, x) => n + x.words, 0),
      minutes: Math.round(sessions.reduce((n, x) => n + x.durationMs, 0) / 60_000),
    },
    sessions,
    settings: homeSettings(getSettings()),
    t3: {
      signedIn: anySignedIn(),
      servers: t3Servers().map((s) => ({
        mcpUrl: s.mcpUrl,
        label: serverLabel(s),
        local: s.isLocal,
        linked: s.isLinked,
        signedIn: s.signedIn,
        signedInAt: s.signedInAt,
      })),
    },
    speech: speechStatus,
    displays: screen.getAllDisplays().map((d, index) => ({
      index,
      label: `Display ${index + 1} · ${Math.round(d.size.width * d.scaleFactor)}×${Math.round(d.size.height * d.scaleFactor)}${
        d.id === screen.getPrimaryDisplay().id ? " (main)" : ""
      }`,
    })),
    startWithWindows: app.getLoginItemSettings(loginItem()).openAtLogin,
    recordingsDir: sessionsDir(),
  };
}

function notifyHome(): void {
  if (home && !home.isDestroyed() && home.isVisible()) home.webContents.send("home:changed");
}

function openHome(): void {
  if (!home || home.isDestroyed()) {
    home = createHomeWindow({
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      icon: appIcon(),
      load: (win) => load(win, "home"),
      isQuitting: () => quitting,
    });
    home.once("ready-to-show", () => showHome(home!));
    return;
  }
  showHome(home);
  notifyHome();
}

const registered: Record<"start" | "cancel", string | null> = { start: null, cancel: null };

/**
 * Swaps one global shortcut ("start" starts/finishes, "cancel" throws the recording away).
 * Throws and keeps the old one if the new one is taken. An empty accelerator turns it off.
 */
function applyHotkey(next: string, which: "start" | "cancel" = "start"): void {
  if (next === registered[which]) return;
  const other = registered[which === "start" ? "cancel" : "start"];
  if (next && next === other) throw new Error("That shortcut is already used by the other T3 Annotate shortcut.");
  const action = which === "start" ? () => void toggle() : () => void cancelWalkthrough();
  const nextButton = mouseShortcutButton(next);
  const s = getSettings();
  if (nextButton && s.laserButton === nextButton) {
    throw new Error(`${shortcutLabel(next)} is the laser trigger. Pick another button or change the laser trigger.`);
  }
  const previous = registered[which];
  if (previous && !mouseShortcutButton(previous)) globalShortcut.unregister(previous);
  if (!next) {
    registered[which] = null;
    void restartButtonWatcher();
    return;
  }
  if (nextButton) {
    registered[which] = next;
    void restartButtonWatcher();
    return;
  }
  let ok = false;
  try {
    ok = globalShortcut.register(next, action);
  } catch {
    ok = false;
  }
  if (!ok) {
    if (previous && !mouseShortcutButton(previous)) globalShortcut.register(previous, action);
    throw new Error(`${next.replace("Control", "Ctrl")} is taken by another app or is not a valid shortcut.`);
  }
  registered[which] = next;
  void restartButtonWatcher();
}

/** Runs the mouse-button shortcut hook only while some shortcut uses a mouse button. */
async function restartButtonWatcher(): Promise<void> {
  const start = mouseShortcutButton(registered.start ?? "");
  const cancel = mouseShortcutButton(registered.cancel ?? "");
  buttonWatcher.stop();
  const watch = [start, cancel].filter((b): b is NonNullable<typeof b> => b !== null);
  if (watch.length === 0) return;
  await buttonWatcher
    .start(
      { trigger: "none", mode: "hold", watch },
      {
        onDown() {},
        onMove() {},
        onUp() {},
        onPress(button) {
          if (button === start) void toggle();
          else if (button === cancel) void cancelWalkthrough();
        },
      },
    )
    .catch((error) => console.error("[shortcuts] mouse shortcut hook failed", error));
}

const insideData = (path: string) => normalize(path).startsWith(normalize(dataDir()));

// ── IPC ────────────────────────────────────────────────────────────────────────────────

function fileUrl(path: string): string {
  return `t3annotate://file/${encodeURIComponent(path)}`;
}

function wireIpc(): void {
  ipcMain.on("pill:resize", (_e, width: number, height: number) => {
    const w = Math.ceil(width);
    const h = Math.ceil(height);
    if (w === pillSize.width && h === pillSize.height) return;
    pillSize = { width: w, height: h };
    placePill();
  });
  ipcMain.handle("pill:getState", () => pillState);
  ipcMain.handle("pill:getLayout", () => ({ roomBelow: pickerRoomBelow }));
  ipcMain.on("pill:dragStart", () => startPillDrag());
  ipcMain.on("pill:dragEnd", () => endPillDrag());
  // The recording pill's own Stop and cancel buttons.
  ipcMain.on("pill:finish", () => {
    if (live) void toggle();
  });
  ipcMain.on("pill:cancel", () => void cancelWalkthrough());
  ipcMain.on("pill:mouse", (_e, overCard: boolean) => {
    if (!pill || pill.isDestroyed()) return;
    if (overCard) pill.setIgnoreMouseEvents(false);
    else pill.setIgnoreMouseEvents(true, { forward: true });
  });
  ipcMain.on("mic:started", (_e, t: number) => {
    if (!live) return;
    live.micStartedAt = t;
    live.resolveMicStarted();
  });
  ipcMain.on("mic:chunk", (_e, chunk: ArrayBuffer) => {
    const target = live ?? lastAudio;
    if (!target) return;
    const buf = Buffer.from(chunk);
    target.audioBytes += buf.length;
    target.audio.write(buf);
  });
  ipcMain.on("mic:stopped", () => (lastAudio ?? live)?.resolveMicStopped());
  ipcMain.on("mic:error", (_e, message: string) => {
    const target = live ?? lastAudio;
    if (target) target.micError = message;
    target?.resolveMicStarted();
    if (live) setRecordingHint(live, `Microphone: ${message}`, 8000);
  });
  ipcMain.handle("threads:cached", () => cachedThreads());
  ipcMain.handle("threads:list", () => listThreads());
  ipcMain.handle("t3:signIn", async () => {
    await signInToT3();
    return listThreads(true);
  });
  ipcMain.handle("session:send", (_e, request: SendRequest) => startSend(request));
  ipcMain.on("session:discard", (_e, deleteFiles: boolean) => {
    const dir = finished?.dir;
    finished?.dropCopies();
    finished = null;
    setPill({ phase: "hidden" });
    setTimeout(notifyHome, 700);
    if (deleteFiles && dir && normalize(dir).startsWith(normalize(sessionsDir()))) {
      setTimeout(() => rmSync(dir, { recursive: true, force: true }), 500);
    }
  });
  ipcMain.handle("home:overview", () => overview());
  ipcMain.handle("update:get", () => getUpdateState());
  ipcMain.handle("setup:get", () => getSetupState());
  ipcMain.handle("setup:recheck", () => ensureSetup(loadSpeech));
  // The renderer's clipboard API needs a permission T3 Annotate doesn't grant; write it from here.
  ipcMain.handle("clipboard:write", (_e, text: string) => clipboard.writeText(String(text)));
  ipcMain.handle("setup:downloadModels", async () => {
    await downloadModels();
    loadSpeech();
    return getSetupState();
  });
  ipcMain.on("home:openLogs", () => void shell.openPath(logFile));
  ipcMain.handle("update:check", () => checkForUpdates());
  ipcMain.handle("update:download", () => downloadUpdate());
  ipcMain.on("update:install", () => {
    quitting = true;
    installUpdate();
  });
  ipcMain.handle("home:updateSettings", (_e, patch: Partial<HomeSettings>) => {
    const laserButton = patch.laserButton;
    if (laserButton && laserButton !== "key") {
      for (const which of ["start", "cancel"] as const) {
        if (mouseShortcutButton(registered[which] ?? "") === laserButton) {
          throw new Error("That mouse button is already a shortcut. Pick another laser trigger or change the shortcut.");
        }
      }
    }
    // Picking top or bottom again puts a dragged pill back in its standard place.
    if (patch.pillPosition) patch = { ...patch, pillAnchor: null };
    if (patch.hotkey) applyHotkey(patch.hotkey, "start");
    if (patch.cancelHotkey !== undefined) applyHotkey(patch.cancelHotkey, "cancel");
    saveSettings(patch);
    updateTray();
    return overview();
  });
  ipcMain.handle("home:setStartWithWindows", (_e, on: boolean) => {
    app.setLoginItemSettings({ ...loginItem(), openAtLogin: on });
    updateTray();
    return overview();
  });
  ipcMain.handle("home:signIn", async (_e, mcpUrl?: string) => {
    await signInToT3(mcpUrl);
    void listThreads(true).catch(() => {}); // refresh the thread cache for the review card
    return overview();
  });
  // Which T3 Code server to use: "" for this PC, or another device's MCP URL (T3 Connect).
  // Another device's T3 Code, through T3 Connect: its MCP URL from T3's "Use T3 Code in another app".
  ipcMain.handle("home:addT3Server", async (_e, input: string) => {
    const url = await checkT3ServerUrl(input);
    const servers = getSettings().t3Servers;
    if (!servers.includes(url) && url !== localMcpUrl()) saveSettings({ t3Servers: [...servers, url] });
    return overview();
  });
  ipcMain.handle("home:removeT3Server", (_e, url: string) => {
    t3For(url).signOut();
    t3Clients.delete(url);
    const settings = getSettings();
    saveSettings({
      t3Servers: settings.t3Servers.filter((u) => u !== url),
      threadCache: settings.threadCache.filter((t) => t.serverUrl !== url),
      projectCache: settings.projectCache.filter((p) => p.serverUrl !== url),
    });
    listed = null;
    updateTray();
    return overview();
  });
  ipcMain.handle("home:signOut", (_e, mcpUrl?: string) => {
    if (mcpUrl) t3For(mcpUrl).signOut();
    else for (const server of t3Servers()) server.signOut();
    listed = null;
    updateTray();
    return overview();
  });
  ipcMain.on("home:startWalkthrough", () => {
    home?.hide();
    setTimeout(() => void toggle(), 250);
  });
  ipcMain.on("home:openPath", (_e, path: string) => {
    if (insideData(path)) void shell.openPath(path);
  });
  ipcMain.handle(
    "home:resend",
    (_e, dir: string, threadId: string, threadTitle: string, serverUrl?: string, newThreadProjectId?: string) =>
      resend(dir, { threadId, threadTitle, serverUrl, newThreadProjectId }),
  );
  ipcMain.handle("home:deleteSession", (_e, dir: string) => {
    if (normalize(dir).startsWith(normalize(sessionsDir())) && normalize(dir) !== normalize(sessionsDir())) {
      rmSync(dir, { recursive: true, force: true });
    }
    return overview();
  });
  ipcMain.on("session:openFolder", (_e, dir: string) => {
    if (normalize(dir).startsWith(normalize(sessionsDir()))) void shell.openPath(dir);
  });
}

// The recorder flushes its last chunk after "mic:stop", when `live` is already cleared.
let lastAudio: Live | null = null;

// ── Tray ───────────────────────────────────────────────────────────────────────────────

const hotkeyLabel = () => shortcutLabel(getSettings().hotkey);
/** Runs from the repo with the bundled electron.exe, so the login item passes the app path. */
const loginItem = () => ({ path: process.execPath, args: [app.getAppPath(), "--hidden"] });

function updateTray(): void {
  if (!tray) return;
  const recording = pillState.phase === "recording";
  tray.setImage(trayIcon(recording));
  const hotkey = hotkeyLabel();
  tray.setToolTip(recording ? "T3 Annotate: recording" : `T3 Annotate: ${hotkey} to start an annotation`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open T3 Annotate", click: openHome },
      { label: recording ? `Finish annotation (${hotkey})` : `Start annotation (${hotkey})`, click: () => void toggle() },
      { type: "separator" },
      {
        label: anySignedIn() ? "Connected to T3 · reconnect" : "Connect to T3…",
        click: () => {
          openHome();
          void signInToT3().catch((e) => console.error(e));
        },
      },
      { label: "Open recordings folder", click: () => void shell.openPath(sessionsDir()) },
      {
        label: "Start with Windows",
        type: "checkbox",
        checked: app.getLoginItemSettings(loginItem()).openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({ ...loginItem(), openAtLogin: item.checked });
          updateTray();
        },
      },
      { label: "Open settings file", click: () => void shell.openPath(join(dataDir(), "settings.json")) },
      { type: "separator" },
      { label: "Quit T3 Annotate", click: () => app.quit() },
    ]),
  );
}

// ── Test control (T3ANNOTATE_TEST=1 only, loopback) ─────────────────────────────────────────

function startTestControl(): void {
  const port = Number(process.env.T3ANNOTATE_TEST_PORT ?? 47290);
  createServer(async (req, res) => {
    const body = await new Promise<string>((r) => {
      let s = "";
      req.on("data", (d) => (s += d));
      req.on("end", () => r(s));
    });
    const json = body ? JSON.parse(body) : {};
    const reply = (value: unknown) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(value ?? null));
    };
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/toggle") {
        await toggle();
        return reply({ phase: pillState.phase });
      }
      if (url.pathname === "/state") {
        return reply({
          phase: pillState.phase,
          state: pillState,
          live: live && { dir: live.dir, micStartedAt: live.micStartedAt, strokes: live.strokes.length },
          speech: speech.backend,
          signedIn: anySignedIn(),
        });
      }
      if (url.pathname === "/capture") {
        const view = json.view ?? "pill";
        const win =
          view === "pill" ? pill : view === "home" ? home : overlays.get(Number(json.display) || screen.getPrimaryDisplay().id);
        const image = await win!.webContents.capturePage();
        const out = json.out ?? join(dataDir(), `capture-${view}.png`);
        writeFileSync(out, image.toPNG());
        return reply({ out, size: image.getSize() });
      }
      if (url.pathname === "/eval") {
        const win =
          json.view === "overlay" ? overlays.get(screen.getPrimaryDisplay().id) : json.view === "home" ? home : pill;
        return reply(await win!.webContents.executeJavaScript(json.js));
      }
      if (url.pathname === "/drag") {
        // Drags the pill with a stand-in cursor (global DIPs).
        testCursor = { x: Number(json.x), y: Number(json.y) };
        if (json.type === "start") startPillDrag();
        if (json.type === "end") {
          await new Promise((r) => setTimeout(r, 30));
          endPillDrag();
          testCursor = null;
        }
        return reply({ bounds: pill?.getBounds() });
      }
      if (url.pathname === "/pill") {
        return reply({
          bounds: pill?.getBounds(),
          contentProtected: pill?.isContentProtected?.() ?? null,
          anchor: getSettings().pillAnchor,
        });
      }
      if (url.pathname === "/laser") {
        // Synthetic laser input in global DIPs, without touching the real cursor.
        const point = { x: Number(json.x), y: Number(json.y), t: Date.now() };
        if (json.type === "down") laserHandlers?.onDown(point, json.app ?? null);
        else if (json.type === "move") laserHandlers?.onMove(point);
        else if (json.type === "up") laserHandlers?.onUp(point);
        return reply({ ok: !!laserHandlers });
      }
      if (url.pathname === "/signIn") {
        // Starts sign-in in the background; the reply carries T3's authorize URL.
        void signInToT3().then(
          () => console.log("[t3] signed in"),
          (e) => console.error("[t3] sign-in failed", e),
        );
        const local = t3For(localMcpUrl());
        for (let i = 0; i < 50 && !local.lastAuthUrl; i++) await new Promise((r) => setTimeout(r, 100));
        return reply({ authUrl: local.lastAuthUrl });
      }
      if (url.pathname === "/home") {
        openHome();
        if (json.width && home) home.setSize(json.width, json.height);
        return reply({ ok: true });
      }
      if (url.pathname === "/emit") {
        // Sends an event to the windows, to check how the UI shows it.
        for (const win of [home, pill]) if (win && !win.isDestroyed()) win.webContents.send(json.channel, json.payload);
        return reply({ ok: true });
      }
      if (url.pathname === "/pairing") {
        return reply(await createPairingCode());
      }
      if (url.pathname === "/displays") {
        return reply(screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor })));
      }
      res.writeHead(404).end();
    } catch (error) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: errorText(error) }));
    }
  }).listen(port, "127.0.0.1");
}

// ── Startup ────────────────────────────────────────────────────────────────────────────

let quitting = false;

app.on("second-instance", () => openHome());
// No window opens other windows or navigates away from T3 Annotate's own pages.
app.on("web-contents-created", (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    const dev = process.env.ELECTRON_RENDERER_URL;
    if (!(dev && url.startsWith(dev)) && !url.startsWith("file:")) event.preventDefault();
  });
});
app.on("window-all-closed", () => {
  // Tray app: stay running.
});
app.on("before-quit", () => {
  quitting = true;
  live?.recorder.kill();
  laser.stop();
  buttonWatcher.stop();
  speech.dispose();
});

void app.whenReady().then(() => {
  protocol.handle("t3annotate", async (request) => {
    const url = new URL(request.url);
    const path = normalize(decodeURIComponent(url.pathname.replace(/^\//, "")));
    const allowed =
      path.startsWith(normalize(dataDir())) ||
      (TEST_AUDIO && path === normalize(TEST_AUDIO)) ||
      allowedIconPaths.has(path);
    if (url.host !== "file" || !allowed) return new Response("Forbidden", { status: 403 });
    const res = await net.fetch(pathToFileURL(path).toString());
    const headers = new Headers(res.headers);
    headers.set("access-control-allow-origin", "*");
    return new Response(res.body, { status: res.status, headers });
  });
  electronSession.defaultSession.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(permission === "media"),
  );
  electronSession.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");

  wireIpc();
  // Project icons from the last thread listing may be shown before T3 answers again.
  for (const t of getSettings().threadCache) if (t.projectFavicon) allowedIconPaths.add(normalize(t.projectFavicon));

  pill = createPill();
  rebuildOverlays();
  screen.on("display-added", () => !live && rebuildOverlays());
  screen.on("display-removed", () => !live && rebuildOverlays());
  screen.on("display-metrics-changed", () => !live && rebuildOverlays());

  tray = new Tray(trayIcon(false));
  tray.on("click", openHome);
  updateTray();

  const hotkey = getSettings().hotkey;
  try {
    applyHotkey(getSettings().cancelHotkey, "cancel");
  } catch (error) {
    console.error(errorText(error));
  }
  try {
    applyHotkey(hotkey);
  } catch (error) {
    console.error(errorText(error));
    tray.displayBalloon?.({ title: "T3 Annotate", content: `${errorText(error)} Pick another one in T3 Annotate > Settings > General.` });
  }

  if (modelsPresent()) loadSpeech();
  else speechStatus = { ...speechStatus, status: "missing" };
  watchSetup((setup) => {
    if (home && !home.isDestroyed()) home.webContents.send("setup:state", setup);
  });
  // First run sets itself up: finds or downloads the speech models and ffmpeg, no clicks.
  void ensureSetup(loadSpeech);
  // And connects to T3 Code on this PC and the machines linked to it, no browser.
  void ensureSignIns();

  startUpdater((state) => {
    if (home && !home.isDestroyed()) home.webContents.send("update:state", state);
  });
  cleanOldRecordings();
  setInterval(cleanOldRecordings, 6 * 3_600_000);
  if (TEST) startTestControl();
  // Opening the launcher shows the home window; Start with Windows starts quietly in the tray.
  if (!process.argv.includes("--hidden") && !TEST) openHome();
  console.log(`[t3annotate] ready. ${hotkey} starts an annotation. Data: ${dataDir()}`);
});

function loadSpeech(): void {
  speechStatus = { ...speechStatus, status: "loading", error: null };
  notifyHome();
  speech
    .load()
    .then((info) => {
      speechStatus = { ...speechStatus, status: "ready", backend: info.backend, vad: info.vad };
      console.log(`[speech] Parakeet ready on ${info.backend} (vad: ${info.vad})`);
      notifyHome();
    })
    .catch((error) => {
      speechStatus = { ...speechStatus, status: "error", error: errorText(error) };
      console.error("[speech] load failed", error);
      notifyHome();
    });
}
