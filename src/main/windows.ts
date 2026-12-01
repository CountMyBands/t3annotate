// What's on screen while recording: which window a note is about and which part of a
// browser to blur. Pure functions over DIP rectangles.
import type { Box } from "../shared/types";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const BROWSERS = /^(chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|arc|zen|librewolf|waterfox|thorium|chromium|floorp|iexplore)\.exe$/i;

export const isBrowser = (app: string | null | undefined) => !!app && BROWSERS.test(app);

/** Height of a browser's tab strip, address bar and bookmarks bar, in DIPs at 100% zoom. */
export const BROWSER_BARS_DIP = 120;

/**
 * The part of a display to blur for a browser window: its tabs, address bar and bookmarks,
 * as fractions of the display. Null when the window isn't on it, or fills it exactly (full
 * screen, where those bars are hidden).
 */
export function browserBarsBox(window: Rect, display: Rect, barsDip = BROWSER_BARS_DIP): Box | null {
  const fullscreen =
    Math.abs(window.x - display.x) <= 1 &&
    Math.abs(window.y - display.y) <= 1 &&
    Math.abs(window.width - display.width) <= 2 &&
    Math.abs(window.height - display.height) <= 2;
  if (fullscreen) return null;
  const x0 = Math.max(window.x, display.x);
  const x1 = Math.min(window.x + window.width, display.x + display.width);
  const y0 = Math.max(window.y, display.y);
  const y1 = Math.min(window.y + Math.min(barsDip, window.height), display.y + display.height);
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    x0: (x0 - display.x) / display.width,
    y0: (y0 - display.y) / display.height,
    x1: (x1 - display.x) / display.width,
    y1: (y1 - display.y) / display.height,
  };
}

/** The value seen most often, by key. */
export function mostCommonBy<T>(values: Array<T | null | undefined>, key: (v: T) => string): T | null {
  const counts = new Map<string, { v: T; n: number }>();
  for (const v of values) {
    if (v == null) continue;
    const k = key(v);
    const c = counts.get(k);
    if (c) c.n++;
    else counts.set(k, { v, n: 1 });
  }
  let best: { v: T; n: number } | null = null;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  return best?.v ?? null;
}
