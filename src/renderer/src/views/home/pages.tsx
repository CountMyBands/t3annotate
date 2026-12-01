// Pages of the home window that aren't settings (those are in settings.tsx).
import {
  ArrowRightIcon,
  BookTextIcon,
  FolderOpenIcon,
  MousePointer2Icon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
  ScanLineIcon,
  SendIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { shortcutKeys, triggerLabel } from "../../../../shared/labels";
import type { Overview, SendResult, SessionSummary, ThreadListResult, ThreadOption } from "../../../../shared/types";
import { ProjectIcon } from "~/components/ProjectIcon";
import { ThreadCombobox } from "../ThreadCombobox";
import { SetupBanner } from "./SetupBanner";
import type { HomeApi } from "./HomeApp";
import { fileUrl, fmtDuration, fmtWhen, PageHeader, SettingsSection } from "./parts";

function Shortcut({ accelerator }: { accelerator: string }) {
  return (
    <KbdGroup>
      {shortcutKeys(accelerator).map((k) => (
        <Kbd key={k} variant="outline">
          {k}
        </Kbd>
      ))}
    </KbdGroup>
  );
}

// ── Home ────────────────────────────────────────────────────────────────────────────────

const recorded = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

const RANGES = [
  { value: "all", label: "All time" },
  { value: "week", label: "Last 7 days" },
  { value: "today", label: "Today" },
];

export function HomePage({ api }: { api: HomeApi }) {
  const { overview } = api;
  const [range, setRange] = useState("all");
  const sessions = useMemo(() => {
    const now = Date.now();
    const since =
      range === "today" ? new Date(new Date().toDateString()).getTime() : range === "week" ? now - 7 * 86_400_000 : 0;
    return overview.sessions.filter((s) => s.startedAt >= since);
  }, [overview.sessions, range]);
  const stats = [
    { value: sessions.length, label: "Annotations" },
    { value: sessions.filter((s) => s.sentTo).reduce((n, s) => n + s.notes, 0), label: "Notes sent" },
    { value: sessions.reduce((n, s) => n + s.words, 0).toLocaleString(), label: "Words spoken" },
    { value: recorded(sessions.reduce((n, s) => n + s.durationMs, 0)), label: "Recorded" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <SetupBanner />
      {overview.sessions.length > 0 ? (
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between ps-4 pe-3">
            <h2 className="font-semibold text-base">Activity</h2>
            <Select items={RANGES} value={range} onValueChange={(v) => v && setRange(String(v))}>
              <SelectTrigger variant="ghost" size="xs" className="w-auto min-w-0 font-medium text-foreground">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false} className="min-w-36">
                {RANGES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <div className="grid grid-cols-4 gap-4 rounded-xl border border-border/60 bg-card/40 px-4 py-3.5 shadow-xs/5">
            {stats.map((s) => (
              <div key={s.label} className="min-w-0">
                <div className="truncate font-medium text-2xl tabular-nums">{s.value}</div>
                <div className="text-xs text-muted-foreground">{s.label}</div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-1">
        <h2 className="px-4 pb-1.5 font-semibold text-base">Get started</h2>
        <StartRow
          icon={<ScanLineIcon />}
          title="Start an annotation"
          description="Record your screen and voice, then send it to T3."
          onClick={() => window.t3annotate.send("home:startWalkthrough")}
          right={<Shortcut accelerator={overview.settings.hotkey} />}
        />
        <StartRow
          icon={<MousePointer2Icon />}
          title="Point with the laser"
          description={
            overview.settings.laserMode === "toggle"
              ? "Press it once to draw, again to stop, and circle things while you talk."
              : "Hold it and circle things while you talk."
          }
          onClick={() => api.go("capture")}
          right={
            <Kbd variant="outline">{triggerLabel(overview.settings)}</Kbd>
          }
        />
        <StartRow
          icon={<PlugIcon />}
          title="Connect to T3 Code"
          description={
            overview.t3.signedIn
              ? "Frames arrive in your threads as images."
              : "Sign in once so frames arrive in your threads as images."
          }
          onClick={() => api.go("t3")}
          right={
            overview.t3.signedIn ? <Badge variant="success">Signed in</Badge> : <Badge variant="warning">Not signed in</Badge>
          }
        />
        <StartRow
          icon={<BookTextIcon />}
          title="Add vocabulary"
          description="Fix names the speech model gets wrong."
          onClick={() => api.go("vocabulary")}
          right={
            <span className="text-xs text-muted-foreground tabular-nums">
              {Object.keys(overview.settings.replacements).length} word fixes
            </span>
          }
        />
      </section>

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between ps-4 pe-2">
          <h2 className="font-semibold text-base">Recent annotations</h2>
          {overview.sessions.length > 0 ? (
            <Button size="xs" variant="ghost" onClick={() => api.go("history")}>
              View all
            </Button>
          ) : null}
        </div>
        {overview.sessions.length === 0 ? (
          <div className="rounded-xl border border-border/60 border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No annotations yet. Press <Shortcut accelerator={overview.settings.hotkey} /> anywhere to record one.
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-border/50 rounded-xl border border-border/60 bg-card/40 shadow-xs/5">
            {overview.sessions.slice(0, 4).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => api.go("history")}
                className="flex cursor-pointer items-center gap-4 px-4 py-3 text-left transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-foreground/[0.03]"
              >
                <Thumb session={s} className="h-14 w-24" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm">
                    <span className="truncate font-medium">
                      {s.title || s.preview || `${s.notes} ${s.notes === 1 ? "note" : "notes"}`}
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">
                    {[fmtWhen(s.startedAt), s.app, s.sentTo ? "Sent" : "Not sent"].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StartRow({
  icon,
  title,
  description,
  right,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  right: ReactNode;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex cursor-pointer items-center gap-3 rounded-xl px-4 py-2 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.05] text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-sm">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{description}</span>
      </span>
      <span className="shrink-0">{right}</span>
    </button>
  );
}

/** A walkthrough's first frame, zoomed towards the laser stroke. */
function Thumb({ session: s, className, children }: { session: SessionSummary; className?: string; children?: ReactNode }) {
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded border bg-background dark:border-white/8", className)}>
      {s.thumb ? (
        <img
          src={fileUrl(s.thumb)}
          alt=""
          draggable={false}
          className="size-full object-cover"
          style={
            s.focus
              ? { transform: "scale(2)", transformOrigin: `${(s.focus.x * 100).toFixed(1)}% ${(s.focus.y * 100).toFixed(1)}%` }
              : undefined
          }
        />
      ) : (
        <span className="flex size-full items-center justify-center text-[11px] text-muted-foreground">No frame</span>
      )}
      {children}
    </span>
  );
}

// ── History ─────────────────────────────────────────────────────────────────────────────

export function HistoryPage({ api }: { api: HomeApi }) {
  const { overview } = api;
  const [threads, setThreads] = useState<ThreadListResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    let fresh = false;
    void window.t3annotate.invoke("threads:cached").then((r) => {
      if (!cancelled && !fresh) setThreads(r as ThreadListResult);
    });
    const load = async (attempt: number) => {
      const r = (await window.t3annotate.invoke("threads:list")) as ThreadListResult;
      if (cancelled) return;
      // T3 can be busy right after a walkthrough; try once more before giving up.
      if (r.threads.length === 0 && r.error && attempt === 0) setTimeout(() => void load(1), 2000);
      else {
        fresh = true;
        setThreads(r);
      }
    };
    void load(0);
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="History"
        action={
          <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("home:openPath", overview.recordingsDir)}>
            <FolderOpenIcon /> Open folder
          </Button>
        }
      />
      {threads?.error && threads.threads.length === 0 && overview.sessions.length > 0 ? (
        <div className="flex items-start gap-2 rounded-lg bg-warning/8 px-3 py-2 text-xs text-warning-foreground dark:bg-warning/16">
          <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">Couldn't load your T3 threads, so sending is off. {threads.error}</span>
          <Button size="xs" variant="outline" onClick={() => api.go("t3")}>
            Open Connect
          </Button>
        </div>
      ) : null}
      {overview.sessions.length === 0 ? (
        <div className="rounded-xl border border-border/60 border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
          No annotations yet. Press <Shortcut accelerator={overview.settings.hotkey} /> anywhere to record one.
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-border/50 rounded-xl border border-border/60 bg-card/40 shadow-xs/5">
          {overview.sessions.map((s) => (
            <SessionRow key={s.id} session={s} threads={threads} onDeleted={api.setOverview} />
          ))}
        </div>
      )}
    </div>
  );
}

function SessionRow({
  session: s,
  threads,
  onDeleted,
}: {
  session: SessionSummary;
  threads: ThreadListResult | null;
  onDeleted(o: Overview): void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [target, setTarget] = useState<ThreadOption | null>(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 3000);
    return () => clearTimeout(t);
  }, [confirm]);
  // Each thread once, newest first, with its project icon when T3 still lists it.
  const sentTo = [...new Map(s.sends.map((x) => [x.threadId || x.title, x])).values()].reverse();
  const known = (id: string) => threads?.threads.find((t) => t.id === id);

  const resend = async () => {
    if (!target) return;
    setSending(true);
    setResult(null);
    const r = (await window.t3annotate.invoke(
      "home:resend",
      s.dir,
      target.newThread ? "" : target.id,
      target.newThread ? `New thread in ${target.projectTitle}` : target.title,
      target.serverUrl,
      target.newThread ? target.projectId : undefined,
    )) as SendResult;
    setSending(false);
    if (r.ok) {
      setTarget(null);
      setResult(null);
    } else setResult(r.error ?? "Sending failed");
  };

  return (
    <div className="group flex flex-col">
      <div className="flex gap-4 px-4 pt-3 pb-2">
        <Thumb session={s} className="h-[4.5rem] w-32">
          <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 font-medium text-[10px] text-white tabular-nums">
            {fmtDuration(s.durationMs)}
          </span>
        </Thumb>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-medium text-sm">{s.title ?? fmtWhen(s.startedAt)}</span>
          <div className="truncate text-xs text-muted-foreground">
            {[s.title ? fmtWhen(s.startedAt) : null, s.app, `${s.notes} ${s.notes === 1 ? "note" : "notes"}`]
              .filter(Boolean)
              .join(" · ")}
          </div>
          <div className="line-clamp-2 text-xs text-foreground/80">{s.preview || "Nothing was said."}</div>
        </div>
        <div className="flex shrink-0 items-start gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
          {s.video ? (
            <Button size="icon-xs" variant="ghost-muted" title="Play the video" aria-label="Play the video" onClick={() => window.t3annotate.send("home:openPath", s.video)}>
              <PlayIcon />
            </Button>
          ) : null}
          <Button size="icon-xs" variant="ghost-muted" title="Open the folder" aria-label="Open the folder" onClick={() => window.t3annotate.send("home:openPath", s.dir)}>
            <FolderOpenIcon />
          </Button>
          <Button
            size={confirm ? "xs" : "icon-xs"}
            variant={confirm ? "destructive" : "ghost-destructive"}
            title="Delete this annotation"
            aria-label="Delete this annotation"
            onClick={async () => {
              if (!confirm) return setConfirm(true);
              onDeleted((await window.t3annotate.invoke("home:deleteSession", s.dir)) as Overview);
            }}
          >
            <Trash2Icon />
            {confirm ? "Delete" : null}
          </Button>
        </div>
      </div>

      {/* A failed send keeps its target, so its error shows above the send bar. */}
      {target && result ? (
        <div className="mx-4 mb-1 flex items-start gap-1.5 text-xs break-words text-destructive-foreground">
          <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">{result}</span>
        </div>
      ) : null}
      {/* Where it went, and sending it somewhere else. */}
      <div className="flex min-h-9 items-center gap-2 px-4 pb-3">
        {target ? (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
              <span className="shrink-0">Send to</span>
              {target.newThread ? <span className="shrink-0">a new thread in</span> : null}
              <ProjectIcon thread={target} />
              <span className="truncate font-medium">{target.newThread ? target.projectTitle : target.title}</span>
              {target.newThread ? null : <span className="shrink-0 text-muted-foreground">· {target.projectTitle}</span>}
            </span>
            <Button
              size="xs"
              variant="ghost"
              disabled={sending}
              onClick={() => {
                setTarget(null);
                setResult(null);
              }}
            >
              Cancel
            </Button>
            <Button size="xs" disabled={sending} onClick={() => void resend()}>
              {sending ? <Spinner size="sm" /> : <SendIcon />}
              {sending ? "Sending…" : result ? "Try again" : "Send"}
            </Button>
          </>
        ) : (
          <>
            <span
              className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-xs text-muted-foreground"
              title={sentTo.map((x) => x.title).join(", ") || undefined}
            >
              {result ? (
                <span className="truncate text-destructive-foreground">{result}</span>
              ) : sentTo.length ? (
                <>
                  <span className="shrink-0">Sent to</span>
                  {sentTo.map((x, i) => {
                    const t = known(x.threadId);
                    return (
                      <span key={x.threadId || x.title} className="flex min-w-0 items-center gap-1.5">
                        {t ? <ProjectIcon thread={t} /> : null}
                        <span className="truncate text-foreground">{t?.title ?? x.title}</span>
                        {i < sentTo.length - 1 ? <span>,</span> : null}
                      </span>
                    );
                  })}
                </>
              ) : (
                "Not sent"
              )}
            </span>
            <ThreadCombobox
              threads={threads?.threads ?? []}
              projects={threads?.projects ?? []}
              value={null}
              onChange={setTarget}
              align="end"
              popupClassName="w-80"
              trigger={<Button size="xs" variant="outline" disabled={!threads?.threads.length && !threads?.projects?.length} />}
            >
              {threads ? <SendIcon /> : <Spinner size="sm" />}
              {sentTo.length ? "Send to another thread" : "Send to a thread"}
            </ThreadCombobox>
          </>
        )}
      </div>
    </div>
  );
}

// ── Vocabulary ──────────────────────────────────────────────────────────────────────────

export function VocabularyPage({ api }: { api: HomeApi }) {
  const initial = Object.entries(api.overview.settings.replacements).map(([from, to]) => ({ from, to }));
  const [rows, setRows] = useState(initial);
  // Focus the row Add just made.
  const [added, setAdded] = useState(false);
  const save = (next: typeof rows) => {
    setRows(next);
    const map: Record<string, string> = {};
    for (const r of next) if (r.from.trim()) map[r.from.trim()] = r.to;
    void api.update({ replacements: map });
  };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Vocabulary"
        description="The speech model sometimes mishears names. Each word fix rewrites what it heard before your notes are built."
      />
      <SettingsSection
        title="Word fixes"
        description="Matches whole words, ignoring case. Applies to new annotations."
        headerAction={
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              setRows([...rows, { from: "", to: "" }]);
              setAdded(true);
            }}
          >
            <PlusIcon /> Add
          </Button>
        }
      >
        {rows.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            No word fixes yet. Add one for a name it gets wrong, like "row blocks" → "Roblox".
          </div>
        ) : null}
        {rows.length > 0 ? (
          <div data-slot="settings-row" className="flex items-center gap-2 px-4 pt-3 pb-1 text-xs text-muted-foreground">
            <label htmlFor="vocab-from-0" className="flex-1">
              Heard
            </label>
            <span className="w-4" />
            <label htmlFor="vocab-to-0" className="flex-1">
              Write as
            </label>
            <span className="w-6" />
          </div>
        ) : null}
        {rows.map((row, i) => (
          <div key={i} data-slot="settings-row" className="flex items-center gap-2 px-4 py-2">
            <Input
              id={`vocab-from-${i}`}
              aria-label="Heard"
              size="sm"
              placeholder="row blocks"
              autoFocus={added && i === rows.length - 1}
              value={row.from}
              onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, from: e.target.value } : r)))}
              onBlur={() => save(rows)}
            />
            <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
            <Input
              id={`vocab-to-${i}`}
              aria-label="Write as"
              size="sm"
              placeholder="Roblox"
              value={row.to}
              onChange={(e) => setRows(rows.map((r, j) => (j === i ? { ...r, to: e.target.value } : r)))}
              onBlur={() => save(rows)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <Button size="icon-xs" variant="ghost-destructive" aria-label="Remove word fix" onClick={() => save(rows.filter((_, j) => j !== i))}>
              <XIcon />
            </Button>
          </div>
        ))}
      </SettingsSection>
    </div>
  );
}
