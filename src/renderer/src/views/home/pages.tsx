// Pages of the home window.
import {
  ArrowRightIcon,
  BookTextIcon,
  FolderOpenIcon,
  LogInIcon,
  LogOutIcon,
  MousePointer2Icon,
  PlayIcon,
  PlusIcon,
  ScanLineIcon,
  SendIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { NumberField, NumberFieldDecrement, NumberFieldGroup, NumberFieldIncrement, NumberFieldInput } from "~/components/ui/number-field";
import { cn } from "~/lib/utils";
import { MOUSE_LABELS, MOUSE_PREFIX, type MouseButtonName, shortcutKeys, triggerLabel } from "../../../../shared/labels";
import type { Overview, SendResult, SessionSummary, ThreadListResult, ThreadOption } from "../../../../shared/types";
import { ProjectIcon } from "~/components/ProjectIcon";
import { ThreadCombobox } from "../ThreadCombobox";
import { SetupBanner } from "./SetupBanner";
import { PairingCode, usePairingCode } from "../PairingCode";
import type { HomeApi } from "./HomeApp";
import { LevelMeter, MicSelect, useMicLevel, type MicDevice } from "./mic";
import { fileUrl, fmtDuration, fmtWhen, hotkeyLabel, PageHeader, SettingsRow, SettingsSection } from "./parts";

const cleanError = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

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

function SimpleSelect({
  items,
  value,
  onChange,
  className,
}: {
  items: Array<{ value: string; label: string }>;
  value: string;
  onChange(value: string): void;
  className?: string;
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v != null && onChange(String(v))}>
      <SelectTrigger className={cn("w-52", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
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
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between px-2">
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
          <Button
            size="icon-xs"
            variant="ghost-muted"
            title="Open the recordings folder"
            aria-label="Open the recordings folder"
            onClick={() => window.t3annotate.send("home:openPath", overview.recordingsDir)}
          >
            <FolderOpenIcon />
          </Button>
        </div>
        <div className="grid grid-cols-4 gap-4 rounded-xl border border-border/60 bg-card/40 px-4 py-3.5 shadow-xs/5">
          {stats.map((s) => (
            <div key={s.label} className="min-w-0">
              <div className="truncate font-medium text-2xl tabular-nums">{s.value}</div>
              <div className="text-xs text-muted-foreground">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      <section className="flex flex-col gap-1">
        <h2 className="px-4 pb-1 font-semibold text-base">Get started</h2>
        <StartRow
          icon={<ScanLineIcon />}
          title="Start an annotation"
          description="Record your screen and voice, then send it to a T3 thread."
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
          onClick={() => api.go("configuration")}
          right={
            <Kbd variant="outline">{triggerLabel(overview.settings)}</Kbd>
          }
        />
        <StartRow
          icon={<SendIcon />}
          title="Connect to T3 Code"
          description={
            overview.t3.signedIn
              ? "Signed in. Frames arrive in your threads as images."
              : "Sign in once so frames arrive in your threads as images."
          }
          onClick={() => api.go("t3")}
          right={
            overview.t3.signedIn ? (
              <span className="text-xs text-muted-foreground">Signed in</span>
            ) : (
              <span className="text-xs text-warning-foreground">Not signed in</span>
            )
          }
        />
        <StartRow
          icon={<BookTextIcon />}
          title="Add vocabulary"
          description="Fix words Parakeet mishears, like game and character names."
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
              History
            </Button>
          ) : null}
        </div>
        {overview.sessions.length === 0 ? (
          <div className="rounded-xl border border-border/60 border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            No annotations yet. Press <Shortcut accelerator={overview.settings.hotkey} /> in a game to record one.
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
                    <span className="truncate font-medium">{s.preview || `${s.notes} ${s.notes === 1 ? "note" : "notes"}`}</span>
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
    <div className="flex flex-col gap-4">
      <PageHeader
        title="History"
        action={
          <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("home:openPath", overview.recordingsDir)}>
            <FolderOpenIcon /> Open folder
          </Button>
        }
      />
      {overview.sessions.length === 0 ? (
        <div className="rounded-xl border border-border/60 border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
          Nothing recorded yet.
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
      <div className="flex gap-3.5 px-3 pt-3 pb-2">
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
        <div className="-me-1 flex shrink-0 items-start gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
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

      {/* Where it went, and sending it somewhere else. */}
      <div className="flex min-h-10 items-center gap-2 px-3 pb-2">
        {target ? (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
              <span className="shrink-0">Send to</span>
              {target.newThread ? <span className="shrink-0">a new thread in</span> : null}
              <ProjectIcon thread={target} />
              <span className="truncate font-medium">{target.newThread ? target.projectTitle : target.title}</span>
              {target.newThread ? null : <span className="shrink-0 text-muted-foreground">· {target.projectTitle}</span>}
            </span>
            <Button size="xs" variant="ghost" disabled={sending} onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button size="xs" disabled={sending} onClick={() => void resend()}>
              {sending ? <Spinner size="sm" /> : <SendIcon />}
              {sending ? "Sending…" : "Send"}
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
              trigger={<Button size="xs" variant="outline" disabled={!threads?.threads.length} />}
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
  const save = (next: typeof rows) => {
    setRows(next);
    const map: Record<string, string> = {};
    for (const r of next) if (r.from.trim()) map[r.from.trim()] = r.to;
    void api.update({ replacements: map });
  };
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Vocabulary"
        description="Parakeet sometimes mishears names. Each rule rewrites what it heard before your notes are built."
      />
      <SettingsSection
        title="Word fixes"
        headerAction={
          <Button size="xs" variant="outline" onClick={() => setRows([...rows, { from: "", to: "" }])}>
            <PlusIcon /> Add
          </Button>
        }
      >
        {rows.length === 0 ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">No word fixes yet.</div>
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
            />
            <Button size="icon-xs" variant="ghost-destructive" aria-label="Remove word fix" onClick={() => save(rows.filter((_, j) => j !== i))}>
              <XIcon />
            </Button>
          </div>
        ))}
      </SettingsSection>
      <p className="px-4 text-xs text-muted-foreground">
        Matches whole words, ignoring case. Applies to new annotations.
      </p>
    </div>
  );
}

// ── Configuration ───────────────────────────────────────────────────────────────────────

export function ConfigurationPage({ api }: { api: HomeApi }) {
  const { overview } = api;
  const s = overview.settings;
  const [error, setError] = useState<string | null>(null);
  const set = async (patch: Parameters<HomeApi["update"]>[0]) => setError(await api.update(patch));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Configuration" />
      {error ? (
        <div className="flex items-center gap-2 rounded-lg bg-destructive/8 px-3 py-2 text-xs text-destructive-foreground dark:bg-destructive/16">
          <TriangleAlertIcon className="size-3.5" /> {error}
        </div>
      ) : null}

      <SettingsSection title="Shortcuts">
        <SettingsRow
          title="Start and finish an annotation"
          description="A key combination or a mouse button (middle, back or forward)."
          control={<BindingField kind="shortcut" value={s.hotkey} onShortcut={(hotkey) => void set({ hotkey })} />}
        />
        <SettingsRow
          title="Cancel the recording"
          description="Throws away the annotation you're recording, without transcribing it."
          control={
            <BindingField
              kind="shortcut"
              value={s.cancelHotkey}
              onShortcut={(cancelHotkey) => void set({ cancelHotkey })}
              onClear={s.cancelHotkey ? () => void set({ cancelHotkey: "" }) : undefined}
            />
          }
        />
        <SettingsRow
          title="Laser trigger"
          description="Any key, or the middle, right, back or forward mouse button. Only taken over while recording."
          control={
            <BindingField
              kind="trigger"
              value={s.laserButton === "key" ? `key:${s.laserKey?.label ?? ""}` : `${MOUSE_PREFIX}${s.laserButton}`}
              onTrigger={(laserButton, laserKey) => void set({ laserButton, laserKey })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection title="Laser">
        <SettingsRow
          title="Click to toggle"
          description={
            s.laserMode === "toggle"
              ? "Press the trigger once to start drawing and again to stop. Easier for long strokes."
              : "Off: draw while you hold the trigger; the trail fades when you let go."
          }
          control={
            <Switch
              checked={s.laserMode === "toggle"}
              onCheckedChange={(on) => void set({ laserMode: on ? "toggle" : "hold" })}
            />
          }
        />
        <SettingsRow
          title="Trail fade"
          description="How long a stroke stays on screen after it ends."
          control={
            <NumberSetting
              value={s.laserFadeMs / 1000}
              min={0.1}
              max={30}
              step={0.1}
              unit="seconds"
              onCommit={(v) => void set({ laserFadeMs: Math.round(v * 1000) })}
            />
          }
        />
        <SettingsRow
          title="Colour"
          description="Pick one that stands out in your game."
          control={
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Laser colour">
              {LASER_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={s.laserColor === c.value}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => void set({ laserColor: c.value })}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border border-transparent transition-colors hover:border-input",
                    s.laserColor === c.value && "border-ring",
                  )}
                >
                  <span className="size-4 rounded-full" style={{ background: c.swatch }} />
                </button>
              ))}
            </div>
          }
        />
        <SettingsRow
          title="Thickness"
          control={
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Laser thickness">
              {(["thin", "medium", "thick"] as const).map((w) => (
                <Button
                  key={w}
                  size="sm"
                  variant={s.laserWidth === w ? "secondary" : "ghost"}
                  role="radio"
                  aria-checked={s.laserWidth === w}
                  onClick={() => void set({ laserWidth: w })}
                >
                  {w[0]!.toUpperCase() + w.slice(1)}
                </Button>
              ))}
            </div>
          }
        />
      </SettingsSection>

      <SettingsSection title="Notes">
        <SettingsRow
          title="Speech without the laser"
          description="Things you say while not pointing become their own notes, with a frame from that moment."
          control={<Switch checked={s.includeUnpointed} onCheckedChange={(includeUnpointed) => void set({ includeUnpointed })} />}
        />
        <SettingsRow
          title="Keys and clicks"
          description="Each note says which keys and mouse buttons you pressed. Typing is counted, never spelled out."
          control={<Switch checked={s.logInput} onCheckedChange={(logInput) => void set({ logInput })} />}
        />
        <SettingsRow
          title="Images per message"
          description="Note images attached to one T3 message, one per note. With more notes, they share images. The video and the zip with everything else take the rest of T3's 8."
          control={
            <NumberSetting value={s.maxFrames} min={1} max={7} step={1} unit="images" onCommit={(maxFrames) => void set({ maxFrames })} />
          }
        />
      </SettingsSection>

      <SettingsSection title="Recording">
        <SettingsRow
          title="Display to record"
          description="Point on this display; strokes on other displays won't match the video."
          control={
            <SimpleSelect
              items={overview.displays.map((d) => ({ value: String(d.index), label: d.label }))}
              value={String(Math.min(s.captureOutput, Math.max(0, overview.displays.length - 1)))}
              onChange={(v) => void set({ captureOutput: Number(v) })}
            />
          }
        />
        <SettingsRow
          title="Frame rate"
          description="Higher is smoother video and bigger files."
          control={<NumberSetting value={s.framerate} min={5} max={60} step={5} unit="fps" onCommit={(framerate) => void set({ framerate })} />}
        />
        <SettingsRow
          title="Keep recordings"
          description="Older recordings are deleted when T3 Annotate starts. 0 keeps them forever."
          control={<NumberSetting value={s.keepDays} min={0} max={3650} step={1} unit="days" onCommit={(keepDays) => void set({ keepDays })} />}
        />
      </SettingsSection>

      <SettingsSection title="Overlay">
        <SettingsRow
          title="Pill at the top"
          description={
            s.pillAnchor
              ? "You moved the pill by dragging it. Reset puts it back at the top or bottom."
              : "Off: the recording pill and review card sit at the bottom of the screen. Drag them to move them anywhere."
          }
          control={
            <div className="flex items-center gap-2">
              {s.pillAnchor ? (
                <Button size="xs" variant="outline" onClick={() => void set({ pillAnchor: null })}>
                  Reset position
                </Button>
              ) : null}
              <Switch
                checked={s.pillPosition === "top"}
                onCheckedChange={(on) => void set({ pillPosition: on ? "top" : "bottom" })}
              />
            </div>
          }
        />
        <SettingsRow
          title="Sound cues"
          description="A short tone when recording starts and stops."
          control={<Switch checked={s.soundCues} onCheckedChange={(soundCues) => void set({ soundCues })} />}
        />
      </SettingsSection>

      <SettingsSection title="App">
        <SettingsRow
          title="Start with Windows"
          description="Starts quietly in the tray when you sign in."
          control={
            <Switch
              checked={overview.startWithWindows}
              onCheckedChange={async (on) => api.setOverview((await window.t3annotate.invoke("home:setStartWithWindows", on)) as Overview)}
            />
          }
        />
        <SettingsRow
          title="Logs"
          description="What T3 Annotate did, for reporting a problem."
          control={
            <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("home:openLogs")}>
              <FolderOpenIcon /> Open log
            </Button>
          }
        />
        <SettingsRow
          title="Recordings"
          description={overview.recordingsDir}
          control={
            <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("home:openPath", overview.recordingsDir)}>
              <FolderOpenIcon /> Open
            </Button>
          }
        />
      </SettingsSection>
    </div>
  );
}

