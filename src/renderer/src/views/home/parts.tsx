// Small layout pieces for the home window. Class strings are T3 Code's own:
// SidebarMenuButton (components/ui/sidebar.tsx) and SettingsSection/SettingsRow
// (components/settings/settingsLayout.tsx, SettingsGroup.tsx), minus T3's settings-scope plumbing.
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";

const sidebarMenuButton =
  "peer/menu-button flex w-full cursor-pointer items-center gap-[var(--sidebar-control-gap)] overflow-hidden text-left outline-hidden ring-ring transition-[width,height,padding] hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset active:bg-sidebar-row-active active:text-sidebar-foreground disabled:pointer-events-none disabled:opacity-64 data-[active=true]:bg-sidebar-row-selected data-[active=true]:font-medium data-[active=true]:text-sidebar-foreground [&>span:last-child]:truncate [&>svg:not([class*='size-'])]:size-4 [&>svg]:shrink-0 [&>svg]:text-[var(--sidebar-icon-color)] hover:[&>svg]:text-sidebar-foreground active:[&>svg]:text-sidebar-foreground data-[active=true]:[&>svg]:text-sidebar-foreground h-8 rounded-[var(--control-radius)] px-[var(--sidebar-row-content-inset)] py-1.5 text-sm font-medium text-sidebar-muted-foreground/80";

export function SidebarItem({
  active,
  icon,
  trailing,
  children,
  ...props
}: ComponentProps<"button"> & { active?: boolean; icon: ReactNode; trailing?: ReactNode }) {
  return (
    <button type="button" data-active={active} aria-current={active ? "page" : undefined} className={sidebarMenuButton} {...props}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

export function SettingsSection({
  title,
  description,
  headerAction,
  children,
  className,
}: {
  title?: string;
  /** One line under the title saying what the section is for. */
  description?: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(title && "space-y-2.5", className)}>
      {title ? (
        <div className="flex min-h-7 flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 sm:px-4">
          <div className="min-w-0 flex-1">
            <h2 className="flex min-h-7 items-center gap-2 text-base font-semibold text-foreground">{title}</h2>
            {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
          </div>
          {headerAction ? <div className="flex min-h-7 min-w-7 items-center justify-end">{headerAction}</div> : null}
        </div>
      ) : null}
      <SettingsGroup>{children}</SettingsGroup>
    </section>
  );
}

export function SettingsGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="settings-group"
      {...props}
      className={cn(
        "relative overflow-visible rounded-xl border border-border/60 bg-card/40 text-foreground shadow-xs/5",
        "*:not-first:border-t *:not-first:border-border/50 [&>[data-slot=settings-row]]:rounded-none",
        className,
      )}
    />
  );
}

export function SettingsRow({
  title,
  description,
  control,
  icon,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="settings-row"
      className={cn("group/settings-row @container/settings-row rounded-xl px-3 sm:px-4", children ? "pt-3 pb-3" : "py-3", className)}
    >
      <div className="flex flex-col gap-3 @min-[26rem]/settings-row:grid @min-[26rem]/settings-row:grid-cols-[minmax(0,1fr)_auto] @min-[26rem]/settings-row:items-center @min-[26rem]/settings-row:gap-8">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {icon ? <div className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</div> : null}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex min-h-5 min-w-0 items-center gap-1.5">
              <h3 className="min-w-0 text-sm font-medium text-foreground">{title}</h3>
            </div>
            {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
          </div>
        </div>
        {control ? <div className="flex w-full items-center gap-2 @min-[26rem]/settings-row:w-auto">{control}</div> : null}
      </div>
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-3 sm:px-4">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold text-foreground">{title}</h1>
        {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export const fmtDuration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const fmtWhen = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
};

export const fileUrl = (path: string) => `t3annotate://file/${encodeURIComponent(path)}`;

export const hotkeyLabel = (accelerator: string) =>
  accelerator
    .split("+")
    .map((k) => (k === "Control" || k === "CommandOrControl" ? "Ctrl" : k === "Super" ? "Win" : k));
