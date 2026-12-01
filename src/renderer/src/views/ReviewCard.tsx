// The expanded pill: pick a T3 thread, tidy the notes, send.
import {
  ChevronRightIcon,
  ChevronsUpDownIcon,
  FolderOpenIcon,
  LogInIcon,
  PencilIcon,
  PlusIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";
import type { Annotation, ProjectOption, ReviewSession, SendResult, ThreadListResult, ThreadOption } from "../../../shared/types";
import { ProjectIcon } from "~/components/ProjectIcon";
import { ThreadCombobox } from "./ThreadCombobox";
import { PairingCode, usePairingCode } from "./PairingCode";

const DEFAULT_TITLE = "New annotation";

const fmt = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const frameUrl = (dir: string, frame: string) =>
  `t3annotate://file/${encodeURIComponent(`${dir}\\frames\\${frame}`)}`;

export function ReviewCard({ session, pickerSide = "top" }: { session: ReviewSession; pickerSide?: "top" | "bottom" }) {
  const [notes, setNotes] = useState<Annotation[]>(session.annotations);
  const [threads, setThreads] = useState<ThreadListResult | null>(null);
  // A thread, or a "New thread in <project>" choice (made on send).
  const [picked, setPicked] = useState<ThreadOption | null>(null);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const pairing = usePairingCode();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(DEFAULT_TITLE);
  // A test send tells the agent not to act on it.
  const [test, setTest] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  // Notes start folded: the frames strip and the thread picker are usually all you need.
  const [notesOpen, setNotesOpen] = useState(false);
  // Discard deletes the recording, so it asks once; the confirm times out.
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  useEffect(() => {
    if (!confirmDiscard) return;
    const t = setTimeout(() => setConfirmDiscard(false), 3000);
    return () => clearTimeout(t);
  }, [confirmDiscard]);

  const applyThreads = useCallback((result: ThreadListResult) => {
    setThreads(result);
    setPicked((current) => {
      if (current?.newThread) return current;
      if (current) return result.threads.find((t) => t.id === current.id) ?? null;
      return result.threads.find((t) => t.id === result.lastThreadId) ?? null;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let fresh = false;
    setLoadingThreads(true);
    // The last listing shows at once; the fresh one (usually fetched while recording) replaces it.
    void window.t3annotate.invoke("threads:cached").then((r) => {
      if (!cancelled && !fresh) applyThreads(r as ThreadListResult);
    });
    void window.t3annotate
      .invoke("threads:list")
      .then((r) => {
        fresh = true;
        if (!cancelled) applyThreads(r as ThreadListResult);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoadingThreads(false);
      });
    return () => {
      cancelled = true;
    };
  }, [applyThreads]);

  const signIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      applyThreads((await window.t3annotate.invoke("t3:signIn")) as ThreadListResult);
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': /, "") : String(e));
    } finally {
      setSigningIn(false);
    }
  };

  const thread = picked;
  const images = Math.min(8, notes.filter((n) => n.frame).length);
  const canSend = !!thread && !sending;

  const send = useCallback(async () => {
    if (!thread || sending) return;
    setSending(true);
    setError(null);
    const result = (await window.t3annotate.invoke("session:send", {
      sessionId: session.id,
      threadId: thread.newThread ? "" : thread.id,
      newThreadProjectId: thread.newThread ? thread.projectId : undefined,
      title: title.trim() && title.trim() !== DEFAULT_TITLE ? title.trim() : null,
      threadTitle: thread.newThread ? `New thread in ${thread.projectTitle}` : thread.title,
      serverUrl: thread.serverUrl,
      annotations: notes,
      test,
    })) as SendResult;
    setSending(false);
    const sentTo = thread.newThread
      ? { ...thread, id: result.threadId ?? thread.id, title: `New thread in ${thread.projectTitle}`, newThread: false }
      : thread;
    if (result.ok) window.t3annotate.send("session:sent", sentTo, result.images ?? 0);
    else setError(result.error ?? "Sending failed.");
  }, [thread, sending, session.id, notes, title, test]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void send();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [send]);



  return (
    <div data-pill-surface className="t3annotate-enter flex w-[38rem] flex-col overflow-hidden rounded-[20px] border bg-popover text-popover-foreground shadow-[0_24px_72px_-20px_rgb(0_0_0/90%)] dark:border-white/8">
      <div className="flex items-center gap-2 px-4 py-3">
        <input
          aria-label="Annotation name"
          value={title}
          placeholder={DEFAULT_TITLE}
          spellCheck={false}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.ctrlKey) e.currentTarget.blur();
            if (e.key === "Escape") {
              setTitle(DEFAULT_TITLE);
              e.currentTarget.blur();
            }
          }}
          ref={titleRef}
          // Sized to its text so the pencil sits right after the name.
          className="peer -ms-1.5 h-7 max-w-80 min-w-12 truncate rounded-md border border-transparent bg-transparent px-1.5 font-medium text-sm outline-none transition-colors [field-sizing:content] placeholder:text-muted-foreground hover:border-input focus:border-ring focus:bg-background dark:focus:bg-input/32"
        />
        <button
          type="button"
          aria-label="Rename annotation"
          title="Rename"
          onClick={() => titleRef.current?.focus()}
          className="-ms-1 flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground peer-focus:hidden"
        >
          <PencilIcon className="size-3.5" />
        </button>
        <span className="flex-1" />
        {session.app ? <span className="shrink-0 text-xs text-muted-foreground">{session.app}</span> : null}
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label="Open the recording folder"
          title="Open the recording folder"
          onClick={() => window.t3annotate.send("session:openFolder", session.dir)}
        >
          <FolderOpenIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label="Close and keep it in History"
          title="Close and keep it in History"
          disabled={sending}
          onClick={() => window.t3annotate.send("session:discard", false)}
        >
          <XIcon />
        </Button>
      </div>

      
      {session.warning ? (
        <div className="mx-4 mb-3 flex items-start gap-2 rounded-lg bg-warning/8 px-3 py-2 text-xs text-warning-foreground dark:bg-warning/16">
          <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span>{session.warning}</span>
        </div>
      ) : null}

      <div className="border-t dark:border-white/6">
        {notes.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing was said or pointed at in this annotation.
          </div>
        ) : (
          <Collapsible open={notesOpen} onOpenChange={setNotesOpen}>
            <CollapsibleTrigger className="flex w-full items-center gap-2 px-4 py-3 text-left outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.03]">
              <ChevronRightIcon
                className={cn("size-4 text-muted-foreground transition-transform duration-150", notesOpen && "rotate-90")}
              />
              <span className="font-medium text-sm">
                {notes.length} {notes.length === 1 ? "note" : "notes"}
                <span className="font-normal text-muted-foreground"> · {fmt(session.durationMs)}</span>
              </span>
              {threads?.signedIn && images > 0 ? (
                <span className="text-xs text-muted-foreground">
                  {images} {images === 1 ? "image" : "images"}
                </span>
              ) : null}
              {/* Collapsed, the frames still show what you pointed at. */}
              <span className="ms-auto flex items-center gap-1">
                {notes
                  .filter((n) => n.frame)
                  .slice(0, 6)
                  .map((n) => (
                    <span key={n.id} className="relative block h-7 w-12 overflow-hidden rounded-sm border bg-background dark:border-white/8">
                      <img
                        src={frameUrl(session.dir, n.frame!)}
                        alt=""
                        draggable={false}
                        className="size-full object-cover"
                        style={
                          n.focus
                            ? {
                                transform: "scale(2.2)",
                                transformOrigin: `${(n.focus.x * 100).toFixed(1)}% ${(n.focus.y * 100).toFixed(1)}%`,
                              }
                            : undefined
                        }
                      />
                    </span>
                  ))}
              </span>
            </CollapsibleTrigger>
            <CollapsiblePanel animate={false}>
          <ScrollArea scrollFade className="max-h-[22rem] border-t dark:border-white/6">
            <ol className="flex flex-col gap-1 p-2">
              {notes.map((note, i) => (
                <NoteRow
                  key={note.id}
                  index={i}
                  note={note}
                  dir={session.dir}
                  onChange={(text) => setNotes((all) => all.map((n) => (n.id === note.id ? { ...n, text } : n)))}
                  onRemove={() => setNotes((all) => all.filter((n) => n.id !== note.id))}
                />
              ))}
            </ol>
          </ScrollArea>
            </CollapsiblePanel>
          </Collapsible>
        )}
      </div>

      {error ? (
        <div className="mx-4 my-3 rounded-lg bg-destructive/8 px-3 py-2 text-xs break-words text-destructive-foreground dark:bg-destructive/16">
          {error}
        </div>
      ) : null}

      {threads?.signedIn && threads.error && threads.threads.length === 0 && !loadingThreads ? (
        <div className="mx-4 my-3 flex items-start gap-2 rounded-lg bg-warning/8 px-3 py-2 text-xs break-words text-warning-foreground dark:bg-warning/16">
          <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">Couldn't load your threads. {threads.error}</span>
        </div>
      ) : null}

      {threads && !threads.signedIn ? (
        <div className="px-4 py-3">
          <div className="flex items-center gap-2 rounded-lg bg-info/8 px-3 py-2 text-xs text-info-foreground dark:bg-info/16">
            <span className="min-w-0 flex-1">
              {threads.threads.length === 0
                ? "Sign in to T3 to list your threads and attach the frames as images."
                : "Not signed in to T3, so frames go as file paths instead of images"}
            </span>
            <Button size="xs" variant="outline" onClick={() => void signIn()} disabled={signingIn}>
              {signingIn ? <Spinner size="sm" /> : <LogInIcon />}
              {signingIn ? "Waiting for browser…" : "Sign in"}
            </Button>
          </div>
          {pairing ? <PairingCode pairing={pairing} className="mt-2" /> : null}
        </div>
      ) : null}

      <div className="flex items-center gap-2 border-t px-4 py-3 dark:border-white/6">
        <div className="min-w-0 flex-1">
          <ThreadPicker
            threads={threads?.threads ?? []}
            projects={threads?.projects ?? []}
            loading={loadingThreads}
            value={thread}
            onChange={setPicked}
            side={pickerSide}
          />
        </div>
        <label
          className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
          title="Tells the agent this is a test: don't change anything, just say what it would do"
        >
          <Switch size="sm" checked={test} onCheckedChange={setTest} disabled={sending} />
          Test
        </label>
        <Button
          size="sm"
          variant={confirmDiscard ? "destructive" : "ghost"}
          title={confirmDiscard ? undefined : "Delete this recording"}
          onClick={() => (confirmDiscard ? window.t3annotate.send("session:discard", true) : setConfirmDiscard(true))}
          disabled={sending}
        >
          {confirmDiscard ? "Delete" : "Discard"}
        </Button>
        <Button size="sm" onClick={() => void send()} disabled={!canSend || notes.length === 0}>
          {sending ? <Spinner size="sm" /> : null}
          {sending ? "Sending…" : "Send"}
          {!sending ? (
            <KbdGroup className="-me-1 ms-0.5">
              <Kbd className="bg-white/16 text-primary-foreground/80">Ctrl</Kbd>
              <Kbd className="bg-white/16 text-primary-foreground/80">↵</Kbd>
            </KbdGroup>
          ) : null}
        </Button>
      </div>
    </div>
  );
}

