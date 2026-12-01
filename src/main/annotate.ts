// Pairs laser gestures with what was said. Pure functions, all times in ms from the video start.
import type { Annotation, Box, Mark, TimedWord } from "../shared/types";

export interface GestureSpan {
  startMs: number;
  endMs: number;
  /** Centre of the stroke as a fraction of its display (0..1). */
  cx: number;
  cy: number;
  /** Bounds of the stroke as fractions of its display; a point at the centre when missing. */
  box?: Box;
  /** The display's size in physical pixels. */
  screen?: { width: number; height: number };
  /** The window the stroke started over. */
  window?: { app: string | null; title: string | null };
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
/** A scrap of a note ("Like", "Here.") joins a neighbour this close. */
const SCRAP_JOIN_MS = 3000;
/** One sentence over more strokes than this is split between them instead of joining them. */
const MAX_MARKS = 3;
/** Talk about stopping the recording counts only this close to the end. */
const STOP_TALK_MS = 6000;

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

/** Sounds that carry nothing: removed from notes (the transcript file keeps them). */
const HESITATIONS = /(^|[\s,])(?:um+|uh+m*|erm+|er|hmm+|mm+|ah+)(?=$|[\s,.?!])[,]?/gi;

/** Takes out "um"/"uh" and stutters ("the the"), and tidies the spacing they leave. */
export function tidyText(text: string): string {
  let out = text.replace(HESITATIONS, "$1");
  out = out.replace(/\b(\w+)(?:[,]?\s+\1\b)+/gi, "$1");
  out = out
    .replace(/\s+([,.;:?!])/g, "$1")
    .replace(/([,.;:?!]){2,}/g, "$1")
    .replace(/^[\s,.;:]+/, "")
    .replace(/[\s,;:]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (/^[,.;:?!]*$/.test(out)) return "";
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Words that don't say anything on their own: a note of only these is a scrap. */
const FILLER = new Set(
  "a an and but so or like yeah yes yep ok okay oh well right here there this that see look just i um uh you know mean it is was the then also uhh hmm".split(
    " ",
  ),
);

const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
/** Words in a note that aren't filler. */
export function contentWords(text: string): number {
  return tokens(text).filter((w) => !FILLER.has(w)).length;
}
/** "Like", "Here.", "Uh yeah.", "And", "You didn't see": too little to be a note of its own. */
export function isScrap(text: string): boolean {
  const n = tokens(text).length;
  return n === 0 || (n <= 3 && contentWords(text) <= 1);
}

/** Talk about T3 Annotate's own controls at the end ("you do control alt", "stop recording"). */
const STOP_TALK =
  /\b(control|ctrl)\b.*\b(alt|shift)\b|\bstop(ping)? (the )?record(ing)?\b|\b(finish|end)(ing)? (the )?(recording|annotation)\b|\b(hotkey|shortcut) to (stop|finish)\b/i;

export function whereOnScreen(cx: number, cy: number): string {
  const col = cx < 1 / 3 ? "left" : cx > 2 / 3 ? "right" : "";
  const row = cy < 1 / 3 ? "top" : cy > 2 / 3 ? "bottom" : "";
  if (row && col) return `${row}-${col}`;
  return row || col || "centre";
}

const gap = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  Math.max(0, Math.max(aStart, bStart) - Math.min(aEnd, bEnd));

const overlapMs = (aStart: number, aEnd: number, bStart: number, bEnd: number) =>
  Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));

export function buildAnnotations(
  words: TimedWord[],
  gestures: GestureSpan[],
  opts: { durationMs: number; replacements?: Record<string, string> },
): Annotation[] {
  const fix = (text: string) => applyReplacements(text, opts.replacements ?? {});
  const frameAt = (ms: number) => Math.max(0, Math.min(opts.durationMs - 50, ms));
  const touches = (s: Sentence, g: GestureSpan) => gap(s.startMs - PAD_MS, s.endMs + PAD_MS, g.startMs, g.endMs) === 0;

  // Talk about stopping the recording, said at the very end with no pointing, isn't a note.
  const all = sentences(words).filter(
    (s) =>
      !(
        s.startMs > opts.durationMs - STOP_TALK_MS &&
        STOP_TALK.test(joinWords(s.words)) &&
        !gestures.some((g) => touches(s, g))
      ),
  );

  // Strokes that share a sentence are one note: "this … and this" while pointing at two things.
  const parent = gestures.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const owned = gestures.map(() => [] as TimedWord[]);
  const loose: Sentence[] = [];
  for (const sentence of all) {
    const hits = gestures.map((g, i) => ({ i, g })).filter(({ g }) => touches(sentence, g));
    if (hits.length === 0) loose.push(sentence);
    else if (hits.length <= MAX_MARKS) {
      for (const h of hits.slice(1)) parent[find(h.i)] = find(hits[0]!.i);
      // The whole sentence goes to the stroke it overlaps most; the group shares it below.
      const best = hits.reduce((a, b) =>
        overlapMs(sentence.startMs, sentence.endMs, b.g.startMs, b.g.endMs) >
        overlapMs(sentence.startMs, sentence.endMs, a.g.startMs, a.g.endMs)
          ? b
          : a,
      );
      owned[best.i]!.push(...sentence.words);
    } else {
      // A long run-on sentence over many strokes: each word goes to the nearest stroke.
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

  const groups = new Map<number, number[]>();
  gestures.forEach((_, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), i]);
  });

