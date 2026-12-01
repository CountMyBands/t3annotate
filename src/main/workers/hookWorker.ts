// Child process with Windows low-level mouse and keyboard hooks. It reports the laser
// trigger (a mouse button or a keyboard key) and the cursor while the laser is on, and
// swallows the trigger so the app underneath does not see it (the "back" side button
// would otherwise navigate browsers back). It also reports the other keys and mouse
// buttons pressed, and which window is in front, so a note can say what was done and
// where. It only runs while an annotation records.
//
// The hook callbacks run inside the blocking GetMessageW loop below, so events go out
// with synchronous writes to stdout rather than process.send.
import { writeSync } from "node:fs";
import koffi from "koffi";
import type { WindowInfo } from "../../shared/types";
import { createTriggerState } from "./triggerState";

export type MouseButton = "x1" | "x2" | "middle" | "right";

export interface HookConfig {
  /** Laser trigger: a mouse button, "key" for a keyboard key, or "none" (shortcut watching only). */
  trigger: MouseButton | "key" | "none";
  /** Mouse buttons bound to T3 Annotate shortcuts: each press is reported and swallowed. */
  watch?: MouseButton[];
  /** Windows virtual-key code when trigger is "key". */
  vk?: number;
  /** "hold": draw while held. "toggle": press once to start, again to stop. */
  mode: "hold" | "toggle";
  /** Tests drive the laser with SendInput, which Windows marks as injected. */
  allowInjected?: boolean;
  /** Report every other key and mouse button press ("key", "button" and "wheel" events). */
  logInput?: boolean;
  /** Report the window in front when it changes ("window" events). */
  watchWindows?: boolean;
}

const config: HookConfig = { trigger: "x1", mode: "hold", ...JSON.parse(process.argv[2] ?? "{}") };

const user32 = koffi.load("user32.dll");
const kernel32 = koffi.load("kernel32.dll");

const MSLLHOOKSTRUCT = koffi.struct("MSLLHOOKSTRUCT", {
  x: "long",
  y: "long",
  mouseData: "uint32",
  flags: "uint32",
  time: "uint32",
  dwExtraInfo: "uintptr",
});
const KBDLLHOOKSTRUCT = koffi.struct("KBDLLHOOKSTRUCT", {
  vkCode: "uint32",
  scanCode: "uint32",
  flags: "uint32",
  time: "uint32",
  dwExtraInfo: "uintptr",
});
const POINT = koffi.struct("POINT", { x: "long", y: "long" });
const RECT = koffi.struct("RECT", { left: "long", top: "long", right: "long", bottom: "long" });
const MSG = koffi.struct("MSG", {
  hwnd: "void *",
  message: "uint32",
  wParam: "uintptr",
  lParam: "intptr",
  time: "uint32",
  x: "long",
  y: "long",
  lPrivate: "uint32",
});
void MSG;
void RECT;
const HookProc = koffi.proto("intptr __stdcall HookProc(int nCode, uintptr wParam, void *lParam)");
const SetWindowsHookExW = user32.func(
  "void * __stdcall SetWindowsHookExW(int idHook, HookProc *lpfn, void *hmod, uint32 dwThreadId)",
);
const CallNextHookEx = user32.func("intptr __stdcall CallNextHookEx(void *hhk, int nCode, uintptr wParam, void *lParam)");
const GetMessageW = user32.func("int __stdcall GetMessageW(_Out_ MSG *lpMsg, void *hWnd, uint32 min, uint32 max)");
const GetCursorPos = user32.func("int __stdcall GetCursorPos(_Out_ POINT *p)");
const GetModuleHandleW = kernel32.func("void * __stdcall GetModuleHandleW(str16 name)");
const GetForegroundWindow = user32.func("void * __stdcall GetForegroundWindow()");
const GetWindowThreadProcessId = user32.func("uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *pid)");
const GetWindowTextW = user32.func("int __stdcall GetWindowTextW(void *hWnd, _Out_ uint16 *text, int max)");
const GetWindowRect = user32.func("int __stdcall GetWindowRect(void *hWnd, _Out_ RECT *rect)");
const WindowFromPoint = user32.func("void * __stdcall WindowFromPoint(POINT pt)");
const GetAncestor = user32.func("void * __stdcall GetAncestor(void *hWnd, uint32 flags)");
const SetTimer = user32.func("uintptr __stdcall SetTimer(void *hWnd, uintptr id, uint32 ms, void *proc)");
const OpenProcess = kernel32.func("void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)");
const CloseHandle = kernel32.func("int __stdcall CloseHandle(void *h)");
const QueryFullProcessImageNameW = kernel32.func(
  "int __stdcall QueryFullProcessImageNameW(void *h, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)",
);
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const GA_ROOT = 2;

