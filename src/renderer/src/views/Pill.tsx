// The Superwhisper-style overlay: a small pill while recording that expands into the
// review card. The window is sized to whatever this renders.
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { Spinner } from "~/components/ui/spinner";
import { ProjectIcon } from "~/components/ProjectIcon";
import { shortcutKeys } from "../../../shared/labels";
import { cn } from "~/lib/utils";
import type { PillState } from "../../../shared/types";
import { ReviewCard } from "./ReviewCard";
import { useMic } from "./useMic";

/** Room around the surface for its shadow (the window is transparent). */
const SHADOW_PAD = 14;
/** Space above the card for the thread picker's popup. */
const PICKER_ROOM = 340;

export function Pill() {
  const [state, setState] = useState<PillState>({ phase: "hidden" });
  const mic = useMic();
  const rootRef = useRef<HTMLDivElement>(null);

  // Optional start/stop tones (Configuration > Sound cues).
  useEffect(
    () =>
      window.t3annotate.on("pill:cue", (kind) => {
        const ctx = new AudioContext();
        const tone = (freq: number, at: number) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
          gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + at + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.12);
          osc.connect(gain).connect(ctx.destination);
          osc.start(ctx.currentTime + at);
          osc.stop(ctx.currentTime + at + 0.14);
        };
        if (kind === "start") {
          tone(660, 0);
          tone(880, 0.1);
        } else {
          tone(880, 0);
          tone(660, 0.1);
        }
        setTimeout(() => void ctx.close(), 600);
      }),
    [],
  );

  useEffect(() => {
    void window.t3annotate.invoke("pill:getState").then((s) => setState(s as PillState));
    return window.t3annotate.on("pill:state", (s) => setState(s as PillState));
  }, []);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const report = () => window.t3annotate.send("pill:resize", el.offsetWidth, el.offsetHeight);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(el, { box: "border-box" });
    return () => observer.disconnect();
  }, [state.phase]);

  // In review the window keeps room above the card for the thread picker, so opening it never
  // resizes the window (that flickers). The empty part lets the mouse through to the game.
  useEffect(() => {
    if (state.phase !== "review") return;
    let over: boolean | null = null;
    const onMove = (e: MouseEvent) => {
      const interactive = !!(e.target as Element | null)?.closest?.(
        "[data-pill-surface], [data-slot=combobox-positioner], [data-slot=select-positioner]",
      );
      if (interactive === over) return;
      over = interactive;
      window.t3annotate.send("pill:mouse", interactive);
    };
    window.t3annotate.send("pill:mouse", false);
    document.addEventListener("mousemove", onMove);
    return () => {
      document.removeEventListener("mousemove", onMove);
      window.t3annotate.send("pill:mouse", true);
    };
  }, [state.phase]);

  if (state.phase === "hidden") return null;

  return (
    <div className="fixed bottom-0 left-1/2 -translate-x-1/2">
      <div
        ref={rootRef}
        // The thread picker opens upwards; while it is open the window grows to make room for it.
        style={{ padding: SHADOW_PAD, paddingTop: state.phase === "review" ? PICKER_ROOM : SHADOW_PAD }}
        className="w-max"
      >
        {state.phase === "review" ? (
          <ReviewCard key={state.session.id} session={state.session} />
        ) : (
          <PillSurface state={state} levels={mic.levels} device={mic.device} />
        )}
      </div>
    </div>
  );
}

const surface =
  "t3annotate-enter flex items-center gap-3 rounded-full border bg-popover/96 px-3.5 py-2 text-popover-foreground shadow-[0_18px_44px_-18px_rgb(0_0_0/80%)] dark:border-white/8";

function PillSurface({ state, levels, device }: { state: PillState; levels: number[]; device: string | null }) {
  if (state.phase === "recording") return <Recording state={state} levels={levels} device={device} />;
  if (state.phase === "transcribing") {
    return (
      <div className={surface}>
        <Spinner size="md" tone="muted" />
        <span className="text-sm">{state.detail}</span>
      </div>
    );
  }
  if (state.phase === "sent") {
    return (
      <div className={surface}>
        <span className="flex size-5 items-center justify-center rounded-full bg-success/16 text-success-foreground">
          <CheckIcon className="size-3.5" />
        </span>
        <span className="flex max-w-80 min-w-0 items-center gap-1.5 text-sm">
          <span className="shrink-0">Sent to</span>
          <ProjectIcon thread={state.thread} />
          <span className="truncate font-medium">{state.thread.title}</span>
          {state.images > 0 ? <span className="shrink-0 text-muted-foreground">· {state.images} images</span> : null}
        </span>
      </div>
    );
  }
  if (state.phase === "error") {
    return (
      <div className="t3annotate-enter flex w-96 flex-col gap-3 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-[0_18px_44px_-18px_rgb(0_0_0/80%)] dark:border-white/8">
        <div className="flex items-start gap-2.5">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">The annotation could not be processed</div>
            <div className="mt-1 line-clamp-4 text-xs break-words text-muted-foreground">{state.message}</div>
          </div>
        </div>
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("session:discard", false)}>
            Close
          </Button>
        </div>
      </div>
    );
  }
  return null;
}

function Recording({
  state,
  levels,
  device,
}: {
  state: Extract<PillState, { phase: "recording" }>;
  levels: number[];
  device: string | null;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const secs = Math.max(0, Math.floor((now - state.startedAt) / 1000));
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  return (
    <div className={cn(surface, "max-w-[40rem]")} title={device ? `Mic: ${device}` : undefined}>
      <span className="t3annotate-rec-dot size-2.5 shrink-0 rounded-full bg-laser" />
      <span className="w-9 shrink-0 font-medium text-sm tabular-nums">{time}</span>
      <span className="flex h-5 shrink-0 items-center gap-0.5" aria-hidden>
        {levels.map((level, i) => (
          <span
            key={i}
            className="h-5 w-0.5 rounded-full bg-foreground/70 transition-transform duration-75"
            style={{ transform: `scaleY(${Math.max(0.15, level).toFixed(2)})` }}
          />
        ))}
      </span>
      <span className={cn("min-w-0 truncate text-sm", state.hint ? "text-warning-foreground" : "text-muted-foreground")}>
        {state.hint ?? state.laserHint}
      </span>
      {!state.hint ? (
        <KbdGroup className="shrink-0">
          {shortcutKeys(state.finishKeys).map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </KbdGroup>
      ) : null}
    </div>
  );
}
