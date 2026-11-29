// Microphone list, picker and a live level meter for the home window.
import { MicIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "~/components/ui/select";
import { cn } from "~/lib/utils";

export interface MicDevice {
  deviceId: string;
  label: string;
}

const DEFAULT = "default";

/** Audio inputs, with labels (asks for mic access once so Windows names them). */
export function useMicDevices(): MicDevice[] {
  const [devices, setDevices] = useState<MicDevice[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      let list = await navigator.mediaDevices.enumerateDevices();
      if (list.some((d) => d.kind === "audioinput" && !d.label)) {
        try {
          const s = await navigator.mediaDevices.getUserMedia({ audio: true });
          s.getTracks().forEach((t) => t.stop());
          list = await navigator.mediaDevices.enumerateDevices();
        } catch {
          // no permission or no mic; show what we have
        }
      }
      if (cancelled) return;
      // Chromium lists "default" (and "communications") as aliases; keep the default alias first.
      const inputs = list.filter((d) => d.kind === "audioinput" && d.deviceId !== "communications");
      setDevices(inputs.map((d) => ({ deviceId: d.deviceId, label: d.label || "Microphone" })));
    };
    void load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener("devicechange", load);
    };
  }, []);
  return devices;
}

export function MicSelect({
  devices,
  value,
  onChange,
  variant = "default",
  className,
}: {
  devices: MicDevice[];
  value: string | null;
  onChange(device: MicDevice | null): void;
  variant?: "default" | "ghost";
  className?: string;
}) {
  const selected = value && devices.some((d) => d.deviceId === value) ? value : DEFAULT;
  const missing = value !== null && devices.length > 0 && !devices.some((d) => d.deviceId === value);
  const items = devices.length ? devices.map((d) => ({ value: d.deviceId, label: d.label })) : [{ value: DEFAULT, label: "Default microphone" }];
  return (
    <Select
      items={items}
      value={selected}
      onValueChange={(id) => {
        const device = devices.find((d) => d.deviceId === id) ?? null;
        onChange(!device || device.deviceId === DEFAULT ? null : device);
      }}
    >
      <SelectTrigger variant={variant} size={variant === "ghost" ? "xs" : "default"} className={cn("min-w-0", className)}>
        <MicIcon className="size-3.5 opacity-70" />
        <SelectValue className="min-w-0 flex-1 truncate" />
        {/* The trigger shows the default it fell back to, so say the chosen mic is the one missing. */}
        {missing ? (
          <span
            className="flex shrink-0 items-center gap-1 text-warning-foreground text-xs"
            title="The mic you chose is unplugged, so the default is used"
          >
            <TriangleAlertIcon className="size-3.5" /> Your mic is unplugged
          </span>
        ) : null}
      </SelectTrigger>
      <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false} className="min-w-64">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/** Live input level of one device while mounted. */
export function useMicLevel(deviceId: string | null, enabled: boolean): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let stop = () => {};
    let cancelled = false;
    void (async () => {
      try {
        const stream = await navigator.mediaDevices
          .getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })
          .catch(() => navigator.mediaDevices.getUserMedia({ audio: true }));
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        const timer = setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += ((v - 128) / 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 5));
        }, 60);
        stop = () => {
          clearInterval(timer);
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close();
        };
      } catch {
        setLevel(0);
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [deviceId, enabled]);
  return level;
}

export function LevelMeter({ level, bars = 24 }: { level: number; bars?: number }) {
  const lit = Math.round(level * bars);
  return (
    <div className="flex h-4 items-center gap-[3px]" aria-label={`Input level ${Math.round(level * 100)}%`}>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-full w-1.5 rounded-full transition-colors duration-75",
            i < lit ? (i > bars * 0.8 ? "bg-warning" : "bg-success") : "bg-foreground/10",
          )}
        />
      ))}
    </div>
  );
}
