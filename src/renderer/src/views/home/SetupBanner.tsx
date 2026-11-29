// First-run setup on Home: download the speech model and install ffmpeg, until both are ready.
import { CheckIcon, CopyIcon, DownloadIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import type { SetupState } from "../../../../shared/types";

const FFMPEG_INSTALL = "winget install --id Gyan.FFmpeg -e";

export function useSetupState(): [SetupState | null, (s: SetupState) => void] {
  const [state, setState] = useState<SetupState | null>(null);
  useEffect(() => {
    void window.t3annotate.invoke("setup:get").then((s) => setState(s as SetupState));
    return window.t3annotate.on("setup:state", (s) => setState(s as SetupState));
  }, []);
  return [state, setState];
}

export function SetupBanner() {
  const [setup, setSetup] = useSetupState();
  const [copied, setCopied] = useState(false);
  if (!setup || (setup.models === "ready" && setup.ffmpeg !== "missing")) return null;

  const download = async () => {
    try {
      setSetup((await window.t3annotate.invoke("setup:downloadModels")) as SetupState);
    } catch {
      // the state update carries the error
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-4 shadow-xs/5">
      <div>
        <h2 className="font-semibold text-base">Finish setting up</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">T3 Annotate needs these before it can record an annotation.</p>
      </div>

      {setup.models !== "ready" ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-medium text-sm">Speech model</div>
            <div className="text-xs text-muted-foreground">
              {setup.models === "downloading"
                ? `Downloading Parakeet… ${Math.floor((setup.modelProgress ?? 0) * 100)}%`
                : "Parakeet and voice detection, about 740 MB. Runs on this PC; nothing you say leaves it."}
            </div>
            {setup.models === "downloading" ? (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${Math.floor((setup.modelProgress ?? 0) * 100)}%` }}
                />
              </div>
            ) : null}
            {setup.modelError ? (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-destructive-foreground">
                <TriangleAlertIcon className="size-3.5" /> {setup.modelError}
              </div>
            ) : null}
          </div>
          <Button size="sm" disabled={setup.models === "downloading" || setup.models === "checking"} onClick={() => void download()}>
            {setup.models === "downloading" ? <Spinner size="sm" /> : <DownloadIcon />}
            {setup.models === "downloading" ? "Downloading" : "Download"}
          </Button>
        </div>
      ) : null}

      {setup.ffmpeg === "missing" ? (
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-medium text-sm">ffmpeg</div>
            <div className="text-xs text-muted-foreground">Records your screen. Install it from a terminal, then check again:</div>
            <code className="mt-1.5 inline-flex items-center gap-2 rounded-md bg-foreground/[0.06] px-2 py-1 font-mono text-xs">
              {FFMPEG_INSTALL}
              <button
                type="button"
                aria-label="Copy the install command"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => {
                  void navigator.clipboard.writeText(FFMPEG_INSTALL);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
              </button>
            </code>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => setSetup((await window.t3annotate.invoke("setup:recheck")) as SetupState)}
          >
            <RefreshCwIcon /> Check again
          </Button>
        </div>
      ) : null}
    </section>
  );
}
