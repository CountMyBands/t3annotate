// What goes with a message besides the note images: a zip with everything about the recording,
// and the video beside it, cut into parts when it's over T3's per-file limit.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Annotation } from "../shared/types";
import type { BundleInfo } from "./pipeline";
import { shrinkVideo, splitVideo } from "./pipeline";
import { writeZip, type ZipEntry } from "./zip";

/** The files from the recording's folder that go in the zip, as they are. */
const SESSION_FILES = ["transcript.md", "input.md", "words.json", "laser.json"];

export interface BundleRequest {
  id: string;
  dir: string;
  notes: Annotation[];
  /** README.md, written once the zip's contents are known. */
  readme: (info: BundleInfo) => string;
}

const sizeOf = (path: string) => (existsSync(path) ? statSync(path).size : 0);

/**
 * Writes `annotation-<id>.zip` in the recording's folder: everything but the video, which goes
 * on its own (see prepareVideo). Returns null when the zip couldn't be made.
 */
export async function makeBundle(req: BundleRequest): Promise<{ path: string; size: number; info: BundleInfo } | null> {
  try {
    const folder = `annotation-${req.id}`;
    const entries: ZipEntry[] = [];
    const files: BundleInfo["files"] = {};
    const contents = ["README.md"];
    const add = (name: string, path: string) => entries.push({ name: `${folder}/${name}`, path });

    req.notes.forEach((note, i) => {
      const n = String(i + 1).padStart(2, "0");
      const sheet = note.sheet ? join(req.dir, "sheets", note.sheet) : null;
      const frame = note.frame ? join(req.dir, "frames", note.frame) : null;
      const own: { image?: string; frame?: string } = {};
      if (sheet && existsSync(sheet)) add((own.image = `images/${n}.jpg`), sheet);
      if (frame && existsSync(frame)) add((own.frame = `frames/${n}.jpg`), frame);
      files[note.id] = own;
    });
    if (Object.values(files).some((f) => f.image)) contents.push("images/");
    if (Object.values(files).some((f) => f.frame)) contents.push("frames/");

    for (const name of SESSION_FILES) {
      const path = join(req.dir, name);
      if (existsSync(path)) {
        add(name, path);
        contents.push(name);
      }
    }
    entries.push({ name: `${folder}/notes.json`, data: JSON.stringify(req.notes, null, 2) });
    contents.push("notes.json");

    const info: BundleInfo = { name: `${folder}.zip`, folder, contents, files };
    entries.unshift({ name: `${folder}/README.md`, data: req.readme(info) });
    const path = join(req.dir, info.name);
    const size = writeZip(path, entries);
    return { path, size, info };
  } catch (error) {
    console.error("[bundle]", error);
    return null;
  }
}

export interface VideoPart {
  path: string;
  startMs: number;
  endMs: number;
}

/** The video to attach: as recorded, or a smaller copy, in as few parts of `limit` bytes as it takes. */
export interface PreparedVideo {
  kind: "full" | "smaller";
  parts: VideoPart[];
}

/** Removes the copies made for sending (parts and the smaller video). */
export function removeVideoCopies(dir: string, remove: (path: string) => void): void {
  for (const name of readdirSync(dir)) {
    if (/^video-(part\d+\.mp4|parts\.csv|small\.mp4)$/.test(name)) remove(join(dir, name));
  }
}

/**
 * The video in at most `maxParts` files of up to `limit` bytes each. Over that, a smaller copy
 * is made first. Null when there's no video or it still won't fit.
 */
export async function prepareVideo(
  video: string,
  dir: string,
  durationMs: number,
  limit: number,
  maxParts: number,
): Promise<PreparedVideo | null> {
  if (maxParts < 1 || sizeOf(video) === 0) return null;
  try {
    let source = video;
    let kind: PreparedVideo["kind"] = "full";
    if (sizeOf(video) > limit * maxParts * 0.95) {
      source = join(dir, "video-small.mp4");
      kind = "smaller";
      await shrinkVideo(video, source, durationMs, limit * maxParts * 0.85);
    }
    const size = sizeOf(source);
    if (size <= limit) return { kind, parts: [{ path: source, startMs: 0, endMs: durationMs }] };
    // Cuts land on keyframes (every 2 s), so parts vary a little: try one more if one's over.
    for (let n = Math.ceil(size / (limit * 0.9)); n <= maxParts; n++) {
      const parts = await splitVideo(source, dir, n, durationMs);
      if (parts.length > 0 && parts.length <= maxParts && parts.every((p) => sizeOf(p.path) <= limit)) {
        return { kind, parts };
      }
    }
  } catch (error) {
    console.error("[video]", error);
  }
  return null;
}