function NoteRow({
  index,
  note,
  dir,
  onChange,
  onRemove,
}: {
  index: number;
  note: Annotation;
  dir: string;
  onChange(text: string): void;
  onRemove(): void;
}) {
  return (
    <li className="group flex gap-3 rounded-xl p-2 hover:bg-foreground/[0.03]">
      <div className="relative h-[4.5rem] w-32 shrink-0 overflow-hidden rounded border bg-background dark:border-white/8">
        {note.frame ? (
          <img
            src={frameUrl(dir, note.frame)}
            alt=""
            draggable={false}
            className="size-full object-cover"
            // Zoom towards the laser so the circled thing is visible at thumbnail size.
            style={
              note.focus
                ? {
                    transform: "scale(2.2)",
                    transformOrigin: `${(note.focus.x * 100).toFixed(1)}% ${(note.focus.y * 100).toFixed(1)}%`,
                  }
                : undefined
            }
          />
        ) : (
          <div className="flex size-full items-center justify-center text-[11px] text-muted-foreground">No frame</div>
        )}
        <Button
          size="icon-micro"
          variant="media-close"
          className="absolute top-1 right-1 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          aria-label={`Remove note ${index + 1}`}
          title="Remove this note"
          onClick={onRemove}
        >
          <XIcon />
        </Button>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-xs tabular-nums text-muted-foreground">
            <span className="text-foreground">{index + 1}</span>
            <span className="mx-1.5 opacity-50">·</span>
            {fmt(note.startMs)}–{fmt(note.endMs)}
          </span>
          {/* Ends on the text box's right edge. */}
          <span className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            {note.laser ? <span className="size-1.5 rounded-full bg-laser" aria-label="Laser" /> : null}
            {note.laser ? note.where : "No laser"}
          </span>
        </div>
        <Textarea
          size="sm"
          rows={1}
          className="[&_textarea]:resize-none"
          value={note.text}
          placeholder={note.laser ? "Nothing said. Describe what you pointed at…" : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </li>
  );
}

function ThreadPicker({
  threads,
  projects,
  loading,
  value,
  onChange,
  side,
}: {
  threads: ThreadOption[];
  projects: ProjectOption[];
  side: "top" | "bottom";
  loading: boolean;
  value: ThreadOption | null;
  onChange(thread: ThreadOption): void;
}) {
  return (
    <ThreadCombobox
      threads={threads}
      projects={projects}
      value={value}
      onChange={onChange}
      side={side}
      popupClassName="w-(--anchor-width)"
      trigger={<Button type="button" variant="outline" size="sm" className="w-full justify-start" disabled={loading && !threads.length} />}
    >
      <span className="shrink-0 text-muted-foreground">Send to</span>
      {loading && !threads.length ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <Spinner size="sm" /> Loading threads…
        </span>
      ) : value?.newThread ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0">New thread in</span>
          <ProjectIcon thread={value} />
          <span className="truncate font-medium">{value.projectTitle}</span>
        </span>
      ) : value ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <ProjectIcon thread={value} />
          <span className="truncate">{value.title}</span>
          <span className="shrink-0 truncate text-muted-foreground">· {value.projectTitle}</span>
        </span>
      ) : (
        <span className="flex-1 text-start text-muted-foreground">Choose a thread…</span>
      )}
      <ChevronsUpDownIcon className="ms-auto opacity-60" />
    </ThreadCombobox>
  );
}
