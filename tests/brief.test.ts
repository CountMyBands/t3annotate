import { describe, expect, it } from "vitest";
import {
  brief,
  formatWhen,
  bundleReadme,
  imageLabels,
  markPixels,
  notesPerImage,
  stripTimes,
  zoomRect,
  type BriefInput,
  type BundleInfo,
} from "../src/main/pipeline";
import type { Annotation } from "../src/shared/types";

const note: Annotation = {
  id: "g1",
  startMs: 2000,
  endMs: 6000,
  text: "circle this",
  laser: true,
  where: "centre",
  marks: [{ startMs: 2000, endMs: 3000, box: { x0: 0.4, y0: 0.4, x1: 0.5, y1: 0.5 }, screen: { width: 1920, height: 1080 }, frameMs: 3120 }],
  window: { app: "chrome.exe", title: "Sign in - Google Chrome" },
  input: "left click at 812,440 (0:02.4)",
  frame: "01.jpg",
  sheet: "g1.jpg",
  frameMs: 3120,
};
const bundle: BundleInfo = {
  name: "annotation-x.zip",
  folder: "annotation-x",
  contents: ["README.md", "images/", "frames/", "transcript.md", "input.md", "notes.json"],
  files: { g1: { image: "images/01.jpg", frame: "frames/01.jpg" } },
};
const base: BriefInput = {
  durationMs: 13000,
  app: "chrome.exe",
  window: { app: "chrome.exe", title: "Sign in - Google Chrome" },
  machine: "GAMING-PC",
  recordedAt: new Date(2026, 10, 30, 15, 45).getTime(),
  notes: [note],
  images: { g1: "image 1" },
  sheets: true,
  bundle,
  video: { kind: "full", parts: [{ name: "annotation-x.mp4", startMs: 0, endMs: 13000 }] },
  dir: "C:\\rec",
  videoPath: "C:\\rec\\session.mp4",
};

describe("brief", () => {
  it("says what this is, where everything is and what to do, and nothing more", () => {
    expect(brief(base)).toBe(
      [
        'Screen annotation · 0:13 · chrome.exe "Sign in - Google Chrome"',
        "",
        `Recorded with T3 Annotate on GAMING-PC, ${formatWhen(base.recordedAt!)}: the person pointed at their screen with a laser and talked through 1 note, each something for you to look at or change.`,
        "",
        "1. Unzip the attached annotation-x.zip (`unzip annotation-x.zip`, or `Expand-Archive annotation-x.zip` in PowerShell).",
        "2. Read annotation-x/README.md: every note, which attached image shows it, and what each other file is.",
        "3. Work through the notes in order. When one isn't clear from its picture, check the video (annotation-x.mp4, attached) and the other files.",
      ].join("\n"),
    );
  });

  it("doesn't repeat what the README has", () => {
    const text = brief(base);
    expect(text).not.toContain("circle this");
    expect(text).not.toContain("transcript.md");
    expect(text).not.toContain("top to bottom");
  });

  it("names a long video's parts by the first and last", () => {
    const parts = [1, 2, 3].map((n) => ({ name: `annotation-x-video-${n}.mp4`, startMs: (n - 1) * 60000, endMs: n * 60000 }));
    expect(brief({ ...base, video: { kind: "full", parts } })).toContain(
      "check the video (annotation-x-video-1.mp4 to annotation-x-video-3.mp4, attached)",
    );
  });

  it("names the zip's path when it isn't attached", () => {
    const text = brief({ ...base, video: null, bundle: { ...bundle, path: "C:\\rec\\annotation-x.zip" } });
    expect(text).toContain("1. Unzip C:\\rec\\annotation-x.zip on GAMING-PC");
    expect(text).toContain("every note, its picture, and what each other file is");
    expect(text).toContain("check the video (the README says where it is)");
  });

  it("points at the folder when there's no zip", () => {
    expect(brief({ ...base, video: null, bundle: null })).toContain("1. Open C:\\rec on GAMING-PC");
  });

  it("says when it's a test", () => {
    expect(brief({ ...base, test: true })).toContain("TEST ONLY");
    expect(brief(base)).not.toContain("TEST ONLY");
  });
});

