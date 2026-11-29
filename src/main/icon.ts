// Tray icons: the logo when idle, a drawn red dot while recording (drawn in code, no asset needed).
import { crc32, deflateSync } from "node:zlib";
import { join } from "node:path";
import { app, nativeImage, type NativeImage } from "electron";

/** App icons rendered from build/logo.svg by scripts/render-icons.cjs. */
export const resourcePath = (name: string) => join(app.getAppPath(), "resources", name);
export const appIcon = () => nativeImage.createFromPath(resourcePath("icon.png"));

function png(size: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function trayIcon(recording: boolean): NativeImage {
  // Idle: the logo (tray.png, with tray@2x.png picked up for high-DPI). Recording: a red dot.
  if (!recording) {
    const logo = nativeImage.createFromPath(resourcePath("tray.png"));
    if (!logo.isEmpty()) return logo;
  }
  const size = 32;
  const c = (size - 1) / 2;
  const [r, g, b] = recording ? [255, 64, 64] : [129, 140, 248]; // red while recording, T3 indigo otherwise
  const buf = png(size, (x, y) => {
    const d = Math.hypot(x - c, y - c);
    const core = d < 6.5 ? 1 : d < 8 ? 8 - d : 0;
    const ring = Math.abs(d - 12.5) < 1.6 ? 1 - Math.abs(d - 12.5) / 1.6 : 0;
    const a = Math.min(1, core + ring * 0.9);
    const white = core > 0 && d < 3 ? 0.55 : 0;
    return [
      Math.round(r + (255 - r) * white),
      Math.round(g + (255 - g) * white),
      Math.round(b + (255 - b) * white),
      Math.round(a * 255),
    ];
  });
  return nativeImage.createFromBuffer(buf);
}
