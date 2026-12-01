// Turns the raw key and mouse events of a recording into short, readable spans ("W held
// 0:40.2–0:41.0", "Ctrl+S", "left click at 812,440") for each note. Pure functions; times are
// ms from the video start. Typing is counted, never spelled out, so text typed while recording
// (a password, a message) doesn't end up in the note.

export type RawInput =
  | { kind: "key"; vk: number; edge: "down" | "up"; ms: number }
  | { kind: "button"; button: string; edge: "down" | "up"; x: number; y: number; ms: number }
  | { kind: "wheel"; delta: number; x: number; y: number; ms: number };

export interface InputSpan {
  kind: "key" | "typing" | "click" | "drag" | "hold" | "scroll";
  label: string;
  startMs: number;
  endMs: number;
  /** Repeated taps of the same key, merged. */
  count?: number;
}

const MODIFIERS: Record<number, string> = {
  0x10: "Shift", 0xa0: "Shift", 0xa1: "Shift",
  0x11: "Ctrl", 0xa2: "Ctrl", 0xa3: "Ctrl",
  0x12: "Alt", 0xa4: "Alt", 0xa5: "Alt",
  0x5b: "Win", 0x5c: "Win",
};
const MOD_ORDER = ["Ctrl", "Alt", "Shift", "Win"];

const NAMED: Record<number, string> = {
  0x08: "Backspace", 0x09: "Tab", 0x0d: "Enter", 0x13: "Pause", 0x14: "CapsLock", 0x1b: "Esc", 0x20: "Space",
  0x21: "PageUp", 0x22: "PageDown", 0x23: "End", 0x24: "Home", 0x25: "Left", 0x26: "Up", 0x27: "Right", 0x28: "Down",
  0x2c: "PrintScreen", 0x2d: "Insert", 0x2e: "Delete", 0x5d: "Menu",
  0x6a: "Num*", 0x6b: "Num+", 0x6d: "Num-", 0x6e: "Num.", 0x6f: "Num/",
  0xba: ";", 0xbb: "=", 0xbc: ",", 0xbd: "-", 0xbe: ".", 0xbf: "/", 0xc0: "`", 0xdb: "[", 0xdc: "\\", 0xdd: "]", 0xde: "'",
};