describe("README in the zip", () => {
  it("has every note in full: what was said, the laser in pixels, pressed and its pictures", () => {
    const text = bundleReadme(base, bundle);
    expect(text).toContain('### 1. [0:02–0:06] "circle this"  (laser, centre: x 768–960, y 432–540 of 1920×1080)');
    expect(text).toContain("- Pressed: left click at 812,440 (0:02.4)");
    expect(text).toContain("- Picture: image 1 in the message, images/01.jpg, whole screen frames/01.jpg");
    // Same window as the header: not repeated.
    expect(text).not.toContain("- Window:");
    expect(text).not.toContain("- README.md");
  });

  it("names a note's window when it differs", () => {
    const text = bundleReadme({ ...base, notes: [{ ...note, window: { app: "Code.exe", title: "index.ts" } }] }, bundle);
    expect(text).toContain('- Window: Code.exe "index.ts"');
  });

  it("says where the video is: attached, in parts, smaller, or left on the PC", () => {
    expect(bundleReadme(base, bundle)).toContain("The screen with the mic, 0:13, attached to the message as annotation-x.mp4.");
    const parts = [
      { name: "annotation-x-video-1.mp4", startMs: 0, endMs: 100000 },
      { name: "annotation-x-video-2.mp4", startMs: 100000, endMs: 190000 },
    ];
    const long = bundleReadme({ ...base, durationMs: 190000, video: { kind: "full", parts } }, bundle);
    expect(long).toContain("attached to the message in 2 parts. Each part starts at 0:00");
    expect(long).toContain("- annotation-x-video-1.mp4: 0:00–1:40\n- annotation-x-video-2.mp4: 1:40–3:10");
    expect(bundleReadme({ ...base, video: { ...base.video!, kind: "smaller" } }, bundle)).toContain(
      "Made smaller to fit; the original is C:\\rec\\session.mp4 on GAMING-PC.",
    );
    expect(bundleReadme({ ...base, video: null, videoTooBig: true }, bundle)).toContain("Too big to send: it's C:\\rec\\session.mp4 on GAMING-PC.");
  });

  it("explains the files and the note image layout", () => {
    const text = bundleReadme(base, bundle);
    expect(text).toContain("- transcript.md: everything said, word for word, with times");
    expect(text).toContain("Each note image, top to bottom");
  });
});

describe("images", () => {
  it("fits every note: one image each, or stacked when there are more notes than slots", () => {
    expect(notesPerImage(6, 8)).toBe(1);
    expect(notesPerImage(13, 7)).toBe(2);
    expect(notesPerImage(20, 7)).toBe(3);
  });

  it("labels stacked images by position", () => {
    expect(imageLabels([{ path: "a", notes: ["g1", "g2"] }, { path: "b", notes: ["s1"] }])).toEqual({
      g1: "image 1 (top)",
      g2: "image 1 (bottom)",
      s1: "image 2",
    });
  });

  it("zooms on a stroke with room around it, inside the screen", () => {
    const r = zoomRect({ x0: 0.95, y0: 0.95, x1: 0.99, y1: 0.99 }, 1920, 1080);
    expect(r.w / r.h).toBeCloseTo(16 / 9, 1);
    expect(r.x + r.w).toBeLessThanOrEqual(1920);
    expect(r.y + r.h).toBeLessThanOrEqual(1080);
    expect(r.w).toBeGreaterThanOrEqual(1920 * 0.22 - 2);
  });

  it("spreads the strip across the pointing", () => {
    // The stroke runs 2.0–3.0 s: the strip covers 0.5 s either side.
    expect(stripTimes(note, 13000)).toEqual([1500, 2167, 2833, 3500]);
  });

  it("gives the box as percentages without a screen size", () => {
    expect(markPixels({ startMs: 0, endMs: 1, box: { x0: 0.1, y0: 0.2, x1: 0.3, y1: 0.4 }, frameMs: 1 })).toBe(
      "x 10%–30%, y 20%–40% of the screen",
    );
  });
});
