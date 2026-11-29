// End-to-end walkthrough test against a running T3 Annotate started with
//   T3ANNOTATE_TEST=1 T3ANNOTATE_ALLOW_INJECTED=1 T3ANNOTATE_TEST_AUDIO=<wav>
// It starts a walkthrough, draws two laser circles with real (injected) side-button input
// while the TTS clip plays as the "mic", finishes, and waits for the review card.
// Usage: node scripts/e2e.mjs [outDir]
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import koffi from "koffi";

const out = resolve(process.argv.slice(2).find((a) => !a.startsWith("--")) ?? ".test/shots");
mkdirSync(out, { recursive: true });
const base = `http://127.0.0.1:${process.env.T3ANNOTATE_TEST_PORT ?? 47290}`;
const post = async (path, body = {}) =>
  (await fetch(base + path, { method: "POST", body: JSON.stringify(body) })).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = (t) => sleep(Math.max(0, t - Date.now()));

const user32 = koffi.load("user32.dll");
const MOUSEINPUT = koffi.struct("MOUSEINPUT", {
  dx: "long",
  dy: "long",
  mouseData: "uint32",
  dwFlags: "uint32",
  time: "uint32",
  dwExtraInfo: "uintptr",
});
const INPUT = koffi.struct("INPUT", { type: "uint32", mi: MOUSEINPUT });
const POINT = koffi.struct("POINT", { x: "long", y: "long" });
const SendInput = user32.func("uint32 __stdcall SendInput(uint32 n, INPUT *inputs, int size)");
const GetCursorPos = user32.func("int __stdcall GetCursorPos(_Out_ POINT *p)");
const SetCursorPos = user32.func("int __stdcall SetCursorPos(int x, int y)");
const GetSystemMetrics = user32.func("int __stdcall GetSystemMetrics(int i)");
const W = GetSystemMetrics(0);
const H = GetSystemMetrics(1);

const mouse = (flags, x = 0, y = 0, data = 0) =>
  SendInput(
    1,
    [{ type: 0, mi: { dx: Math.round((x * 65535) / (W - 1)), dy: Math.round((y * 65535) / (H - 1)), mouseData: data, dwFlags: flags, time: 0, dwExtraInfo: 0 } }],
    koffi.sizeof(INPUT),
  );
const MOVE_ABS = 0x0001 | 0x8000;
const XDOWN = 0x0080;
const XUP = 0x0100;

// Default: synthetic points through the test endpoint (the real cursor is never moved).
// --real-input: SendInput with the actual side button (moves the real cursor; only when nobody is using the PC).
const REAL = process.argv.includes("--real-input");

async function circle(start, end, cx, cy, r) {
  if (!REAL) return syntheticCircle(start, end, cx, cy, r);
  await until(start);
  mouse(MOVE_ABS, cx + r, cy);
  mouse(XDOWN, 0, 0, 2); // XBUTTON2: Mouse 5, the default trigger
  const dur = end - start;
  while (Date.now() < end) {
    const a = ((Date.now() - start) / dur) * Math.PI * 2.2;
    mouse(MOVE_ABS, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.7);
    await sleep(12);
  }
  mouse(XUP, 0, 0, 2);
}

async function syntheticCircle(start, end, cx, cy, r) {
  await until(start);
  const dur = end - start;
  await post("/laser", { type: "down", x: cx + r, y: cy });
  while (Date.now() < end) {
    const a = ((Date.now() - start) / dur) * Math.PI * 2.2;
    void post("/laser", { type: "move", x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.7 });
    await sleep(16);
  }
  await post("/laser", { type: "up", x: cx + r * Math.cos(Math.PI * 2.2), y: cy + Math.sin(Math.PI * 2.2) * r * 0.7 });
}

const saved = {};
GetCursorPos(saved);
try {
  console.log("screen", W, H, "start walkthrough:", await post("/toggle"));
  let state;
  for (let i = 0; i < 100; i++) {
    state = await post("/state");
    if (state.live?.micStartedAt) break;
    await sleep(50);
  }
  const t0 = state.live?.micStartedAt;
  if (!t0) throw new Error(`The mic did not start: ${JSON.stringify(state)}`);
  console.log("mic started", Date.now() - t0, "ms ago");

  // Audio clip: s1 1.0–5.6 s, s2 7.1–10.55 s, s3 12.55–14.9 s.
  const g1 = circle(t0 + 2000, t0 + 4000, W * 0.14, H * 0.13, 90);
  setTimeout(() => void post("/capture", { view: "pill", out: `${out}/pill-recording.png` }), Math.max(0, t0 + 3000 - Date.now()));
  await g1;
  await circle(t0 + 7800, t0 + 9600, W * 0.84, H * 0.86, 80);
  await until(t0 + 16200);
  const stopAt = Date.now();
  console.log("finish walkthrough:", await post("/toggle"));
  for (let i = 0; i < 600; i++) {
    state = await post("/state");
    if (state.phase !== "transcribing") break;
    await sleep(100);
  }
  console.log(`phase ${state.phase} after ${Date.now() - stopAt} ms`);
  await sleep(800); // let thumbnails load and the window settle
  console.log(await post("/capture", { view: "pill", out: `${out}/review.png` }));
  writeFileSync(`${out}/state.json`, JSON.stringify(state, null, 2));
  if (state.phase === "review") {
    for (const a of state.state.session.annotations) {
      console.log(`${a.id} [${(a.startMs / 1000).toFixed(1)}–${(a.endMs / 1000).toFixed(1)}] ${a.laser ? `laser ${a.where}` : "no laser"} frame=${a.frame} "${a.text}"`);
    }
    console.log("dir", state.state.session.dir, "warning", state.state.session.warning);
  } else console.log(JSON.stringify(state.state));
} finally {
  SetCursorPos(saved.x, saved.y);
}