export function keyName(vk: number): string {
  if (MODIFIERS[vk]) return MODIFIERS[vk]!;
  if (NAMED[vk]) return NAMED[vk]!;
  if ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a)) return String.fromCharCode(vk);
  if (vk >= 0x60 && vk <= 0x69) return `Num${vk - 0x60}`;
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`;
  return `Key${vk.toString(16).toUpperCase()}`;
}

/** Keys that type text: letters, digits, punctuation, space and backspace. */
function types(vk: number): boolean {
  return (vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a) || vk === 0x20 || vk === 0x08 || (vk >= 0xba && vk <= 0xde);
}

/** "Control+Alt+A" (an Electron accelerator) as this file labels it: "Ctrl+Alt+A". */
export function acceleratorLabel(accelerator: string): string {
  const parts = accelerator.split("+").map((p) => p.trim()).filter(Boolean);
  const mods = new Set<string>();
  let key = "";
  for (const p of parts) {
    const l = p.toLowerCase();
    if (["control", "ctrl", "commandorcontrol", "cmdorctrl", "command", "cmd"].includes(l)) mods.add("Ctrl");
    else if (["alt", "option", "altgr"].includes(l)) mods.add("Alt");
    else if (l === "shift") mods.add("Shift");
    else if (["super", "meta", "win"].includes(l)) mods.add("Win");
    else key = p.length === 1 ? p.toUpperCase() : p[0]!.toUpperCase() + p.slice(1);
  }
  return [...MOD_ORDER.filter((m) => mods.has(m)), key].filter(Boolean).join("+");
}

/** A typing burst: this many presses of at least this many different keys, quick and short. */
const TYPING_MIN_KEYS = 6;
const TYPING_MIN_DISTINCT = 4;
const TYPING_GAP_MS = 700;
const TAP_MS = 250;
const CLICK_MS = 400;
const CLICK_MOVE_DIP = 8;

export function inputSpans(
  events: RawInput[],
  opts: { endMs: number; hotkeys?: string[]; toPx?: (x: number, y: number) => { x: number; y: number } },
): InputSpan[] {
  const toPx = opts.toPx ?? ((x: number, y: number) => ({ x, y }));
  const hotkeys = new Set((opts.hotkeys ?? []).filter(Boolean).map(acceleratorLabel));
  const sorted = [...events].sort((a, b) => a.ms - b.ms);

  // Keys: pair each down with its up, and note which modifiers were held for it.
  interface Press { vk: number; name: string; startMs: number; endMs: number; mods: string[] }
  const presses: Press[] = [];
  const open = new Map<number, Press>();
  const modPresses: Array<Press & { used: boolean }> = [];
  const openMods = new Map<string, Press & { used: boolean }>();
  for (const e of sorted) {
    if (e.kind !== "key") continue;
    const mod = MODIFIERS[e.vk];
    if (mod) {
      if (e.edge === "down" && !openMods.has(mod)) {
        const p = { vk: e.vk, name: mod, startMs: e.ms, endMs: opts.endMs, mods: [], used: false };
        openMods.set(mod, p);
        modPresses.push(p);
      } else if (e.edge === "up") {
        const p = openMods.get(mod);
        if (p) p.endMs = e.ms;
        openMods.delete(mod);
      }
      continue;
    }
    if (e.edge === "down") {
      if (open.has(e.vk)) continue;
      const mods = MOD_ORDER.filter((m) => openMods.has(m));
      for (const m of mods) openMods.get(m)!.used = true;
      const p = { vk: e.vk, name: keyName(e.vk), startMs: e.ms, endMs: opts.endMs, mods };
      open.set(e.vk, p);
      presses.push(p);
    } else {
      const p = open.get(e.vk);
      if (p) p.endMs = e.ms; // an up with no down was pressed before recording started
      open.delete(e.vk);
    }
  }

  const spans: InputSpan[] = [];
  // Typing bursts are counted, not spelled out. Shift for capitals is part of the typing.
  const plain = presses.filter((p) => p.mods.every((m) => m === "Shift"));
  const typed = new Set<Press>();
  for (let i = 0; i < plain.length; ) {
    let j = i;
    while (
      j + 1 < plain.length &&
      types(plain[j + 1]!.vk) &&
      types(plain[j]!.vk) &&
      plain[j + 1]!.startMs - plain[j]!.startMs < TYPING_GAP_MS
    )
      j++;
    const run = plain.slice(i, j + 1);
    const distinct = new Set(run.map((p) => p.vk)).size;
    const short = run.filter((p) => p.endMs - p.startMs < TAP_MS).length >= run.length * 0.7;
    if (run.length >= TYPING_MIN_KEYS && distinct >= TYPING_MIN_DISTINCT && short && types(run[0]!.vk)) {
      for (const p of run) typed.add(p);
      spans.push({ kind: "typing", label: `typed ${run.length} keys`, startMs: run[0]!.startMs, endMs: run.at(-1)!.endMs });
    }
    i = j + 1;
  }
  for (const p of presses) {
    if (typed.has(p)) continue;
    const label = [...p.mods, p.name].join("+");
    if (hotkeys.has(label)) {
      // T3 Annotate's own shortcut (finishing the recording) isn't part of what was shown.
      for (const m of modPresses) if (p.mods.includes(m.name) && m.startMs <= p.startMs && m.endMs >= p.startMs) m.used = true;
      continue;
    }
    spans.push({ kind: "key", label, startMs: p.startMs, endMs: p.endMs });
  }
  for (const m of modPresses) {
    if (m.used) continue;
    // A modifier held for its own sake (Shift to sprint, Ctrl to multi-select).
    spans.push({ kind: "key", label: m.name, startMs: m.startMs, endMs: m.endMs });
  }

  // Mouse buttons: clicks, drags and holds.
  const downs = new Map<string, { x: number; y: number; ms: number }>();
  for (const e of sorted) {
    if (e.kind !== "button") continue;
    if (e.edge === "down") {
      downs.set(e.button, { x: e.x, y: e.y, ms: e.ms });
      continue;
    }
    const d = downs.get(e.button);
    downs.delete(e.button);
    if (!d) continue;
    const moved = Math.hypot(e.x - d.x, e.y - d.y) > CLICK_MOVE_DIP;
    const a = toPx(d.x, d.y);
    if (moved) {
      const b = toPx(e.x, e.y);
      spans.push({ kind: "drag", label: `${e.button} drag ${a.x},${a.y} → ${b.x},${b.y}`, startMs: d.ms, endMs: e.ms });
    } else if (e.ms - d.ms <= CLICK_MS) {
      spans.push({ kind: "click", label: `${e.button} click at ${a.x},${a.y}`, startMs: d.ms, endMs: e.ms });
    } else {
      spans.push({ kind: "hold", label: `${e.button} button held at ${a.x},${a.y}`, startMs: d.ms, endMs: e.ms });
    }
  }
  for (const [button, d] of downs) {
    const a = toPx(d.x, d.y);
    spans.push({ kind: "hold", label: `${button} button held at ${a.x},${a.y}`, startMs: d.ms, endMs: opts.endMs });
  }

  // Wheel: one span per burst of scrolling in one direction.
  let burst: { up: boolean; n: number; startMs: number; endMs: number; x: number; y: number } | null = null;
  const flush = () => {
    if (!burst) return;
    const at = toPx(burst.x, burst.y);
    spans.push({
      kind: "scroll",
      label: `scroll ${burst.up ? "up" : "down"}${burst.n > 1 ? ` ×${burst.n}` : ""} at ${at.x},${at.y}`,
      startMs: burst.startMs,
      endMs: burst.endMs,
    });
    burst = null;
  };
  for (const e of sorted) {
    if (e.kind !== "wheel" || e.delta === 0) continue;
    const up = e.delta > 0;
    if (burst && burst.up === up && e.ms - burst.endMs < 400) {
      burst.n++;
      burst.endMs = e.ms;
    } else {
      flush();
      burst = { up, n: 1, startMs: e.ms, endMs: e.ms, x: e.x, y: e.y };
    }
  }
  flush();

  spans.sort((a, b) => a.startMs - b.startMs);
  // Quick taps of the same key in a row read as one entry ("W tapped ×3").
  const isTap = (s: InputSpan) => s.kind === "key" && (s.count !== undefined || s.endMs - s.startMs < TAP_MS);
  const merged: InputSpan[] = [];
  for (const s of spans) {
    const last = merged.at(-1);
    if (last && isTap(last) && isTap(s) && last.label === s.label && s.startMs - last.endMs < 600) {
      last.count = (last.count ?? 1) + 1;
      last.endMs = s.endMs;
    } else merged.push({ ...s });
  }
  return merged;
}

/** m:ss.s */
export function preciseTime(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100));
  const s = Math.floor(tenths / 10);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}.${tenths % 10}`;
}