// Physical pixels everywhere (window bounds, the window under the cursor), like the hooks report.
try {
  const SetProcessDpiAwarenessContext = user32.func("int __stdcall SetProcessDpiAwarenessContext(intptr value)");
  SetProcessDpiAwarenessContext(-4); // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
} catch {
  // older Windows: bounds may be scaled on high-DPI displays
}

function processName(pid: number): string | null {
  const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
  if (!handle) return null;
  try {
    const buf = new Uint16Array(1024);
    const size = [buf.length];
    if (!QueryFullProcessImageNameW(handle, 0, buf, size)) return null;
    const path = String.fromCharCode(...buf.subarray(0, size[0]));
    return path.split("\\").pop() ?? null;
  } finally {
    CloseHandle(handle);
  }
}

function describe(hwnd: unknown): (WindowInfo & { pid: number }) | null {
  if (!hwnd) return null;
  const pid = [0];
  GetWindowThreadProcessId(hwnd, pid);
  if (!pid[0]) return null;
  const text = new Uint16Array(512);
  const length = GetWindowTextW(hwnd, text, text.length);
  const r = { left: 0, top: 0, right: 0, bottom: 0 };
  const hasRect = GetWindowRect(hwnd, r);
  return {
    pid: pid[0],
    app: processName(pid[0]),
    title: length > 0 ? String.fromCharCode(...text.subarray(0, length)) : null,
    rect: hasRect ? { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top } : null,
  };
}

/** The window in front, e.g. RobloxPlayerBeta.exe "Roblox". */
function foregroundWindow(): WindowInfo | null {
  try {
    const info = describe(GetForegroundWindow());
    return info && { app: info.app, title: info.title, rect: info.rect };
  } catch {
    return null;
  }
}

/**
 * The window under a point. T3 Annotate's own windows (the laser overlay, the pill) belong to
 * the app that started this worker, so for those the window in front counts instead.
 */
function windowAt(at: { x: number; y: number }): WindowInfo | null {
  try {
    const info = describe(GetAncestor(WindowFromPoint({ x: at.x, y: at.y }), GA_ROOT));
    if (!info || info.pid === process.ppid || info.pid === process.pid) return foregroundWindow();
    return { app: info.app, title: info.title, rect: info.rect };
  } catch {
    return foregroundWindow();
  }
}

const WH_KEYBOARD_LL = 13;
const WH_MOUSE_LL = 14;
const WM_TIMER = 0x0113;
const WM_KEYDOWN = 0x0100;
const WM_KEYUP = 0x0101;
const WM_SYSKEYDOWN = 0x0104;
const WM_SYSKEYUP = 0x0105;
const WM_MOUSEMOVE = 0x0200;
const WM_LBUTTONDOWN = 0x0201;
const WM_LBUTTONUP = 0x0202;
const WM_RBUTTONDOWN = 0x0204;
const WM_RBUTTONUP = 0x0205;
const WM_MBUTTONDOWN = 0x0207;
const WM_MBUTTONUP = 0x0208;
const WM_MOUSEWHEEL = 0x020a;
const WM_XBUTTONDOWN = 0x020b;
const WM_XBUTTONUP = 0x020c;
const LLMHF_INJECTED = 0x1;
const LLKHF_INJECTED = 0x10;

const trigger = createTriggerState(config.mode);
let mouseHook: unknown = null;
let keyHook: unknown = null;

const emit = (line: object) => writeSync(1, `${JSON.stringify(line)}\n`);

function cursor(): { x: number; y: number } {
  const p = { x: 0, y: 0 };
  GetCursorPos(p);
  return p;
}

/** Trigger pressed or released; always swallowed so the app underneath never sees it. */
function onTrigger(edge: "down" | "up", at: { x: number; y: number }): true {
  const change = trigger.edge(edge);
  if (change === "start") {
    const window = windowAt(at);
    emit({ type: "down", x: at.x, y: at.y, t: Date.now(), app: window?.app ?? null, window });
  } else if (change === "stop") emit({ type: "up", x: at.x, y: at.y, t: Date.now() });
  return true;
}

