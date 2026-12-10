// Types shared by the main process and the renderer views.

/** A laser point in global DIP coordinates, stamped with Date.now(). */
export interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

/** What the overlay of one display draws: a point relative to that display's top-left. */
export interface OverlayStyle {
  fadeMs: number;
  color: string;
  width: "thin" | "medium" | "thick";
}

export interface OverlayLaserEvent {
  type: "down" | "move" | "up";
  x: number;
  y: number;
  t: number;
}

export interface TimedWord {
  text: string;
  /** Milliseconds from the start of the video. */
  startMs: number;
  endMs: number;
}

/** A top-level window: its program, title and bounds in physical screen pixels. */
export interface WindowInfo {
  app: string | null;
  title: string | null;
  rect: { x: number; y: number; width: number; height: number } | null;
}

/** A key or mouse button press while recording. Mouse positions are global DIPs; t is Date.now(). */
export type InputEvent =
  | { kind: "key"; vk: number; edge: "down" | "up"; t: number }
  | { kind: "button"; button: "left" | "right" | "middle" | "x1" | "x2"; edge: "down" | "up"; x: number; y: number; t: number }
  | { kind: "wheel"; delta: number; x: number; y: number; t: number };

/** A fraction-of-the-screen rectangle (0..1). */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** One laser stroke in a note. */
export interface Mark {
  startMs: number;
  endMs: number;
  /** Bounds of the stroke as fractions of its display. */
  box: Box;
  /** That display's size in physical pixels, so the box can be given in pixels. */
  screen?: { width: number; height: number };
  /** Video time just after the stroke ended, when the whole trail is on screen. */
  frameMs: number;
}

export interface Annotation {
  id: string;
  /** Milliseconds from the start of the video. */
  startMs: number;
  endMs: number;
  text: string;
  /** True when this note came from a laser gesture, false for speech with no pointing. */
  laser: boolean;
  /** Rough place on screen, e.g. "top-left". Laser notes only. */
  where?: string;
  /** Centre of the laser stroke as a fraction of the screen, for zoomed thumbnails. */
  focus?: { x: number; y: number };
  /** Every laser stroke in this note (one sentence can point at several things). */
  marks?: Mark[];
  /** The window pointed at, or in front for a note with no laser. */
  window?: { app: string | null; title: string | null };
  /** What was pressed during the note, e.g. "W held 0:40.2–0:41.0 · left click at 812,440 (0:42.0)". */
  input?: string;
  /** Video time of the attached frame. */
  frameMs: number;
  /** File name under the session's frames/ folder, once extracted. */
  frame?: string;
  /** File name under the session's sheets/ folder: the image sent for this note. */
  sheet?: string;
}

export interface ReviewSession {
  id: string;
  dir: string;
  durationMs: number;
  app: string | null;
  annotations: Annotation[];
  /** True when nothing was said and nothing was pointed at. */
  empty: boolean;
  /** Warning to show above the list, e.g. the mic was silent. */
  warning?: string;
  /** A send that failed after the card closed: the card opens again as it was, with the error. */
  retry?: { thread: ThreadOption; title: string | null; annotations: Annotation[]; error: string };
}

/** The icon a project has in T3 Code (Settings > project > icon). */
export type ProjectIconSpec =
  | { kind: "lucide"; name: string; color: string }
  | { kind: "monogram"; text: string; color: string }
  | { kind: "emoji"; emoji: string };

export interface ThreadOption {
  id: string;
  title: string;
  projectId: string;
  projectTitle: string;
  projectIcon?: ProjectIconSpec | null;
  /** The project's favicon file on this PC, found the way T3 finds it (this PC's projects only). */
  projectFavicon?: string | null;
  /** MCP URL of the T3 server (device) the thread lives on. */
  serverUrl?: string;
  /** That device's name, shown when threads come from more than one. */
  serverLabel?: string;
  pinned: boolean;
  updatedAt: string;
  status?: string;
  /** Not a thread yet: "New thread in <project>", made when the annotation is sent. */
  newThread?: boolean;
}

/** A T3 project a new thread can be made in. */
export interface ProjectOption {
  id: string;
  title: string;
  icon: ProjectIconSpec | null;
  favicon: string | null;
  serverUrl?: string;
  serverLabel?: string;
}

export interface ThreadListResult {
  threads: ThreadOption[];
  /** "mcp" when signed in to T3 (real image attachments), "cli" when using the text-only fallback. */
  via: "mcp" | "cli";
  signedIn: boolean;
  lastThreadId: string | null;
  /** Projects on every signed-in device, for "New thread in …". */
  projects?: ProjectOption[];
  error?: string;
}

