// The sidebar's bottom-left corner, like T3 Code's (apps/web/src/components/sidebar/SidebarUpdatePill.tsx):
// the version, or what the updater is doing, and a round button to check, download or restart.
import { CircleArrowUpIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { DesktopUpdateStatusIcon, type DesktopUpdateStatusIconState } from "~/components/DesktopUpdateStatusIcon";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import type { UpdateState } from "../../../../shared/types";

/** What the corner says, in place of the version number while something is happening. */
function cornerText(s: UpdateState, spinning: boolean): string {
  if (spinning || s.status === "checking") return "Checking for updates…";
  if (s.status === "available") return "Update is available!";
  if (s.status === "downloading") return `Downloading… ${Math.floor(s.percent ?? 0)}%`;
  if (s.status === "downloaded") return "Restart to update";
  return `Version ${s.currentVersion}`;
}

function tooltip(s: UpdateState): string {
  switch (s.status) {
    case "disabled":
      return s.error ?? "Updates are off";
    case "available":
      return `T3 Annotate ${s.version} is available. Click to download it.`;
    case "downloading":
      return `Downloading ${s.version ?? "the update"}`;
    case "downloaded":
      return `Restart to update to ${s.version}`;
    case "error":
      return `Couldn't check for updates: ${s.error ?? "unknown error"}. Click to try again.`;
    default:
      return "Check for updates";
  }
}

function iconState(s: UpdateState, spinning: boolean): DesktopUpdateStatusIconState {
  if (spinning || s.status === "checking") return "checking";
  if (s.status === "downloading") return "downloading";
  if (s.status === "downloaded") return "downloaded";
  return "idle";
}

export function UpdateCorner() {
  const [state, setState] = useState<UpdateState | null>(null);
  // Checks finish in a blink; keep the arrows turning until a full turn completes, like T3 Code.
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    void window.t3annotate.invoke("update:get").then((s) => setState(s as UpdateState));
    return window.t3annotate.on("update:state", (s) => setState(s as UpdateState));
  }, []);
  useEffect(() => {
    if (state?.status === "checking") setSpinning(true);
  }, [state?.status]);
  // With reduced motion there is no turn to finish, so stop shortly after the check instead.
  useEffect(() => {
    if (!spinning || state?.status === "checking") return;
    const timer = setTimeout(() => setSpinning(false), 1500);
    return () => clearTimeout(timer);
  }, [spinning, state?.status]);

  if (!state) return null;
  const available = state.status === "available";
  const highlighted = available || state.status === "downloading" || state.status === "downloaded";
  const busy = state.status === "checking" || state.status === "downloading";

  const act = async () => {
    if (state.status === "available") setState((await window.t3annotate.invoke("update:download")) as UpdateState);
    else if (state.status === "downloaded") window.t3annotate.send("update:install");
    else if (state.status !== "checking" && state.status !== "downloading") {
      setSpinning(true);
      setState((await window.t3annotate.invoke("update:check")) as UpdateState);
    }
  };

  const button = (
    <button
      type="button"
      aria-label={tooltip(state)}
      title={state.notes && highlighted ? undefined : tooltip(state)}
      aria-disabled={busy || undefined}
      onClick={() => void act()}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",
        busy ? "cursor-default" : "cursor-pointer",
        highlighted
          ? "bg-sidebar-control-surface text-foreground hover:bg-sidebar-row-hover"
          : "text-(--sidebar-icon-color) hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
      )}
    >
      {available ? (
        <CircleArrowUpIcon className="size-4 text-foreground" />
      ) : (
        <DesktopUpdateStatusIcon
          status={iconState(state, spinning)}
          downloadPercent={state.percent ?? null}
          isCheckAnimating={spinning}
          // Stop after the turn in progress once the check is over.
          onCheckAnimationIteration={() => {
            if (state.status !== "checking") setSpinning(false);
          }}
        />
      )}
    </button>
  );

  return (
    <div className="flex h-10 items-center ps-[var(--sidebar-row-content-inset)]">
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-xs tabular-nums",
          highlighted ? "font-medium text-foreground" : "text-muted-foreground",
        )}
        aria-live="polite"
      >
        {cornerText(state, spinning)}
      </span>
      {state.notes && highlighted ? (
        // Release notes on hover once an update is known, like T3's sidebar pill.
        <Popover>
          <PopoverTrigger openOnHover delay={150} render={button} />
          <PopoverPopup side="top" align="start" className="w-72">
            <div className="flex flex-col gap-1.5">
              <div className="font-medium text-sm">{tooltip(state)}</div>
              <div className="max-h-48 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">{state.notes}</div>
            </div>
          </PopoverPopup>
        </Popover>
      ) : (
        button
      )}
    </div>
  );
}
