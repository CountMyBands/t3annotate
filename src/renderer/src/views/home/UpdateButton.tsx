// The round update button in the sidebar's bottom-left corner, like T3 Code's
// (apps/web/src/components/sidebar/SidebarUpdatePill.tsx): check, download, restart.
import { useEffect, useState } from "react";
import { DesktopUpdateStatusIcon, type DesktopUpdateStatusIconState } from "~/components/DesktopUpdateStatusIcon";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import type { UpdateState } from "../../../../shared/types";

function iconState(s: UpdateState): DesktopUpdateStatusIconState {
  if (s.status === "checking") return "checking";
  if (s.status === "available") return "available";
  if (s.status === "downloading") return "downloading";
  if (s.status === "downloaded") return "downloaded";
  return "idle";
}

function label(s: UpdateState): string {
  switch (s.status) {
    case "disabled":
      return s.error ?? "Updates are off";
    case "checking":
      return "Checking for updates…";
    case "available":
      return `T3 Annotate ${s.version} is available. Click to download.`;
    case "downloading":
      return `Downloading ${s.version ?? "update"}: ${Math.floor(s.percent ?? 0)}%`;
    case "downloaded":
      return `Restart to update to ${s.version}`;
    case "error":
      return `Update check failed: ${s.error ?? "unknown error"}. Click to try again.`;
    default:
      return `T3 Annotate ${s.currentVersion} is up to date. Click to check again.`;
  }
}

export function UpdateButton() {
  const [state, setState] = useState<UpdateState | null>(null);

  useEffect(() => {
    void window.t3annotate.invoke("update:get").then((s) => setState(s as UpdateState));
    return window.t3annotate.on("update:state", (s) => setState(s as UpdateState));
  }, []);

  if (!state) return null;
  const highlighted = state.status === "available" || state.status === "downloading" || state.status === "downloaded";
  const disabled = state.status === "disabled" || state.status === "checking" || state.status === "downloading";

  const act = async () => {
    if (state.status === "available") setState((await window.t3annotate.invoke("update:download")) as UpdateState);
    else if (state.status === "downloaded") window.t3annotate.send("update:install");
    else if (state.status === "idle" || state.status === "error") setState((await window.t3annotate.invoke("update:check")) as UpdateState);
  };

  const button = (
    <button
      type="button"
      aria-label={label(state)}
      title={state.notes ? undefined : label(state)}
      aria-disabled={disabled || undefined}
      onClick={() => void act()}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full outline-hidden ring-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset",
        disabled ? "cursor-default" : "cursor-pointer",
        highlighted
          ? "bg-sidebar-control-surface text-sidebar-foreground hover:bg-sidebar-row-hover"
          : "text-(--sidebar-icon-color) hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        state.status === "disabled" && "opacity-60",
      )}
    >
      <DesktopUpdateStatusIcon
        status={iconState(state)}
        downloadPercent={state.percent ?? null}
        isCheckAnimating={state.status === "checking"}
      />
    </button>
  );

  // Release notes on hover once an update is known, like T3's sidebar pill.
  if (!state.notes || !(state.status === "available" || state.status === "downloaded")) return button;
  return (
    <Popover>
      <PopoverTrigger openOnHover delay={150} render={button} />
      <PopoverPopup side="top" align="start" className="w-72">
        <div className="flex flex-col gap-1.5">
          <div className="font-medium text-sm">{label(state)}</div>
          <div className="max-h-48 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">{state.notes}</div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
