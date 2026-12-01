import { describe, expect, it } from "vitest";
import { applyReplacements, buildAnnotations, formatTime, isScrap, sentences, tidyText, whereOnScreen } from "../src/main/annotate";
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
    const notes = buildAnnotations(words, gestures, { durationMs: 16000 });
    expect(notes.map((n) => [n.laser, n.where, n.text])).toEqual([
      [true, "top-left", "This health bar is too small."],
      [true, "bottom-right", "These buttons overlap."],
      [false, undefined, "The jump feels floaty."],
    ]);
  });

  it("takes the frame just after the stroke ends", () => {
    const [first] = buildAnnotations(words, gestures, { durationMs: 16000 });
    expect(first!.frameMs).toBe(4120);
    expect(first!.marks).toHaveLength(1);
    expect(first!.marks![0]!.frameMs).toBe(4120);
  });

  it("gives every note a frame", () => {
    const notes = buildAnnotations(words, gestures, { durationMs: 16000 });
    expect(notes.every((n) => n.frameMs >= 0)).toBe(true);
  });

  it("gives a silent stroke the nearest unclaimed sentence", () => {
    const notes = buildAnnotations(say("Look at this.", 6000), [{ startMs: 2000, endMs: 4000, cx: 0.5, cy: 0.5 }], {
      durationMs: 10000,
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toBe("Look at this.");
  });

  it("keeps a sentence whole when it spans two strokes, as one note with both", () => {
    // "you hold the side button and there is the laser" over two strokes used to come out as
    // "…and" and "there is…" in separate notes.
    const sentence = say("You hold the side button and there is the laser.", 1000); // 1.0–3.95 s
    const notes = buildAnnotations(
      sentence,
      [
        { startMs: 1200, endMs: 2000, cx: 0.2, cy: 0.5 },
        { startMs: 2600, endMs: 3600, cx: 0.8, cy: 0.5 },
      ],
      { durationMs: 8000 },
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toBe("You hold the side button and there is the laser.");
    expect(notes[0]!.marks).toHaveLength(2);
    expect(notes[0]!.where).toBe("left, right");
    expect(notes[0]!.frameMs).toBe(3720);
  });

  it("joins a scrap to the note before it", () => {
    const notes = buildAnnotations([...say("The leg glitches when I turn.", 0), ...say("Like", 2500)], [], {
      durationMs: 6000,
    });
    expect(notes.map((n) => n.text)).toEqual(["The leg glitches when I turn. Like"]);
  });

  it("gives a silent stroke's scrap to the speech next to it instead of a bare circle", () => {
    const notes = buildAnnotations(
      [...say("The buttons overlap on small screens.", 0), ...say("Here.", 3000)],
      [{ startMs: 2900, endMs: 3400, cx: 0.5, cy: 0.9 }],
      { durationMs: 8000 },
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]!.laser).toBe(true);
    // "Here." adds nothing to the words, only the stroke.
    expect(notes[0]!.text).toBe("The buttons overlap on small screens.");
    expect(notes[0]!.marks).toHaveLength(1);
  });

  it("drops a lone filler note", () => {
    const notes = buildAnnotations([...say("The jump is floaty.", 0), ...say("Uh yeah.", 9000)], [], { durationMs: 12000 });
    expect(notes.map((n) => n.text)).toEqual(["The jump is floaty."]);
  });

  it("drops talk about stopping the recording at the end", () => {
    const notes = buildAnnotations([...say("The menu is slow.", 0), ...say("And then you do control alt A.", 8000)], [], {
      durationMs: 11000,
    });
    expect(notes.map((n) => n.text)).toEqual(["The menu is slow."]);
  });

  it("keeps that talk when it's not at the end", () => {
    const notes = buildAnnotations(say("Press control alt A to open it.", 0), [], { durationMs: 30000 });
    expect(notes).toHaveLength(1);
  });

  it("takes out hesitations", () => {
    const notes = buildAnnotations(say("Uh so the the menu is um slow.", 0), [], { durationMs: 5000 });
    expect(notes[0]!.text).toBe("So the menu is slow.");
  });

  it("applies vocabulary fixes", () => {
    const notes = buildAnnotations(say("Open row blocks studio.", 0), [], {
      durationMs: 5000,
      replacements: { "row blocks": "Roblox" },
    });
    expect(notes[0]!.text).toBe("Open Roblox studio.");
  });

  it("keeps the stroke's box, screen size and window", () => {
    const [note] = buildAnnotations(
      say("This one.", 1000),
      [
        {
          startMs: 1000,
          endMs: 1500,
          cx: 0.5,
          cy: 0.5,
          box: { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 },
          screen: { width: 1920, height: 1080 },
          window: { app: "notepad.exe", title: "notes.txt - Notepad" },
        },
      ],
      { durationMs: 4000 },
    );
    expect(note!.marks![0]!.box).toEqual({ x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 });
    expect(note!.marks![0]!.screen).toEqual({ width: 1920, height: 1080 });
    expect(note!.window).toEqual({ app: "notepad.exe", title: "notes.txt - Notepad" });
  });
});

describe("text", () => {
  it("tidies hesitations, stutters and stray punctuation", () => {
    expect(tidyText("Uh so right here, um")).toBe("So right here");
    expect(tidyText("like like the leg")).toBe("Like the leg");
    expect(tidyText("um")).toBe("");
  });

  it("spots scraps", () => {
    for (const s of ["Like", "Here.", "Uh yeah.", "And", "there is", "You didn't see."]) expect(isScrap(s)).toBe(true);
    for (const s of ["The leg glitched.", "Like I don't know why it lags"]) expect(isScrap(s)).toBe(false);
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