/** Which button a mouse message is about, and whether it went down or up. */
function buttonEvent(wParam: number, mouseData: number): { button: MouseButton | "left"; edge: "down" | "up" } | null {
  if (wParam === WM_LBUTTONDOWN || wParam === WM_LBUTTONUP) return { button: "left", edge: wParam === WM_LBUTTONDOWN ? "down" : "up" };
  if (wParam === WM_MBUTTONDOWN || wParam === WM_MBUTTONUP) return { button: "middle", edge: wParam === WM_MBUTTONDOWN ? "down" : "up" };
  if (wParam === WM_RBUTTONDOWN || wParam === WM_RBUTTONUP) return { button: "right", edge: wParam === WM_RBUTTONDOWN ? "down" : "up" };
  if (wParam === WM_XBUTTONDOWN || wParam === WM_XBUTTONUP) {
    const which = (mouseData >>> 16) & 0xffff; // XBUTTON1 = 1 (back), XBUTTON2 = 2 (forward)
    if (which !== 1 && which !== 2) return null;
    return { button: which === 1 ? "x1" : "x2", edge: wParam === WM_XBUTTONDOWN ? "down" : "up" };
  }
  return null;
}

const mouseCallback = koffi.register((nCode: number, wParam: number, lParam: unknown) => {
  if (nCode >= 0) {
    const info = koffi.decode(lParam, MSLLHOOKSTRUCT) as { x: number; y: number; mouseData: number; flags: number };
    if (config.allowInjected || !(info.flags & LLMHF_INJECTED)) {
      const w = Number(wParam);
      const ev = buttonEvent(w, info.mouseData);
      if (ev && ev.button !== "left" && config.watch?.includes(ev.button)) {
        if (ev.edge === "down") emit({ type: "press", button: ev.button, t: Date.now() });
        return 1;
      }
      if (ev && ev.button === config.trigger && onTrigger(ev.edge, info)) return 1;
      if (w === WM_MOUSEMOVE) {
        if (trigger.drawing) emit({ type: "move", x: info.x, y: info.y, t: Date.now() });
      } else if (config.logInput && ev) {
        emit({ type: "button", button: ev.button, edge: ev.edge, x: info.x, y: info.y, t: Date.now() });
      } else if (config.logInput && w === WM_MOUSEWHEEL) {
        const delta = (info.mouseData >>> 16) << 16 >> 16; // signed high word: + away from you
        emit({ type: "wheel", delta, x: info.x, y: info.y, t: Date.now() });
      }
    }
  }
  return CallNextHookEx(mouseHook, nCode, wParam, lParam);
}, koffi.pointer(HookProc));

/** Keys held down now, so auto-repeat doesn't report a key again. */
const held = new Set<number>();

const keyCallback = koffi.register((nCode: number, wParam: number, lParam: unknown) => {
  if (nCode >= 0) {
    const info = koffi.decode(lParam, KBDLLHOOKSTRUCT) as { vkCode: number; flags: number };
    if (config.allowInjected || !(info.flags & LLKHF_INJECTED)) {
      const w = Number(wParam);
      const edge = w === WM_KEYDOWN || w === WM_SYSKEYDOWN ? "down" : w === WM_KEYUP || w === WM_SYSKEYUP ? "up" : null;
      if (config.trigger === "key" && info.vkCode === config.vk) {
        if (edge && onTrigger(edge, cursor())) return 1;
      } else if (config.logInput && edge && (edge === "up" || !held.has(info.vkCode))) {
        if (edge === "down") held.add(info.vkCode);
        else held.delete(info.vkCode);
        emit({ type: "key", vk: info.vkCode, edge, t: Date.now() });
      }
    }
  }
  return CallNextHookEx(keyHook, nCode, wParam, lParam);
}, koffi.pointer(HookProc));

const hmod = GetModuleHandleW(null);
const needKeys = config.trigger === "key" || !!config.logInput;
mouseHook = SetWindowsHookExW(WH_MOUSE_LL, mouseCallback, hmod, 0);
if (needKeys) keyHook = SetWindowsHookExW(WH_KEYBOARD_LL, keyCallback, hmod, 0);
if (!mouseHook || (needKeys && !keyHook)) {
  emit({ type: "error", error: "SetWindowsHookExW failed" });
  process.exit(1);
}
let front = foregroundWindow();
emit({ type: "ready", app: front?.app ?? null, window: front });

// The window in front, checked twice a second with a thread timer (this loop never yields to JS timers).
if (config.watchWindows) SetTimer(null, 0, 500, null);
const sameWindow = (a: WindowInfo | null, b: WindowInfo | null) =>
  a?.app === b?.app && a?.title === b?.title && JSON.stringify(a?.rect) === JSON.stringify(b?.rect);

const msg: { message?: number } = {};
while (GetMessageW(msg, null, 0, 0) > 0) {
  // Low-level hooks are delivered while this thread waits in GetMessageW.
  if (msg.message === WM_TIMER) {
    const now = foregroundWindow();
    if (!sameWindow(now, front)) {
      front = now;
      emit({ type: "window", window: now, t: Date.now() });
    }
  }
}
