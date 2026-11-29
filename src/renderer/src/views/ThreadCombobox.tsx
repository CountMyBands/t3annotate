// Searchable T3 thread picker (T3's Combobox), shared by the review card and History.
import { PinIcon } from "lucide-react";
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
import type { ThreadOption } from "../../../shared/types";

export function ThreadCombobox({
  threads,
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

  return (
    <Combobox
      items={threads}
      filteredItems={filtered}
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
          placeholder={multiDevice ? "Search threads, projects and devices" : "Search threads and projects"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ComboboxEmpty>No matching threads.</ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-64">
          {(t: ThreadOption) => (
            <ComboboxItem key={t.id} value={t}>
              <ProjectIcon thread={t} />
              <span className={cn("min-w-0 flex-1 truncate", t.id === value?.id && "font-medium")}>{t.title}</span>
              {t.pinned ? <PinIcon className="size-3" /> : null}
              <span className="max-w-48 shrink-0 truncate text-xs text-muted-foreground">
                {t.projectTitle}
                {multiDevice && t.serverLabel ? ` · ${t.serverLabel}` : ""}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
