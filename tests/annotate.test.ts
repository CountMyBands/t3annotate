import { describe, expect, it } from "vitest";
import { applyReplacements, buildAnnotations, formatTime, sentences, whereOnScreen } from "../src/main/annotate";
import type { TimedWord } from "../src/shared/types";

/** Words spaced 300 ms apart starting at `startMs`. */
function say(text: string, startMs: number): TimedWord[] {
  return text.split(" ").map((w, i) => ({ text: w, startMs: startMs + i * 300, endMs: startMs + i * 300 + 250 }));
}

describe("sentences", () => {
  it("splits on punctuation and long pauses", () => {
    const words = [...say("This is one.", 0), ...say("And two", 5000)];
    expect(sentences(words).map((s) => s.words.map((w) => w.text).join(" "))).toEqual(["This is one.", "And two"]);
  });
});

describe("buildAnnotations", () => {
  const words = [
    ...say("This health bar is too small.", 1000),
    ...say("These buttons overlap.", 7000),
    ...say("The jump feels floaty.", 13000),
  ];
  const gestures = [
    { startMs: 2000, endMs: 4000, cx: 0.1, cy: 0.1 },
    { startMs: 7500, endMs: 9000, cx: 0.9, cy: 0.9 },
  ];

  it("pairs each stroke with what was said during it", () => {
    const notes = buildAnnotations(words, gestures, { durationMs: 16000, maxFrames: 8 });
    expect(notes.map((n) => [n.laser, n.where, n.text])).toEqual([
      [true, "top-left", "This health bar is too small."],
      [true, "bottom-right", "These buttons overlap."],
      [false, undefined, "The jump feels floaty."],
    ]);
  });

  it("takes the frame just after the stroke ends", () => {
    const [first] = buildAnnotations(words, gestures, { durationMs: 16000, maxFrames: 8 });
    expect(first!.frameMs).toBe(4120);
  });

  it("drops frames for unpointed notes past the image budget", () => {
    const notes = buildAnnotations(words, gestures, { durationMs: 16000, maxFrames: 2 });
    expect(notes.find((n) => !n.laser)!.frameMs).toBe(-1);
  });

  it("gives a silent stroke the nearest unclaimed sentence", () => {
    const notes = buildAnnotations(say("Look at this.", 6000), [{ startMs: 2000, endMs: 4000, cx: 0.5, cy: 0.5 }], {
      durationMs: 10000,
      maxFrames: 8,
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toBe("Look at this.");
  });

  it("applies vocabulary fixes", () => {
    const notes = buildAnnotations(say("Open row blocks studio.", 0), [], {
      durationMs: 5000,
      maxFrames: 8,
      replacements: { "row blocks": "Roblox" },
    });
    expect(notes[0]!.text).toBe("Open Roblox studio.");
  });
});

describe("helpers", () => {
  it("names screen regions", () => {
    expect(whereOnScreen(0.5, 0.5)).toBe("centre");
    expect(whereOnScreen(0.9, 0.1)).toBe("top-right");
    expect(whereOnScreen(0.1, 0.5)).toBe("left");
  });

  it("formats times", () => {
    expect(formatTime(72_400)).toBe("1:12");
  });

  it("matches whole words only, ignoring case", () => {
    expect(applyReplacements("Roblocks and roblockses", { roblocks: "Roblox" })).toBe("Roblox and roblockses");
  });
});
