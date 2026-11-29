// Child process that owns the native speech model, the way T3 Code's server does
// (apps/server/src/speech/native.ts): native inference stays out of the Electron main
// process, and a crash here cannot take the app down.
import { readFileSync } from "node:fs";
import * as speech from "transcribe-cpp";

type Request =
  | { kind: "load"; modelPath: string; vadPath: string }
  | { kind: "transcribe"; id: number; pcmPath: string };

export interface TimedWord {
  text: string;
  startMs: number;
  endMs: number;
}

const SAMPLE_RATE = 16_000;
/** Parakeet has no long-form mode here, so speech is cut into VAD chunks of at most this length. */
const MAX_CHUNK_MS = 20_000;

let model: speech.TranscribeModel | undefined;
let vadModel: speech.TranscribeModel | undefined;

const send = (message: unknown) => process.send?.(message);

process.on("message", async (message: Request) => {
  try {
    if (message.kind === "load") {
      const gpu = speech.getAvailableBackends().find((b) => b.deviceType === "gpu");
      model = await speech.TranscribeModel.load(message.modelPath, gpu ? { device: gpu } : { backend: "cpu" });
      try {
        vadModel = await speech.TranscribeModel.load(message.vadPath, { backend: "cpu" });
      } catch {
        vadModel = undefined;
      }
      // Warm up so the first real walkthrough does not pay for shader compilation.
      await model.transcribe(new Float32Array(SAMPLE_RATE), { timestamps: "word" });
      send({ kind: "loaded", backend: model.backend, vad: vadModel !== undefined });
    } else if (message.kind === "transcribe") {
      if (!model) throw new Error("The speech model is not loaded yet.");
      const buf = readFileSync(message.pcmPath);
      const pcm = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      const words: TimedWord[] = [];
      for (const [startSample, endSample] of await speechChunks(pcm)) {
        const result = await model.transcribe(pcm.subarray(startSample, endSample), { timestamps: "word" });
        const offsetMs = (startSample / SAMPLE_RATE) * 1000;
        for (const w of result.words) {
          const text = w.text.trim();
          if (text) words.push({ text, startMs: offsetMs + w.t0Ms, endMs: offsetMs + w.t1Ms });
        }
      }
      send({ kind: "transcribed", id: message.id, words });
    }
  } catch (error) {
    send({
      kind: "error",
      id: "id" in message ? message.id : undefined,
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    });
  }
});

/** Sample ranges that contain speech, each short enough for one Parakeet pass. */
async function speechChunks(pcm: Float32Array): Promise<Array<[number, number]>> {
  const maxChunk = (MAX_CHUNK_MS / 1000) * SAMPLE_RATE;
  let ranges: Array<[number, number]> = [];
  if (vadModel) {
    try {
      const vad = vadModel.createVadSession({ nThreads: 1 });
      const result = await vad.run(pcm, { speechPadMs: 250, minSilenceMs: 400, maxSpeechMs: MAX_CHUNK_MS });
      vad.dispose();
      ranges = result.segments.map((s) => [Math.max(0, s.startSample), Math.min(pcm.length, s.endSample)]);
    } catch {
      ranges = [];
    }
  }
  if (ranges.length === 0) ranges = [[0, pcm.length]];
  // Merge neighbours that fit together, then split anything still too long.
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1] + SAMPLE_RATE * 0.3 && range[1] - last[0] <= maxChunk) last[1] = range[1];
    else merged.push([...range]);
  }
  return merged.flatMap(([start, end]) => {
    const out: Array<[number, number]> = [];
    for (let s = start; s < end; s += maxChunk) out.push([s, Math.min(end, s + maxChunk)]);
    return out;
  });
}

process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));