const LASER_COLORS: Array<{ value: Overview["settings"]["laserColor"]; label: string; swatch: string }> = [
  { value: "red", label: "Red", swatch: "rgb(255 48 64)" },
  { value: "yellow", label: "Yellow", swatch: "rgb(255 214 10)" },
  { value: "green", label: "Green", swatch: "rgb(48 230 110)" },
  { value: "cyan", label: "Cyan", swatch: "rgb(40 210 255)" },
  { value: "magenta", label: "Magenta", swatch: "rgb(255 64 220)" },
  { value: "white", label: "White", swatch: "rgb(235 235 245)" },
];

/** A typed number with T3's stepper buttons; saves when you leave the box or press Enter. */
function NumberSetting({
  value,
  min,
  max,
  step,
  unit,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onCommit(value: number): void;
}) {
  return (
    <div className="flex items-center gap-2">
      <NumberField
        value={value}
        min={min}
        max={max}
        step={step}
        className="w-32"
        onValueCommitted={(v) => {
          if (v !== null && Number.isFinite(v) && v !== value) onCommit(Math.min(max, Math.max(min, v)));
        }}
      >
        <NumberFieldGroup>
          <NumberFieldDecrement aria-label={`Fewer ${unit}`} />
          <NumberFieldInput className="text-center tabular-nums" aria-label={unit} />
          <NumberFieldIncrement aria-label={`More ${unit}`} />
        </NumberFieldGroup>
      </NumberField>
      <span className="w-14 text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}

const KEY_NAMES: Record<string, string> = {
  " ": "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

/** Turns a keydown into an Electron accelerator, or null while only modifiers are held. */
function toAccelerator(e: KeyboardEvent): string | null {
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) key = e.key;
  else key = KEY_NAMES[e.key] ?? null;
  if (!key) return null;
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  if (mods.length === 0 && !key.startsWith("F")) return null;
  return [...mods, key].join("+");
}

/** DOM mouse button numbers: 1 middle, 2 right, 3 back, 4 forward. Left (0) clicks the field. */
const DOM_BUTTONS: Record<number, MouseButtonName> = { 1: "middle", 2: "right", 3: "x1", 4: "x2" };
const MODIFIER_KEYS = new Set(["Control", "Alt", "Shift", "Meta"]);

/**
 * Click, then press what you want: a key combination or mouse button for a shortcut, or any
 * single key or mouse button for the laser trigger. Esc cancels.
 */
function BindingField({
  kind,
  value,
  onShortcut,
  onTrigger,
  onClear,
}: {
  kind: "shortcut" | "trigger";
  /** Shortcut accelerator ("Control+Alt+A", "Mouse:x2"), or the trigger as "Mouse:x1" / "key:F13". */
  value: string;
  onShortcut?: (accelerator: string) => void;
  onTrigger?: (button: Overview["settings"]["laserButton"], key: { vk: number; label: string } | null) => void;
  onClear?: () => void;
}) {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    const done = () => setRecording(false);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return done();
      if (kind === "shortcut") {
        const accelerator = toAccelerator(e);
        if (accelerator) {
          done();
          onShortcut?.(accelerator);
        }
      } else if (!MODIFIER_KEYS.has(e.key) || e.location !== 0) {
        // keyCode is the Windows virtual-key code the low-level hook sees.
        const label = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.code.replace(/^(Key|Digit)/, "") || e.key;
        done();
        onTrigger?.("key", { vk: e.keyCode, label });
      }
    };
    const onMouse = (e: MouseEvent) => {
      const button = DOM_BUTTONS[e.button];
      if (!button) return; // left click: let it focus or blur as usual
      e.preventDefault();
      e.stopPropagation();
      if (kind === "shortcut") {
        if (button === "right") return; // right-click everywhere would be taken over
        done();
        onShortcut?.(`${MOUSE_PREFIX}${button}`);
      } else {
        done();
        onTrigger?.(button, null);
      }
    };
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onMouse, true);
    window.addEventListener("auxclick", stop, true);
    window.addEventListener("contextmenu", stop, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onMouse, true);
      window.removeEventListener("auxclick", stop, true);
      window.removeEventListener("contextmenu", stop, true);
    };
  }, [recording, kind, onShortcut, onTrigger]);

  const keys =
    kind === "trigger"
      ? [value.startsWith("key:") ? value.slice(4) || "a key" : (MOUSE_LABELS[value.slice(MOUSE_PREFIX.length) as MouseButtonName] ?? value)]
      : shortcutKeys(value);

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        className={cn("w-56 justify-center", recording && "border-ring ring-[3px] ring-ring/24")}
        onClick={() => setRecording(true)}
        onBlur={() => setRecording(false)}
      >
        {recording ? (
          <span className="text-muted-foreground">
            {kind === "shortcut" ? "Press keys or a mouse button…" : "Press a key or mouse button…"}
          </span>
        ) : keys.length ? (
          <KbdGroup>
            {keys.map((k) => (
              <Kbd key={k} variant="outline">
                {k}
              </Kbd>
            ))}
          </KbdGroup>
        ) : (
          <span className="text-muted-foreground">Not set</span>
        )}
      </Button>
      {onClear ? (
        <Button size="icon-sm" variant="ghost-muted" aria-label="Clear shortcut" title="Clear" onClick={onClear}>
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}

// ── Sound ───────────────────────────────────────────────────────────────────────────────

export function SoundPage({ api, devices }: { api: HomeApi; devices: MicDevice[] }) {
  const s = api.overview.settings;
  const level = useMicLevel(s.micDeviceId, true);
  const current = devices.find((d) => d.deviceId === (s.micDeviceId ?? "default"))?.label ?? s.micLabel ?? "";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Sound" />
      <SettingsSection title="Microphone">
        <SettingsRow
          title="Input device"
          description="Default follows the Windows sound settings."
          control={
            <MicSelect
              className="w-64"
              devices={devices}
              value={s.micDeviceId}
              onChange={(d) => void api.update({ micDeviceId: d?.deviceId ?? null, micLabel: d?.label ?? null })}
            />
          }
        />
        <SettingsRow title="Input level" control={<LevelMeter level={level} />} />
      </SettingsSection>
      {/Remote Audio/i.test(current) ? (
        <div className="flex items-start gap-2 rounded-lg bg-info/8 px-3 py-2 text-xs text-info-foreground dark:bg-info/16">
          <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
          You're on Remote Desktop, so the mic is the remote computer's ("Remote Audio"). Your real mic shows up when you're at
          the PC.
        </div>
      ) : null}
    </div>
  );
}