function describeSpan(s: InputSpan): string {
  if (s.kind === "key") {
    if (s.count && s.count > 1) return `${s.label} tapped ×${s.count} ${preciseTime(s.startMs)}–${preciseTime(s.endMs)}`;
    if (s.endMs - s.startMs < TAP_MS) return `${s.label} ${preciseTime(s.startMs)}`;
    return `${s.label} held ${preciseTime(s.startMs)}–${preciseTime(s.endMs)}`;
  }
  if (s.kind === "click" || s.kind === "scroll") return `${s.label} (${preciseTime(s.startMs)})`;
  return `${s.label} ${preciseTime(s.startMs)}–${preciseTime(s.endMs)}`;
}

/** What was pressed between two times, or null when nothing was. */
export function describeInput(spans: InputSpan[], fromMs: number, toMs: number, max = 12): string | null {
  const hit = spans.filter((s) => s.endMs >= fromMs && s.startMs <= toMs);
  if (hit.length === 0) return null;
  const shown = hit.slice(0, max).map(describeSpan);
  if (hit.length > max) shown.push(`+${hit.length - max} more`);
  return shown.join(" · ");
}

/** The whole log, one line per span, for the session folder. */
export function inputLogMarkdown(spans: InputSpan[]): string {
  const lines = spans.map((s) => `- ${describeSpan(s)}`);
  return `# Input\n\n${lines.join("\n") || "(nothing was pressed)"}\n`;
}
