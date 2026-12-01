import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { writeZip } from "../src/main/zip";

const dir = mkdtempSync(join(tmpdir(), "t3a-zip-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Reads a zip's entries back from its central directory. */
function readZip(path: string): Record<string, Buffer> {
  const buf = readFileSync(path);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out: Record<string, Buffer> = {};
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const offset = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    const localName = buf.readUInt16LE(offset + 26);
    const data = buf.subarray(offset + 30 + localName, offset + 30 + localName + size);
    out[name] = method === 8 ? inflateRawSync(data) : Buffer.from(data);
    at += 46 + nameLen;
  }
  return out;
}

describe("zip", () => {
  const picture = Buffer.alloc(5000, 7);
  writeFileSync(join(dir, "a.jpg"), picture);
  const text = "# Transcript\n\n" + "[0:01] point at the thing ".repeat(200);
  const zip = join(dir, "out.zip");
  const size = writeZip(zip, [
    { name: "annotation-x/README.md", data: text },
    { name: "annotation-x/images/01.jpg", path: join(dir, "a.jpg") },
    { name: "annotation-x/notes.json", data: "[]" },
  ]);

  it("holds every file, text deflated and pictures stored", () => {
    expect(size).toBe(readFileSync(zip).length);
    const entries = readZip(zip);
    expect(Object.keys(entries)).toEqual(["annotation-x/README.md", "annotation-x/images/01.jpg", "annotation-x/notes.json"]);
    expect(entries["annotation-x/README.md"]!.toString()).toBe(text);
    expect(entries["annotation-x/images/01.jpg"]!.equals(picture)).toBe(true);
    expect(size).toBeLessThan(text.length + picture.length);
  });

  it.runIf(process.platform === "win32")("opens with Windows tar", () => {
    // Windows' own tar reads zips; the GNU tar that Git Bash puts first on PATH doesn't.
    const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    const listed = execFileSync(tar, ["-tf", zip], { encoding: "utf8" }).trim().split(/\r?\n/);
    expect(listed).toEqual(["annotation-x/README.md", "annotation-x/images/01.jpg", "annotation-x/notes.json"]);
    execFileSync(tar, ["-xf", zip, "-C", dir]);
    expect(readFileSync(join(dir, "annotation-x", "README.md"), "utf8")).toBe(text);
  });
});