  // A silent stroke group takes the closest unclaimed sentence nearby ("…and this" said just after).
  for (const members of groups.values()) {
    if (members.some((i) => owned[i]!.length > 0)) continue;
    const first = gestures[members[0]!]!;
    const last = gestures[members.at(-1)!]!;
    let bestIdx = -1;
    let bestGap = NEAREST_MS;
    loose.forEach((s, idx) => {
      const d = gap(s.startMs, s.endMs, first.startMs, last.endMs);
      if (d <= bestGap) {
        bestGap = d;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) owned[members[0]!]!.push(...loose.splice(bestIdx, 1)[0]!.words);
  }

  const markOf = (g: GestureSpan): Mark => ({
    startMs: g.startMs,
    endMs: g.endMs,
    box: g.box ?? { x0: g.cx, y0: g.cy, x1: g.cx, y1: g.cy },
    ...(g.screen ? { screen: g.screen } : {}),
    frameMs: frameAt(g.endMs + FRAME_AFTER_RELEASE_MS),
  });

  let notes: Annotation[] = [];
  let n = 0;
  for (const members of groups.values()) {
    const strokes = members.map((i) => gestures[i]!).sort((a, b) => a.startMs - b.startMs);
    const w = members.flatMap((i) => owned[i]!).sort((a, b) => a.startMs - b.startMs);
    const marks = strokes.map(markOf);
    const last = strokes.at(-1)!;
    notes.push({
      id: `g${++n}`,
      startMs: Math.min(strokes[0]!.startMs, w[0]?.startMs ?? Infinity),
      endMs: Math.max(last.endMs, w.at(-1)?.endMs ?? -Infinity),
      text: tidyText(fix(joinWords(w))),
      laser: true,
      where: [...new Set(strokes.map((g) => whereOnScreen(g.cx, g.cy)))].join(", "),
      focus: { x: last.cx, y: last.cy },
      marks,
      ...(strokes[0]!.window ? { window: strokes[0]!.window } : {}),
      frameMs: marks.at(-1)!.frameMs,
    });
  }

  // Speech with no pointing becomes its own notes, merged when close together.
  const speech: Sentence[][] = [];
  for (const s of loose) {
    const last = speech.at(-1);
    if (last && s.startMs - last.at(-1)!.endMs < MERGE_GAP_MS) last.push(s);
    else speech.push([s]);
  }
  speech.forEach((group, i) => {
    const w = group.flatMap((s) => s.words);
    const startMs = w[0]!.startMs;
    const endMs = w.at(-1)!.endMs;
    notes.push({
      id: `s${i + 1}`,
      startMs,
      endMs,
      text: tidyText(fix(joinWords(w))),
      laser: false,
      frameMs: frameAt(Math.round((startMs + endMs) / 2)),
    });
  });

  notes.sort((a, b) => a.startMs - b.startMs);
  notes = joinScraps(notes);
  return notes;
}

/**
 * Scraps ("Like", "Here.", "Uh yeah.") join the note next to them. A scrap with a laser stroke
 * gives its stroke to that note, so no note is a bare circle; a scrap of pure filler with no
 * neighbour is dropped.
 */
function joinScraps(input: Annotation[]): Annotation[] {
  const notes = input.map((n) => ({ ...n, marks: n.marks ? [...n.marks] : undefined }));
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    if (!isScrap(note.text) || notes.length === 1) continue;
    const prev = notes[i - 1];
    const next = notes[i + 1];
    const gapPrev = prev ? note.startMs - prev.endMs : Infinity;
    const gapNext = next ? next.startMs - note.endMs : Infinity;
    // A scrap usually finishes what came before it ("…like right there?" "Like").
    const into = gapPrev <= SCRAP_JOIN_MS && (gapPrev <= gapNext || !next || isScrap(next.text)) ? prev : gapNext <= SCRAP_JOIN_MS ? next : undefined;
    if (!into) {
      if (!note.laser && contentWords(note.text) === 0) {
        notes.splice(i, 1);
        i--;
      }
      continue;
    }
    const marks = [...(into.marks ?? []), ...(note.marks ?? [])];
    if (marks.length > MAX_MARKS) continue;
    const before = into.startMs <= note.startMs;
    const text = contentWords(note.text) === 0 ? into.text : before ? `${into.text} ${note.text}` : `${note.text} ${into.text}`;
    into.text = tidyText(text);
    into.startMs = Math.min(into.startMs, note.startMs);
    into.endMs = Math.max(into.endMs, note.endMs);
    if (note.laser) {
      marks.sort((a, b) => a.startMs - b.startMs);
      into.marks = marks;
      into.laser = true;
      into.where = [...new Set([into.where, note.where].filter(Boolean))].join(", ");
      // The picture is taken after the last stroke, with its trail.
      if (marks.at(-1) === note.marks?.at(-1)) {
        into.frameMs = note.frameMs;
        into.focus = note.focus;
      }
      into.window ??= note.window;
    }
    notes.splice(i, 1);
    i = Math.max(-1, i - 2); // the merged note may now be a scrap's neighbour again
  }
  return notes;
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
