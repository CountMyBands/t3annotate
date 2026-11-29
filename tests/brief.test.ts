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
    expect(text).toContain("Full transcript: C:\\rec\\transcript.md");
  });

  it("names the PC that has the files when the thread is on another device", () => {
    const text = brief({ ...base, recordedOn: "GAMING-PC" });
    expect(text).toContain("Video (on GAMING-PC, the PC that recorded this): C:\\rec\\session.mp4");
    expect(text).toContain("Full transcript (on GAMING-PC, the PC that recorded this): C:\\rec\\transcript.md");
  });

  it("points at attached files instead of paths", () => {
    const text = brief({ ...base, recordedOn: "GAMING-PC", attachedFiles: { video: "a.mp4", transcript: "a.md" } });
    expect(text).toContain("Video: attached (a.mp4)");
    expect(text).toContain("Full transcript: attached (a.md)");
    expect(text).not.toContain("C:\\rec\\session");
  });

  it("names the PC only for files that stayed behind", () => {
    const text = brief({ ...base, recordedOn: "GAMING-PC", attachedFiles: { transcript: "a.md" } });
    expect(text).toContain("Video (on GAMING-PC, the PC that recorded this): C:\\rec\\session.mp4");
    expect(text).toContain("Full transcript: attached (a.md)");
  });
});
