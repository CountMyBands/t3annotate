import { describe, expect, it } from "vitest";
import { brief } from "../src/main/pipeline";
import type { Annotation } from "../src/shared/types";

const note: Annotation = { id: "1", startMs: 2000, endMs: 6000, text: "circle this", laser: true, where: "centre", frame: "1.jpg", frameMs: 4000 };
const base = {
  durationMs: 13000,
  app: "chrome.exe",
  notes: [note],
  videoPath: "C:\\rec\\session.mp4",
  transcriptPath: "C:\\rec\\transcript.md",
  framesDir: "C:\\rec\\frames",
  attached: [note],
  inlinePaths: false,
};

describe("brief", () => {
  it("lists the video and transcript paths for a thread on this PC", () => {
    const text = brief(base);
    expect(text).toContain('"circle this"  (laser, centre) → image 1');
    expect(text).toContain("Video: C:\\rec\\session.mp4");
    expect(text).not.toContain("not this machine");
  });

  it("says which PC has the files when the thread is on another device", () => {
    const text = brief({ ...base, recordedOn: "GAMING-PC" });
    expect(text).toContain("Video and full transcript are on GAMING-PC (the PC that recorded this), not this machine:");
    expect(text).toContain("Video: C:\\rec\\session.mp4");
  });
});
