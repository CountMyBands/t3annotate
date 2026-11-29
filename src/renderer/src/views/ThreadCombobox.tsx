// Searchable T3 thread picker (T3's Combobox), shared by the review card and History.
import { PinIcon, PlusIcon } from "lucide-react";
import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "~/components/ui/combobox";
import { ProjectIcon } from "~/components/ProjectIcon";
import { cn } from "~/lib/utils";
import type { ProjectOption, ThreadOption } from "../../../shared/types";

/** A "New thread in <project>" choice, standing in for the thread made when the annotation is sent. */
export function newThreadOption(project: ProjectOption): ThreadOption {
  return {
    id: `new:${project.serverUrl ?? ""}:${project.id}`,
    title: "New thread",
    projectId: project.id,
    projectTitle: project.title,
    projectIcon: project.icon,
    projectFavicon: project.favicon,
    serverUrl: project.serverUrl,
    serverLabel: project.serverLabel,
    pinned: false,
    updatedAt: "",
    newThread: true,
  };
}

/** Most "New thread in …" choices shown for a search. */
const MAX_NEW_THREAD_OPTIONS = 4;

export function ThreadCombobox({
  threads,
  projects = [],
  value,
  onChange,
  onOpenChange,
  trigger,
  children,
  side = "bottom",
  align = "start",
  popupClassName,
}: {
  threads: ThreadOption[];
  /** Projects a new thread can be made in; without them there is no "New thread" choice. */
  projects?: ProjectOption[];
  value: ThreadOption | null;
  onChange(thread: ThreadOption): void;
  onOpenChange?(open: boolean): void;
  /** Element the trigger renders as, e.g. a T3 Button. */
  trigger: ReactElement;
  children: ReactNode;
  side?: "top" | "bottom";
  align?: "start" | "end";
  popupClassName?: string;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // With threads from more than one device, each shows which device it's on.
  const multiDevice = useMemo(() => new Set(threads.map((t) => t.serverUrl ?? "")).size > 1, [threads]);
  const filtered = useMemo(
    () =>
      needle
        ? threads.filter(
            (t) =>
              t.title.toLowerCase().includes(needle) ||
              t.projectTitle.toLowerCase().includes(needle) ||
              (t.serverLabel ?? "").toLowerCase().includes(needle),
          )
        : threads,
    [threads, needle],
  );
  // New threads: in projects matching the search, or (no search) in the chosen thread's project.
  const newOptions = useMemo(() => {
    const sameDevice = (p: ProjectOption, t: ThreadOption | null) => (p.serverUrl ?? "") === (t?.serverUrl ?? "");
    const current = value ?? threads[0] ?? null;
    const matches = needle
      ? projects.filter(
          (p) => p.title.toLowerCase().includes(needle) || "new thread".includes(needle) || (multiDevice && (p.serverLabel ?? "").toLowerCase().includes(needle)),
        )
      : projects.filter((p) => current && p.id === current.projectId && sameDevice(p, current));
    return matches.slice(0, MAX_NEW_THREAD_OPTIONS).map(newThreadOption);
  }, [projects, needle, value, threads, multiDevice]);
  const allItems = useMemo(() => [...projects.map(newThreadOption), ...threads], [projects, threads]);
  const shown = useMemo(() => [...newOptions, ...filtered], [newOptions, filtered]);

  return (
    <Combobox
      items={allItems}
      filteredItems={shown}
      autoHighlight
      itemToStringLabel={(t: ThreadOption) => t.title}
      isItemEqualToValue={(a: ThreadOption, b: ThreadOption) => a.id === b.id}
      value={value}
      onOpenChange={(open) => {
        if (!open) setQuery("");
        onOpenChange?.(open);
      }}
      onValueChange={(t) => {
        if (t) onChange(t as ThreadOption);
      }}
    >
      <ComboboxTrigger render={trigger}>{children}</ComboboxTrigger>
      {/* Solid, not glass: the pill's transparent window has no desktop to blur, so a game would show through. */}
      <ComboboxPopup side={side} align={align} className={cn("!bg-popover", popupClassName)}>
        <ComboboxSearchInput
          aria-label="Search threads"
          placeholder={
            projects.length
              ? "Search threads, or a project for a new thread"
              : multiDevice
                ? "Search threads, projects and devices"
                : "Search threads and projects"
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ComboboxEmpty>No matching threads.</ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-64">
          {(t: ThreadOption) =>
            t.newThread ? (
              <ComboboxItem key={t.id} value={t}>
                <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  New thread in <ProjectIcon thread={t} className="inline-flex align-[-2px]" />{" "}
                  <span className="font-medium">{t.projectTitle}</span>
                </span>
                {multiDevice && t.serverLabel ? (
                  <span className="max-w-48 shrink-0 truncate text-xs text-muted-foreground">{t.serverLabel}</span>
                ) : null}
              </ComboboxItem>
            ) : (
            <ComboboxItem key={t.id} value={t}>
              <ProjectIcon thread={t} />
              <span className={cn("min-w-0 flex-1 truncate", t.id === value?.id && "font-medium")}>{t.title}</span>
              {t.pinned ? <PinIcon className="size-3" /> : null}
              <span className="max-w-48 shrink-0 truncate text-xs text-muted-foreground">
                {t.projectTitle}
                {multiDevice && t.serverLabel ? ` · ${t.serverLabel}` : ""}
              </span>
            </ComboboxItem>
            )
          }
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
