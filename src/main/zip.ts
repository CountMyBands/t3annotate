// A small zip writer (no zip64: everything T3 takes is far under 4 GB). Pictures and video are
// already compressed, so they're stored; text is deflated.
import { closeSync, openSync, readFileSync, writeSync } from "node:fs";
import { crc32, deflateRawSync } from "node:zlib";

export interface ZipEntry {
  /** Path inside the zip, with forward slashes. */
  name: string;
  /** A file to read, or the contents themselves. */
  path?: string;
  data?: string | Buffer;
}

const STORED = /\.(jpe?g|png|webp|gif|mp4|webm|zip|gz)$/i;

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Writes `entries` to a zip at `out` and returns its size in bytes. */
export function writeZip(out: string, entries: ZipEntry[], when = new Date()): number {
  const { time, date } = dosTime(when);
  const fd = openSync(out, "w");
  const central: Buffer[] = [];
  let offset = 0;
  const write = (buf: Buffer) => {
    writeSync(fd, buf);
    offset += buf.length;
  };
  try {
    for (const entry of entries) {
      const raw = entry.path ? readFileSync(entry.path) : Buffer.from(entry.data ?? "");
      const name = Buffer.from(entry.name.replace(/\\/g, "/"), "utf8");
      const crc = crc32(raw) >>> 0;
      const deflated = STORED.test(entry.name) ? null : deflateRawSync(raw);
      const useDeflate = !!deflated && deflated.length < raw.length;
      const body = useDeflate ? deflated! : raw;
      const method = useDeflate ? 8 : 0;

      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4); // version needed
      local.writeUInt16LE(0x0800, 6); // UTF-8 names
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(raw.length, 22);
      local.writeUInt16LE(name.length, 26);
      local.writeUInt16LE(0, 28);

      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(20, 4); // made by
      header.writeUInt16LE(20, 6); // version needed
      header.writeUInt16LE(0x0800, 8);
      header.writeUInt16LE(method, 10);
      header.writeUInt16LE(time, 12);
      header.writeUInt16LE(date, 14);
      header.writeUInt32LE(crc, 16);
      header.writeUInt32LE(body.length, 20);
      header.writeUInt32LE(raw.length, 24);
      header.writeUInt16LE(name.length, 28);
      // extra, comment, disk, internal attributes, external attributes: 0
      header.writeUInt32LE(offset, 42);
      central.push(header, name);

      write(local);
      write(name);
      write(body);
    }
    const start = offset;
    for (const part of central) write(part);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(offset - start, 12);
    end.writeUInt32LE(start, 16);
    write(end);
  } finally {
    closeSync(fd);
  }
  return offset;
}