// ── Speech model ────────────────────────────────────────────────────────────────────────

export function SpeechPage({ api }: { api: HomeApi }) {
  const sp = api.overview.speech;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Speech model" description="Transcription runs on this PC. Nothing you say leaves it." />
      <SettingsSection title="Models">
        <SettingsRow
          title={sp.model}
          description="NVIDIA Parakeet, with word timings so each laser stroke gets the words said while drawing it."
          control={
            sp.status === "ready" ? (
              <span className="text-xs text-muted-foreground">Ready on {sp.backend?.startsWith("Vulkan") ? "GPU" : "CPU"}</span>
            ) : sp.status === "missing" ? (
              <span className="text-xs text-warning-foreground">Not downloaded (see Home)</span>
            ) : sp.status === "loading" ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Spinner size="xs" /> Loading
              </span>
            ) : (
              <span className="text-xs text-destructive-foreground">Failed</span>
            )
          }
        >
          {sp.error ? <p className="text-xs break-words text-destructive-foreground">{sp.error}</p> : null}
        </SettingsRow>
        <SettingsRow
          title="Silero voice detection"
          description="Finds the parts with speech so long annotations transcribe in pieces."
          control={<span className="text-xs text-muted-foreground">{sp.vad ? "On" : sp.status === "loading" ? "Loading" : "Off"}</span>}
        />
        <SettingsRow title="Backend" description="Vulkan on your graphics card, CPU as a fallback." control={<span className="font-mono text-xs text-muted-foreground">{sp.backend ?? "…"}</span>} />
      </SettingsSection>
    </div>
  );
}

