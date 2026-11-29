// Renders build/logo.svg to the PNGs the app and installer use. Run: npx electron scripts/render-icons.cjs
const { app, BrowserWindow } = require("electron");
const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..");
const svg = readFileSync(join(root, "build", "logo.svg"), "utf8");
const outputs = [
  [1024, "build/icon.png"], // electron-builder makes the .ico from this
  [256, "resources/icon.png"], // window icon
  [32, "resources/tray.png"],
  [64, "resources/tray@2x.png"],
];

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  mkdirSync(join(root, "resources"), { recursive: true });
  // Render once at full size, then scale down for the smaller files.
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="1024" height="1024"></body></html>`;
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString("base64")}`);
  await new Promise((r) => setTimeout(r, 500));
  const full = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
  for (const [size, out] of outputs) {
    writeFileSync(join(root, out), full.resize({ width: size, height: size, quality: "best" }).toPNG());
    console.log("wrote", out, size);
  }
  app.quit();
});
