// The home window: Superwhisper's layout (sidebar, top bar with the mic, stats, get started,
// recent items) built from T3 Code's tokens and components. Settings are one labeled sidebar
// group, like T3 Code's own settings.
import {
  AudioLinesIcon,
  BookTextIcon,
  HistoryIcon,
  HouseIcon,
  MousePointer2Icon,
  PanelLeftIcon,
  PlugIcon,
  Settings2Icon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import type { HomeSettings, Overview } from "../../../../shared/types";
import { MicSelect, useMicDevices } from "./mic";
import { HistoryPage, HomePage, VocabularyPage } from "./pages";
import { AudioSettings, CaptureSettings, GeneralSettings, T3Settings } from "./settings";
import logoUrl from "~/assets/logo.svg";
import { SidebarItem } from "./parts";
import { UpdateCorner } from "./UpdateButton";

export type Page = "home" | "history" | "vocabulary" | "general" | "capture" | "audio" | "t3";

export interface HomeApi {
  overview: Overview;
  go(page: Page): void;
  update(patch: Partial<HomeSettings>): Promise<string | null>;
  setOverview(next: Overview): void;
}

// Like T3 Code's settings sidebar: groups with a small heading, the first one unlabeled.
const NAV: Array<{ heading?: string; items: Array<{ page: Page; label: string; icon: React.ReactNode }> }> = [
  {
    items: [
      { page: "home", label: "Home", icon: <HouseIcon /> },
      { page: "history", label: "History", icon: <HistoryIcon /> },
      { page: "vocabulary", label: "Vocabulary", icon: <BookTextIcon /> },
    ],
  },
  {
    heading: "Settings",
    items: [
      { page: "general", label: "General", icon: <Settings2Icon /> },
      { page: "capture", label: "Capture & laser", icon: <MousePointer2Icon /> },
      { page: "audio", label: "Audio & speech", icon: <AudioLinesIcon /> },
      { page: "t3", label: "Connect", icon: <PlugIcon /> },
    ],
  },
];

export function HomeApp() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [page, setPage] = useState<Page>("home");
  const [sidebar, setSidebar] = useState(() => {
    try {
      return localStorage.getItem("t3annotate:sidebar") !== "closed";
    } catch {
      return true;
    }
  });
  const devices = useMicDevices();

  const refresh = useCallback(() => {
    void window.t3annotate.invoke("home:overview").then((o) => setOverview(o as Overview));
  }, []);
  useEffect(() => {
    refresh();
    const off = window.t3annotate.on("home:changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      off();
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const toggleSidebar = () => {
    setSidebar((open) => {
      try {
        localStorage.setItem("t3annotate:sidebar", open ? "closed" : "open");
      } catch {
        // per-window convenience only
      }
      return !open;
    });
  };

  const update = useCallback(async (patch: Partial<HomeSettings>) => {
    try {
      setOverview((await window.t3annotate.invoke("home:updateSettings", patch)) as Overview);
      return null;
    } catch (error) {
      return String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
    }
  }, []);

  if (!overview) {
    return (
      <div className="flex h-full items-center justify-center bg-background">
        <Spinner size="lg" tone="muted" />
      </div>
    );
  }

  const api: HomeApi = { overview, go: setPage, update, setOverview };

  return (
    <div className="flex h-full bg-background text-foreground">
      {sidebar ? (
        <aside className="flex w-52 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
          {/* App name, level with the top bar (and a drag handle for the window), on the nav rows'
              icon column, gap and label line. */}
          <div className="px-2 [-webkit-app-region:drag]">
            <div className="flex h-10 items-center gap-[var(--sidebar-control-gap)] px-[var(--sidebar-row-content-inset)]">
              <img src={logoUrl} alt="" className="size-4 shrink-0" draggable={false} />
              <span className="whitespace-nowrap font-semibold text-sm">T3 Annotate</span>
            </div>
          </div>
          <nav className="flex flex-1 flex-col gap-4 px-2 pt-2">
            {NAV.map((group, i) => (
              <div key={i} className="flex flex-col gap-0.5" role="group" aria-labelledby={group.heading ? `nav-${i}` : undefined}>
                {group.heading ? (
                  <h3 id={`nav-${i}`} className="px-[var(--sidebar-row-content-inset)] pb-1 text-xs font-medium text-sidebar-muted-foreground/80">
                    {group.heading}
                  </h3>
                ) : null}
                {group.items.map((item) => (
                  <SidebarItem
                    key={item.page}
                    active={page === item.page}
                    icon={item.icon}
                    onClick={() => setPage(item.page)}
                    trailing={
                      item.page === "t3" && !overview.t3.signedIn ? (
                        <span className="size-1.5 rounded-full bg-warning" title="Not signed in to T3 Code" aria-label="Not signed in" />
                      ) : null
                    }
                  >
                    {item.label}
                  </SidebarItem>
                ))}
              </div>
            ))}
          </nav>
          <div className="p-2">
            {/* Version and updates, like T3 Code's sidebar corner. */}
            <UpdateCorner />
          </div>
        </aside>
      ) : null}

      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top bar: draggable, with Windows' caption buttons drawn over its right end. */}
        <header className="flex h-10 shrink-0 items-center gap-1 ps-2 pe-[148px] [-webkit-app-region:drag]">
          <Button
            size="icon-xs"
            variant="ghost-muted"
            className="[-webkit-app-region:no-drag]"
            aria-label={sidebar ? "Hide sidebar" : "Show sidebar"}
            onClick={toggleSidebar}
          >
            <PanelLeftIcon />
          </Button>
          <div className="min-w-0 [-webkit-app-region:no-drag]">
            <MicSelect
              variant="ghost"
              devices={devices}
              value={overview.settings.micDeviceId}
              onChange={(d) => void update({ micDeviceId: d?.deviceId ?? null, micLabel: d?.label ?? null })}
              className="max-w-80"
            />
          </div>
        </header>
        <ScrollArea className="min-h-0 flex-1" scrollFade>
          <div className={cn("mx-auto w-full max-w-3xl px-6 pt-2 pb-8")}>
            {page === "home" && <HomePage api={api} />}
            {page === "history" && <HistoryPage api={api} />}
            {page === "vocabulary" && <VocabularyPage api={api} />}
            {page === "general" && <GeneralSettings api={api} />}
            {page === "capture" && <CaptureSettings api={api} />}
            {page === "audio" && <AudioSettings api={api} devices={devices} />}
            {page === "t3" && <T3Settings api={api} />}
          </div>
        </ScrollArea>
      </main>
    </div>
  );
}
