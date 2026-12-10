// The Superwhisper-style overlay: a small pill while recording that expands into the
// review card. The window is sized to whatever this renders.
import { CheckIcon, CircleAlertIcon, SquareIcon, XIcon } from "lucide-react";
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
  // The picker's room sits below the card when the card is near the top of the screen.
  const [roomBelow, setRoomBelow] = useState(false);
  useEffect(() => {
    void window.t3annotate.invoke("pill:getLayout").then((l) => setRoomBelow(!!(l as { roomBelow: boolean }).roomBelow));
    return window.t3annotate.on("pill:layout", (l) => setRoomBelow(!!(l as { roomBelow: boolean }).roomBelow));
  }, []);

  // Optional start/stop tones (Settings > Audio & speech > Sound cues).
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

  // Drag the pill or card by any part that isn't a control. Main moves the window with the cursor.
  useEffect(() => {
    if (state.phase === "hidden") return;
    const onDown = (e: PointerEvent) => {
      const root = rootRef.current;
      const target = e.target as Element | null;
      if (e.button !== 0 || !root || !target || target === root || !root.contains(target)) return;
      if (target.closest("button, a, input, textarea, select, label, [role=combobox], [role=option], [data-no-drag]")) return;
      e.preventDefault(); // no text selection while dragging
      const start = { x: e.screenX, y: e.screenY };
      let dragging = false;
      const onMove = (m: PointerEvent) => {
        if (dragging || Math.hypot(m.screenX - start.x, m.screenY - start.y) < 3) return;
        dragging = true;
        window.t3annotate.send("pill:dragStart");
      };
      const onUp = () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onUp);
        if (dragging) window.t3annotate.send("pill:dragEnd");
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [state.phase]);

  if (state.phase === "hidden") return null;
  const review = state.phase === "review";

  return (
    <div className={cn("fixed left-1/2 -translate-x-1/2", review && roomBelow ? "top-0" : "bottom-0")}>
      <div
        ref={rootRef}
        // Room for the thread picker's popup is part of the window, so opening it never resizes it.
        style={{
          padding: SHADOW_PAD,
          ...(review ? (roomBelow ? { paddingBottom: PICKER_ROOM } : { paddingTop: PICKER_ROOM }) : {}),
        }}
        className="w-max"
      >
        {state.phase === "review" ? (
          <ReviewCard key={state.session.id} session={state.session} pickerSide={roomBelow ? "bottom" : "top"} />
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
  if (state.phase === "sending") {
    return (
      <div className={surface}>
        <Spinner size="md" tone="muted" />
        <span className="flex max-w-80 min-w-0 items-center gap-1.5 text-sm">
          <span className="shrink-0">Sending to</span>
          <ProjectIcon thread={state.thread} />
          <span className="truncate font-medium">
            {state.thread.newThread ? `New thread in ${state.thread.projectTitle}` : state.thread.title}
          </span>
        </span>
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
    // Drag it by anything but the buttons (see the pointerdown handler above).
    <div className={cn(surface, "max-w-[40rem] cursor-grab pe-2 active:cursor-grabbing")} title={device ? `Mic: ${device}` : undefined}>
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
      <Button
        size="xs"
        variant="secondary"
        className="shrink-0 rounded-full"
        title="Stop and review"
        onClick={() => window.t3annotate.send("pill:finish")}
      >
        <SquareIcon className="size-2.5 fill-current" /> Stop
        <KbdGroup className="-me-1 ms-0.5">
          {shortcutKeys(state.finishKeys).map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </KbdGroup>
      </Button>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        className="-ms-1.5 shrink-0 rounded-full"
        aria-label="Cancel the recording"
        title="Cancel the recording, without transcribing it"
        onClick={() => window.t3annotate.send("pill:cancel")}
      >
        <XIcon />
      </Button>
    </div>
  );
}