// ── T3 Code ─────────────────────────────────────────────────────────────────────────────

export function T3Page({ api }: { api: HomeApi }) {
  const { t3 } = api.overview;
  const pairing = usePairingCode();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const run = async (key: string, channel: string, ...args: unknown[]) => {
    setBusy(key);
    setError(null);
    try {
      api.setOverview((await window.t3annotate.invoke(channel, ...args)) as Overview);
      return true;
    } catch (e) {
      setError(cleanError(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="T3 Code" />
      <SettingsSection title="Devices">
        {t3.servers.map((server) => (
          <SettingsRow
            key={server.mcpUrl}
            title={server.label}
            description={
              <>
                <span className="font-mono">{new URL(server.mcpUrl).host}</span>
                {" · "}
                {server.signedIn
                  ? `Signed in${server.signedInAt ? ` ${fmtWhen(server.signedInAt).toLowerCase()}` : ""}; its threads show in the picker`
                  : "Not signed in"}
              </>
            }
            control={
              <div className="flex items-center gap-1">
                {server.signedIn ? (
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run(server.mcpUrl, "home:signOut", server.mcpUrl)}>
                    <LogOutIcon /> Sign out
                  </Button>
                ) : (
                  <Button size="sm" disabled={busy !== null} onClick={() => void run(server.mcpUrl, "home:signIn", server.mcpUrl)}>
                    {busy === server.mcpUrl ? <Spinner size="sm" /> : <LogInIcon />}
                    {busy === server.mcpUrl ? "Waiting for browser…" : "Sign in"}
                  </Button>
                )}
                {!server.local ? (
                  <Button
                    size="icon-sm"
                    variant="ghost-destructive"
                    aria-label={`Remove ${server.label}`}
                    title="Remove this device"
                    disabled={busy !== null}
                    onClick={() => void run(server.mcpUrl, "home:removeT3Server", server.mcpUrl)}
                  >
                    <XIcon />
                  </Button>
                ) : null}
              </div>
            }
          >
            {pairing && busy === server.mcpUrl ? <PairingCode pairing={pairing} /> : null}
          </SettingsRow>
        ))}
        <SettingsRow
          title="Add a device"
          description="Threads on another computer, through T3 Connect. In T3 Code there: Settings > Sharing & access > Use T3 Code in another app (MCP), then copy the URL."
        >
          <form
            className="flex items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run("add", "home:addT3Server", address)) setAddress("");
            }}
          >
            <Input
              size="sm"
              aria-label="T3 Connect MCP URL"
              placeholder="https://….t3coderelay.com/mcp"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="font-mono"
            />
            <Button size="sm" type="submit" disabled={!address.trim() || busy !== null}>
              {busy === "add" ? <Spinner size="sm" /> : <PlusIcon />} Add
            </Button>
          </form>
        </SettingsRow>
        {error ? (
          <div data-slot="settings-row" className="px-4 py-3 text-xs break-words text-destructive-foreground">
            {error}
          </div>
        ) : null}
      </SettingsSection>
      <p className="px-4 text-xs text-muted-foreground">
        When T3 asks, choose Full access: it refuses sends to full-access threads from a lower level. Through T3 Connect
        you approve with your T3 Connect account.
      </p>
    </div>
  );
}
