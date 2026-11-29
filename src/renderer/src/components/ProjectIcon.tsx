// A T3 project's icon, decided the way T3 Code's ProjectFavicon does
// (apps/web/src/components/ProjectFavicon.tsx, MIT): the icon chosen in T3 (lucide,
// monogram or emoji), else the project's favicon file, else a monogram from its name.
import { FolderCodeIcon } from "lucide-react";
import { createElement, lazy, Suspense, useState } from "react";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { projectIconColorClassName, type ProjectIconColor } from "~/lib/projectIconColors";
import { deriveProjectIdentity } from "~/lib/projectIdentity";
import { cn } from "~/lib/utils";
import type { ThreadOption } from "../../../shared/types";

// All lucide icons load as one chunk, only once a project uses a lucide icon.
const LucideProjectIcon = lazy(() =>
  import("~/lib/lucideIconByName").then(({ lucideIconByName }) => ({
    default: function LucideProjectIcon(props: { name: string; className: string }) {
      return createElement(lucideIconByName(props.name) ?? FolderCodeIcon, { className: props.className });
    },
  })),
);

const fileUrl = (path: string) => `t3annotate://file/${encodeURIComponent(path)}`;

export function ProjectIcon({
  thread,
  className,
}: {
  thread: Pick<ThreadOption, "projectTitle" | "projectIcon" | "projectFavicon">;
  className?: string;
}) {
  const icon = thread.projectIcon;
  const [imageFailed, setImageFailed] = useState(false);

  if (icon?.kind === "monogram") {
    return <ProjectMonogram text={icon.text} color={icon.color as ProjectIconColor} className={cn("size-3.5", className)} />;
  }
  if (icon?.kind === "emoji") {
    return (
      <span aria-hidden className={cn("inline-flex size-3.5 shrink-0 items-center justify-center text-[11px] leading-none", className)}>
        {icon.emoji}
      </span>
    );
  }
  if (icon?.kind === "lucide") {
    const color = projectIconColorClassName(icon.color as ProjectIconColor);
    return (
      <span aria-hidden className={cn("inline-flex size-3.5 shrink-0 items-center justify-center", color, className)}>
        <Suspense fallback={<FolderCodeIcon className="size-full" />}>
          <LucideProjectIcon name={icon.name} className={cn("size-full", color)} />
        </Suspense>
      </span>
    );
  }
  if (thread.projectFavicon && !imageFailed) {
    return (
      <img
        src={fileUrl(thread.projectFavicon)}
        alt=""
        draggable={false}
        onError={() => setImageFailed(true)}
        className={cn("size-3.5 shrink-0 rounded-[25%] object-contain", className)}
      />
    );
  }
  const identity = deriveProjectIdentity(thread.projectTitle);
  return <ProjectMonogram text={identity.monogram} color={identity.color} className={cn("size-3.5", className)} />;
}
