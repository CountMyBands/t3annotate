// First-run setup on Home. T3 Annotate fetches what it needs by itself (the speech model and,
// if none is installed, ffmpeg); this only shows progress, and a Retry if a download fails.
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import type { SetupState } from "../../../../shared/types";

export function useSetupState(): [SetupState | null, (s: SetupState) => void] {
  const [state, setState] = useState<SetupState | null>(null);
  useEffect(() => {
    void window.t3annotate.invoke("setup:get").then((s) => setState(s as SetupState));
    return window.t3annotate.on("setup:state", (s) => setState(s as SetupState));
  }, []);
  return [state, setState];
}

function Step({
  title,
  detail,
  status,
  progress,
  error,
}: {
  title: string;
  detail: string;
  status: "checking" | "missing" | "downloading" | "ready";
  progress?: number;
  error?: string;
}) {
  const percent = Math.floor((progress ?? 0) * 100);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="font-medium text-sm">{title}</span>
        <span className="ms-auto text-xs text-muted-foreground tabular-nums">
          {status === "ready" ? "Ready" : status === "downloading" ? `${percent}%` : status === "checking" ? "Checking…" : error ? "Failed" : "Waiting"}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">{detail}</div>
      {status === "downloading" || status === "ready" ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${status === "ready" ? 100 : percent}%` }}
          />
        </div>
      ) : null}
      {error && status !== "downloading" ? (
        <div className="flex items-center gap-1.5 text-xs text-destructive-foreground">
          <TriangleAlertIcon className="size-3.5 shrink-0" /> {error}
        </div>
      ) : null}
    </div>
  );
}

export function SetupBanner() {
  const [setup, setSetup] = useSetupState();
  const [retrying, setRetrying] = useState(false);
  if (!setup || (setup.models === "ready" && setup.ffmpeg === "ready")) return null;
  const failed = (setup.models === "missing" && setup.modelError) || (setup.ffmpeg === "missing" && setup.ffmpegError);
  const working = setup.models === "downloading" || setup.ffmpeg === "downloading" || setup.models === "checking";

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border/60 bg-card/40 p-4 shadow-xs/5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-semibold text-base">
            {working ? <Spinner size="sm" tone="muted" /> : null}
            Setting up T3 Annotate
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Downloading what it needs to record and transcribe. This happens once.
          </p>
        </div>
        {failed ? (
          <Button
            size="sm"
            variant="outline"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                setSetup((await window.t3annotate.invoke("setup:recheck")) as SetupState);
              } finally {
                setRetrying(false);
              }
            }}
          >
            {retrying ? <Spinner size="sm" /> : <RefreshCwIcon />} Retry
          </Button>
        ) : null}
      </div>
      <Step
        title="Speech model"
        detail="Parakeet and voice detection, about 740 MB. Runs on this PC; nothing you say leaves it."
        status={setup.models}
        progress={setup.modelProgress}
        error={setup.modelError}
      />
      <Step
        title="Screen recorder"
        detail="ffmpeg, about 120 MB. Skipped when it's already installed."
        status={setup.ffmpeg}
        progress={setup.ffmpegProgress}
        error={setup.ffmpegError}
      />
    </section>
  );
}
