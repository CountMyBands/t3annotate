// Time Parakeet on GPU (Vulkan) and CPU, three runs each. Usage: node scripts/bench-transcribe.mjs <file.pcm>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as speech from "transcribe-cpp";
const modelPath = join(process.env.APPDATA, "T3Annotate", "models", "parakeet-tdt-0.6b-v3-Q8_0.gguf");
const buf = readFileSync(process.argv[2]);
const pcm = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
for (const pick of ["gpu", "cpu"]) {
  const device = speech.getAvailableBackends().find((b) => b.deviceType === pick);
  const model = await speech.TranscribeModel.load(modelPath, pick === "gpu" ? { device } : { backend: "cpu" });
  const times = [];
  for (let i = 0; i < 3; i++) { const t = Date.now(); await model.transcribe(pcm, { timestamps: "word" }); times.push(Date.now() - t); }
  console.log(pick, model.backend, times.join(" / "), "ms");
  model.dispose?.();
}
process.exit(0);
