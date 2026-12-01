import { describe, expect, it } from "vitest";
import { browserBarsBox, isBrowser, mostCommonBy } from "../src/main/windows";

const display = { x: 0, y: 0, width: 1920, height: 1080 };

describe("windows", () => {
  it("spots browsers", () => {
    expect(isBrowser("chrome.exe")).toBe(true);
    expect(isBrowser("msedge.exe")).toBe(true);
    expect(isBrowser("RobloxPlayerBeta.exe")).toBe(false);
  });

  it("blurs a maximised browser's bars across the top of the screen", () => {
    const box = browserBarsBox({ x: -8, y: -8, width: 1936, height: 1048 }, display)!;
    expect(box.x0).toBe(0);
    expect(box.y0).toBe(0);
    expect(box.x1).toBe(1);
    expect(box.y1).toBeCloseTo(112 / 1080, 3);
  });

  it("blurs only the window's own bars", () => {
    expect(browserBarsBox({ x: 960, y: 100, width: 960, height: 800 }, display)).toEqual({
      x0: 0.5,
      y0: 100 / 1080,
      x1: 1,
      y1: 220 / 1080,
    });
  });

  it("doesn't blur a full-screen browser", () => {
    expect(browserBarsBox(display, display)).toBeNull();
  });

  it("finds the most common window", () => {
    const a = { app: "a.exe", title: "A" };
    const b = { app: "b.exe", title: "B" };
    expect(mostCommonBy([a, b, { ...b }, null], (w) => `${w.app}|${w.title}`)).toEqual(b);
  });
});
