// Mic capture for a walkthrough, hosted in the pill window: getUserMedia → MediaRecorder
// (webm/opus) streamed to the main process, plus a level meter for the waveform.
import { useEffect, useState } from "react";
import type { MicStartRequest } from "../../../shared/types";

const BARS = 14;

export function useMic(): { levels: number[]; device: string | null } {
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const [device, setDevice] = useState<string | null>(null);

  useEffect(() => {
    let stopCurrent: (() => void) | null = null;

    const start = async (req: MicStartRequest) => {
      stopCurrent?.();
      const ctx = new AudioContext();
      let stream: MediaStream;
      let source: AudioBufferSourceNode | null = null;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      try {
        if (req.testAudioUrl) {
          // Tests: a TTS file stands in for the mic, played into the same recorder path.
          const data = await (await fetch(req.testAudioUrl)).arrayBuffer();
          const buffer = await ctx.decodeAudioData(data);
          source = ctx.createBufferSource();
          source.buffer = buffer;
          const dest = ctx.createMediaStreamDestination();
          source.connect(dest);
          source.connect(analyser);
          stream = dest.stream;
          setDevice("Test audio");
        } else {
          const audio = { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true };
          stream = await navigator.mediaDevices
            .getUserMedia({ audio: req.deviceId ? { ...audio, deviceId: { exact: req.deviceId } } : audio })
            // The chosen mic may be unplugged; fall back to the Windows default.
            .catch(() => navigator.mediaDevices.getUserMedia({ audio }));
          ctx.createMediaStreamSource(stream).connect(analyser);
          setDevice(stream.getAudioTracks()[0]?.label ?? null);
        }
      } catch (error) {
        window.t3annotate.send("mic:error", error instanceof Error ? error.message : String(error));
        void ctx.close();
        return;
      }

      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 64_000 });
      // arrayBuffer() is async; chain the sends so chunks reach main in order.
      let chain = Promise.resolve();
      recorder.ondataavailable = (e) => {
        if (e.data.size === 0) return;
        chain = chain.then(async () => window.t3annotate.send("mic:chunk", await e.data.arrayBuffer()));
      };
      recorder.onstart = () => {
        window.t3annotate.send("mic:started", Date.now());
        source?.start();
      };
      recorder.onerror = (e) => window.t3annotate.send("mic:error", String((e as ErrorEvent).message ?? "recorder error"));
      recorder.onstop = () => {
        void chain.then(() => window.t3annotate.send("mic:stopped"));
        for (const track of stream.getTracks()) track.stop();
        void ctx.close();
      };

      const samples = new Uint8Array(analyser.fftSize);
      const history: number[] = Array(BARS).fill(0);
      const meter = setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += ((s - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / samples.length);
        history.shift();
        history.push(Math.min(1, rms * 5));
        setLevels([...history]);
      }, 60);

      recorder.start(1000);
      stopCurrent = () => {
        clearInterval(meter);
        setLevels(Array(BARS).fill(0));
        if (recorder.state !== "inactive") recorder.stop();
        try {
          source?.stop();
        } catch {
          // not started
        }
        stopCurrent = null;
      };
    };

    const offStart = window.t3annotate.on("mic:start", (req) => void start(req as MicStartRequest));
    const offStop = window.t3annotate.on("mic:stop", () => {
      if (stopCurrent) stopCurrent();
      else window.t3annotate.send("mic:stopped");
    });
    return () => {
      offStart();
      offStop();
      stopCurrent?.();
    };
  }, []);

  return { levels, device };
}
