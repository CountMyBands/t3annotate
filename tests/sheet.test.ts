import { describe, expect, it } from "vitest";
import { sheetArgs } from "../src/main/pipeline";
import type { Annotation } from "../src/shared/types";

const box = { x0: 0.4, y0: 0.4, x1: 0.5, y1: 0.5 };
const mark = (startMs: number, endMs: number) => ({ startMs, endMs, frameMs: endMs + 200, box });
const note = (marks: ReturnType<typeof mark>[]): Annotation =>
  ({
    id: "g1",
    startMs: marks[0]!.startMs,
    endMs: marks.at(-1)!.endMs,
    text: "here",
    laser: true,
    marks,
    frameMs: marks.at(-1)!.frameMs,
  }) as Annotation;
const opts = { width: 2560, height: 1440, durationMs: 60_000 };
const seeks = (args: string[]) => args.flatMap((a, i) => (a === "-ss" ? [args[i + 1]!] : []));

describe("sheetArgs", () => {
  it("decodes the frame the top picture and the zoom share once", () => {
    const args = sheetArgs(note([mark(5000, 6000)]), "v.mp4", "o.jpg", opts);
    const times = seeks(args);
    expect(new Set(times).size).toBe(times.length);
    // Top picture, the zoom at the same moment, the zoom just before, four strip frames: 6 times.
    expect(times).toHaveLength(6);
    expect(args.join(" ")).toMatch(/split=2\[f\]\[z0\]/);
  });

  it("splits a shared frame after the blur", () => {
    const args = sheetArgs(note([mark(5000, 6000)]), "v.mp4", "o.jpg", { ...opts, blur: { x0: 0, y0: 0, x1: 1, y1: 0.1 } });
    const graph = args[args.indexOf("-filter_complex") + 1]!;
    expect(graph).toMatch(/overlay=[^;]*,split=2\[f\]\[z0\]/);
    expect(seeks(args)).toHaveLength(6);
  });
});
