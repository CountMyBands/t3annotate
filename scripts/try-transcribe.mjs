// Transcribe a raw 16 kHz mono float32 PCM file with Parakeet and print word timestamps.
// Usage: node scripts/try-transcribe.mjs <file.pcm>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as speech from "transcribe-cpp";

const modelPath = join(process.env.APPDATA, "T3Annotate", "models", "parakeet-tdt-0.6b-v3-Q8_0.gguf");
const backends = speech.getAvailableBackends();
console.log("backends:", backends.map((b) => `${b.kind}/${b.deviceType}/${b.name}`).join(", "));

let t = Date.now();
const gpu = backends.find((b) => b.deviceType === "gpu");
const model = await speech.TranscribeModel.load(modelPath, gpu ? { device: gpu } : { backend: "cpu" });
console.log(
  `loaded in ${Date.now() - t} ms on ${model.backend}; timestamps=${model.capabilities.maxTimestampKind}`,
  `longForm=${model.supports("long_form")} maxAudioMs=${model.capabilities.maxAudioMs}`,
);

const buf = readFileSync(process.argv[2]);
const pcm = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
t = Date.now();
const result = await model.transcribe(pcm, { timestamps: "word" });
console.log(`transcribed ${(pcm.length / 16000).toFixed(1)} s of audio in ${Date.now() - t} ms`);
console.log("TEXT:", result.text);
console.log("SEGMENTS:", result.segments.map((s) => `[${s.t0Ms}-${s.t1Ms}] ${s.text}`).join(" | "));
console.log("WORDS:", result.words.map((w) => `${w.text}@${w.t0Ms}`).join(" "));
process.exit(0);