export type PillState =
  | { phase: "hidden" }
  | { phase: "recording"; startedAt: number; hint?: string; laserHint: string; finishKeys: string }
  | { phase: "transcribing"; detail: string }
  | { phase: "review"; session: ReviewSession }
  | { phase: "sending"; thread: ThreadOption }
  | { phase: "sent"; thread: ThreadOption }
  | { phase: "error"; message: string };

export interface SendRequest {
  sessionId: string;
  threadId: string;
  threadTitle: string;
  /** The T3 server the thread lives on. */
  serverUrl?: string;
  /** Set instead of a real threadId: make a new thread in this project and send there. */
  newThreadProjectId?: string;
  /** The name typed over "New annotation", if any. */
  title: string | null;
  annotations: Annotation[];
  /** What was picked in the card, shown while it sends (and restored if sending fails). */
  thread: ThreadOption;
}

export interface SendResult {
  ok: boolean;
  via?: "mcp" | "cli";
  /** The thread it went to (a new thread's id when one was made). */
  threadId?: string;
  error?: string;
}

export interface MicStartRequest {
  /** When set, this audio file is recorded instead of the microphone (tests only). */
  testAudioUrl?: string;
  /** Chosen input device; the Windows default when null or no longer plugged in. */
  deviceId?: string | null;
}

// ── Home window ──────────────────────────────────────────────────────────────────────────

export interface SessionSummary {
  id: string;
  /** Name given in the review card, if any. */
  title: string | null;
  dir: string;
  startedAt: number;
  durationMs: number;
  app: string | null;
  notes: number;
  words: number;
  /** First transcript line, for previews. */
  preview: string;
  /** frames/01.jpg when there is one. */
  thumb: string | null;
  focus: { x: number; y: number } | null;
  video: string | null;
  sentTo: { threadId: string; title: string; via: "mcp" | "cli"; at: number } | null;
  /** Every thread this walkthrough went to, oldest first. */
  sends: Array<{ threadId: string; title: string; via: "mcp" | "cli"; at: number; serverUrl?: string }>;
}

export interface HomeSettings {
  hotkey: string;
  cancelHotkey: string;
  laserButton: "x1" | "x2" | "middle" | "right" | "key";
  laserKey: { vk: number; label: string } | null;
  laserMode: "hold" | "toggle";
  laserFadeMs: number;
  laserColor: "red" | "yellow" | "green" | "cyan" | "magenta" | "white";
  laserWidth: "thin" | "medium" | "thick";
  includeUnpointed: boolean;
  logInput: boolean;
  pillPosition: "bottom" | "top";
  /** Set once the pill has been dragged somewhere; null puts it back. */
  pillAnchor: { x: number; y: number } | null;
  soundCues: boolean;
  keepDays: number;
  framerate: number;
  captureOutput: number;
  replacements: Record<string, string>;
  micDeviceId: string | null;
  micLabel: string | null;
}

export interface Overview {
  version: string;
  stats: { walkthroughs: number; notesSent: number; words: number; minutes: number };
  sessions: SessionSummary[];
  settings: HomeSettings;
  t3: {
    signedIn: boolean;
    servers: Array<{
      mcpUrl: string;
      label: string;
      local: boolean;
      /** Linked to T3 Code on this PC: signs in through the link, with no browser. */
      linked: boolean;
      signedIn: boolean;
      signedInAt: number | null;
    }>;
  };
  speech: {
    status: "missing" | "loading" | "ready" | "error";
    backend: string | null;
    error: string | null;
    model: string;
    vad: boolean;
  };
  displays: Array<{ index: number; label: string }>;
  startWithWindows: boolean;
  recordingsDir: string;
}

export interface UpdateState {
  status: "disabled" | "idle" | "checking" | "available" | "downloading" | "downloaded" | "error";
  currentVersion: string;
  /** The new version, when one is available or downloaded. */
  version?: string;
  percent?: number;
  notes?: string;
  error?: string;
  checkedAt?: number;
}

/** First-run requirements shown in the home window. */
export interface SetupState {
  models: "checking" | "missing" | "downloading" | "ready";
  /** 0..1 while the speech models download. */
  modelProgress?: number;
  modelError?: string;
  ffmpeg: "checking" | "missing" | "downloading" | "ready";
  /** 0..1 while ffmpeg downloads. */
  ffmpegProgress?: number;
  ffmpegError?: string;
}
