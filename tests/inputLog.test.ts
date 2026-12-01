import { describe, expect, it } from "vitest";
import { acceleratorLabel, describeInput, inputSpans, keyName, type RawInput } from "../src/main/inputLog";

const key = (vk: number, downMs: number, upMs: number): RawInput[] => [
  { kind: "key", vk, edge: "down", ms: downMs },
  { kind: "key", vk, edge: "up", ms: upMs },
];
const W = 0x57;
const S = 0x53;

describe("inputSpans", () => {
  it("reports held keys and taps", () => {
    const spans = inputSpans([...key(W, 1000, 2500), ...key(S, 2600, 2700)], { endMs: 5000 });
    expect(describeInput(spans, 0, 5000)).toBe("W held 0:01.0–0:02.5 · S 0:02.6");
  });

  it("merges quick taps of one key", () => {
    const spans = inputSpans([...key(W, 1000, 1100), ...key(W, 1400, 1500), ...key(W, 1800, 1900)], { endMs: 5000 });
    expect(describeInput(spans, 0, 5000)).toBe("W tapped ×3 0:01.0–0:01.9");
  });

  it("names shortcuts with their modifiers, and modifiers held on their own", () => {
    const spans = inputSpans(
      [
        { kind: "key", vk: 0xa2, edge: "down", ms: 1000 },
        ...key(0x53, 1100, 1200),
        { kind: "key", vk: 0xa2, edge: "up", ms: 1300 },
        { kind: "key", vk: 0xa0, edge: "down", ms: 2000 },
        { kind: "key", vk: 0xa0, edge: "up", ms: 3000 },
      ],
      { endMs: 5000 },
    );
    expect(describeInput(spans, 0, 5000)).toBe("Ctrl+S 0:01.1 · Shift held 0:02.0–0:03.0");
  });

  it("counts typing instead of spelling it out", () => {
    const word = [0x50, 0x41, 0x53, 0x53, 0x57, 0x4f, 0x52, 0x44]; // PASSWORD
    const events = word.flatMap((vk, i) => key(vk, 1000 + i * 150, 1000 + i * 150 + 80));
    const text = describeInput(inputSpans(events, { endMs: 5000 }), 0, 5000)!;
    expect(text).toBe("typed 8 keys 0:01.0–0:02.1");
    expect(text).not.toMatch(/\bP\b|\bA\b/);
  });

  it("leaves out T3 Annotate's own shortcut", () => {
    const spans = inputSpans(
      [
        ...key(W, 500, 900),
        { kind: "key", vk: 0xa2, edge: "down", ms: 4000 },
        { kind: "key", vk: 0xa4, edge: "down", ms: 4050 },
        { kind: "key", vk: 0x41, edge: "down", ms: 4100 },
      ],
      { endMs: 4200, hotkeys: ["Control+Alt+A"] },
    );
    expect(describeInput(spans, 0, 5000)).toBe("W held 0:00.5–0:00.9");
  });

  it("describes clicks, drags and scrolling in pixels", () => {
    const spans = inputSpans(
      [
        { kind: "button", button: "left", edge: "down", x: 100, y: 50, ms: 1000 },
        { kind: "button", button: "left", edge: "up", x: 101, y: 50, ms: 1100 },
        { kind: "button", button: "left", edge: "down", x: 100, y: 50, ms: 2000 },
        { kind: "button", button: "left", edge: "up", x: 300, y: 50, ms: 2600 },
        { kind: "wheel", delta: -120, x: 10, y: 10, ms: 3000 },
        { kind: "wheel", delta: -120, x: 10, y: 10, ms: 3100 },
      ],
      { endMs: 5000, toPx: (x, y) => ({ x: x * 2, y: y * 2 }) },
    );
    expect(describeInput(spans, 0, 5000)).toBe(
      "left click at 200,100 (0:01.0) · left drag 200,100 → 600,100 0:02.0–0:02.6 · scroll down ×2 at 20,20 (0:03.0)",
    );
  });

  it("only describes what overlaps the note", () => {
    const spans = inputSpans([...key(W, 1000, 1500), ...key(S, 8000, 9000)], { endMs: 10000 });
    expect(describeInput(spans, 7000, 10000)).toBe("S held 0:08.0–0:09.0");
    expect(describeInput(spans, 3000, 4000)).toBeNull();
  });
});

describe("names", () => {
  it("names keys", () => {
    expect(keyName(0x41)).toBe("A");
    expect(keyName(0x20)).toBe("Space");
    expect(keyName(0x70)).toBe("F1");
    expect(keyName(0xa1)).toBe("Shift");
  });

  it("reads Electron accelerators", () => {
    expect(acceleratorLabel("Control+Alt+A")).toBe("Ctrl+Alt+A");
    expect(acceleratorLabel("CommandOrControl+Shift+f5")).toBe("Ctrl+Shift+F5");
  });
});
