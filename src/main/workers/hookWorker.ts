// Child process with Windows low-level mouse and keyboard hooks. It reports the laser
// trigger (a mouse button or a keyboard key) and the cursor while the laser is on, and
// swallows the trigger so the app underneath does not see it (the "back" side button
// would otherwise navigate browsers back). It only runs while an annotation records.
//
// The hook callbacks run inside the blocking GetMessageW loop below, so events go out
// with synchronous writes to stdout rather than process.send.
import { writeSync } from "node:fs";
import koffi from "koffi";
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
const OpenProcess = kernel32.func("void * __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)");
const CloseHandle = kernel32.func("int __stdcall CloseHandle(void *h)");
const QueryFullProcessImageNameW = kernel32.func(
  "int __stdcall QueryFullProcessImageNameW(void *h, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)",
);
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

/** Executable name of the foreground window, e.g. "RobloxPlayerBeta.exe". */
function foregroundApp(): string | null {
  try {
    const hwnd = GetForegroundWindow();
    if (!hwnd) return null;
    const pid = [0];
    GetWindowThreadProcessId(hwnd, pid);
    if (!pid[0]) return null;
    const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0]);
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
  } catch {
    return null;
  }
}

const WH_KEYBOARD_LL = 13;
const WH_MOUSE_LL = 14;
const WM_KEYDOWN = 0x0100;
const WM_KEYUP = 0x0101;
const WM_SYSKEYDOWN = 0x0104;
const WM_SYSKEYUP = 0x0105;
const WM_MOUSEMOVE = 0x0200;
const WM_RBUTTONDOWN = 0x0204;
const WM_RBUTTONUP = 0x0205;
const WM_MBUTTONDOWN = 0x0207;
const WM_MBUTTONUP = 0x0208;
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
  if (change === "start") emit({ type: "down", x: at.x, y: at.y, t: Date.now(), app: foregroundApp() });
  else if (change === "stop") emit({ type: "up", x: at.x, y: at.y, t: Date.now() });
  return true;
}

/** Which button a mouse message is about, and whether it went down or up. */
function buttonEvent(wParam: number, mouseData: number): { button: MouseButton; edge: "down" | "up" } | null {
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
      const ev = buttonEvent(Number(wParam), info.mouseData);
      if (ev && config.watch?.includes(ev.button)) {
        if (ev.edge === "down") emit({ type: "press", button: ev.button, t: Date.now() });
        return 1;
      }
      if (ev && ev.button === config.trigger && onTrigger(ev.edge, info)) return 1;
      if (trigger.drawing && Number(wParam) === WM_MOUSEMOVE) emit({ type: "move", x: info.x, y: info.y, t: Date.now() });
    }
  }
  return CallNextHookEx(mouseHook, nCode, wParam, lParam);
}, koffi.pointer(HookProc));

const keyCallback = koffi.register((nCode: number, wParam: number, lParam: unknown) => {
  if (nCode >= 0 && config.trigger === "key") {
    const info = koffi.decode(lParam, KBDLLHOOKSTRUCT) as { vkCode: number; flags: number };
    if (info.vkCode === config.vk && (config.allowInjected || !(info.flags & LLKHF_INJECTED))) {
      const w = Number(wParam);
      const edge = w === WM_KEYDOWN || w === WM_SYSKEYDOWN ? "down" : w === WM_KEYUP || w === WM_SYSKEYUP ? "up" : null;
      if (edge && onTrigger(edge, cursor())) return 1;
    }
  }
  return CallNextHookEx(keyHook, nCode, wParam, lParam);
}, koffi.pointer(HookProc));

const hmod = GetModuleHandleW(null);
mouseHook = SetWindowsHookExW(WH_MOUSE_LL, mouseCallback, hmod, 0);
if (config.trigger === "key") keyHook = SetWindowsHookExW(WH_KEYBOARD_LL, keyCallback, hmod, 0);
if (!mouseHook || (config.trigger === "key" && !keyHook)) {
  emit({ type: "error", error: "SetWindowsHookExW failed" });
  process.exit(1);
}
emit({ type: "ready", app: foregroundApp() });

const msg = {};
while (GetMessageW(msg, null, 0, 0) > 0) {
  // Low-level hooks are delivered while this thread waits in GetMessageW.
}
