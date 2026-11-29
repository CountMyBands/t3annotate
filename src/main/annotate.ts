// Pairs laser gestures with what was said. Pure functions, all times in ms from the video start.
import type { Annotation, TimedWord } from "../shared/types";

export interface GestureSpan {
  startMs: number;
  endMs: number;
  /** Centre of the stroke as a fraction of its display (0..1). */
  cx: number;
  cy: number;
}

export interface Sentence {
  startMs: number;
  endMs: number;
  words: TimedWord[];
}

/** Speech before/after a stroke that still counts as talking about it. */
const PAD_MS = 700;
/** A stroke with no overlapping speech takes the nearest sentence within this gap. */
const NEAREST_MS = 2500;
/** Unpointed sentences closer than this are one note. */
const MERGE_GAP_MS = 1500;
/** Pause that ends a sentence even without punctuation. */
const PAUSE_MS = 900;
/** Frame taken just after release, so the full trail is in it. */
const FRAME_AFTER_RELEASE_MS = 120;

export function sentences(words: TimedWord[]): Sentence[] {
  const out: Sentence[] = [];
  let current: TimedWord[] = [];
  words.forEach((word, i) => {
    current.push(word);
    const next = words[i + 1];
    const ends = /[.?!]["')\]]?$/.test(word.text) || !next || next.startMs - word.endMs > PAUSE_MS;
    if (ends) {
      out.push({ startMs: current[0]!.startMs, endMs: word.endMs, words: current });
      current = [];
    }
  });
  return out;
}

export function joinWords(words: TimedWord[]): string {
  return words
    .map((w) => w.text)
    .join(" ")
    .replace(/\s+([,.;:?!])/g, "$1")
    .trim();
}

export function applyReplacements(text: string, replacements: Record<string, string>): string {
  let out = text;
  for (const [from, to] of Object.entries(replacements)) {
    if (!from) continue;
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`\\b${escaped}\\b`, "gi"), to);
  }
  return out;
}

export function whereOnScreen(cx: number, cy: number): string {
  const col = cx < 1 / 3 ? "left" : cx > 2 / 3 ? "right" : "";
  const row = cy < 1 / 3 ? "top" : cy > 2 / 3 ? "bottom" : "";
  if (row && col) return `${row}-${col}`;
  return row || col || "centre";
}

const gap = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  Math.max(0, Math.max(aStart, bStart) - Math.min(aEnd, bEnd));

export function buildAnnotations(
  words: TimedWord[],
  gestures: GestureSpan[],
  opts: { durationMs: number; maxFrames: number; replacements?: Record<string, string> },
): Annotation[] {
  const all = sentences(words);
  const owned = gestures.map(() => [] as TimedWord[]);
  const loose: Sentence[] = [];

  for (const sentence of all) {
    const hits = gestures
      .map((g, i) => ({ i, g }))
      .filter(({ g }) => gap(sentence.startMs - PAD_MS, sentence.endMs + PAD_MS, g.startMs, g.endMs) === 0);
    if (hits.length === 0) loose.push(sentence);
    else if (hits.length === 1) owned[hits[0]!.i]!.push(...sentence.words);
    else {
      // Several strokes during one sentence: each word goes to the nearest stroke.
      for (const word of sentence.words) {
        const best = hits.reduce((a, b) =>
          gap(word.startMs, word.endMs, b.g.startMs, b.g.endMs) < gap(word.startMs, word.endMs, a.g.startMs, a.g.endMs)
            ? b
            : a,
        );
        owned[best.i]!.push(word);
      }
    }
  }

  // A silent stroke takes the closest unclaimed sentence nearby ("…and this" said just after).
  gestures.forEach((g, i) => {
    if (owned[i]!.length > 0) return;
    let bestIdx = -1;
    let bestGap = NEAREST_MS;
    loose.forEach((s, idx) => {
      const d = gap(s.startMs, s.endMs, g.startMs, g.endMs);
      if (d <= bestGap) {
        bestGap = d;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) owned[i]!.push(...loose.splice(bestIdx, 1)[0]!.words);
  });

  const fix = (text: string) => applyReplacements(text, opts.replacements ?? {});
  const notes: Annotation[] = gestures.map((g, i) => {
    const w = owned[i]!;
    const startMs = Math.min(g.startMs, w[0]?.startMs ?? Infinity);
    const endMs = Math.max(g.endMs, w.at(-1)?.endMs ?? -Infinity);
    return {
      id: `g${i + 1}`,
      startMs,
      endMs,
      text: fix(joinWords(w)),
      laser: true,
      where: whereOnScreen(g.cx, g.cy),
      focus: { x: g.cx, y: g.cy },
      frameMs: Math.min(opts.durationMs - 50, g.endMs + FRAME_AFTER_RELEASE_MS),
    };
  });

  // Speech with no pointing becomes its own notes, merged when close together.
  const groups: Sentence[][] = [];
  for (const s of loose) {
    const last = groups.at(-1);
    if (last && s.startMs - last.at(-1)!.endMs < MERGE_GAP_MS) last.push(s);
    else groups.push([s]);
  }
  groups.forEach((group, i) => {
    const w = group.flatMap((s) => s.words);
    const startMs = w[0]!.startMs;
    const endMs = w.at(-1)!.endMs;
    notes.push({
      id: `s${i + 1}`,
      startMs,
      endMs,
      text: fix(joinWords(w)),
      laser: false,
      frameMs: Math.max(0, Math.min(opts.durationMs - 50, Math.round((startMs + endMs) / 2))),
    });
  });

  notes.sort((a, b) => a.startMs - b.startMs);
  // Every laser note gets a frame; unpointed notes share what is left of the budget, earliest first.
  let budget = Math.max(0, opts.maxFrames - notes.filter((n) => n.laser).length);
  for (const note of notes) {
    if (!note.laser) {
      if (budget > 0) budget--;
      else note.frameMs = -1;
    }
  }
  return notes;
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
