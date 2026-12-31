import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/** One named, foldable part of Memory info. Closed, its title carries one line of what is inside. */
export function InfoBox({
  id,
  title,
  summary,
  open,
  onOpenChange,
  children,
}: {
  id: string;
  title: string;
  summary?: ReactNode;
  open: boolean;
  /** Only the reader's own toggle, never the box following the width. */
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      data-ltm-info-box={id}
      className="shrink-0 overflow-hidden rounded-md border border-[var(--border)]"
      onToggle={(event) => {
        if (event.target === event.currentTarget && event.currentTarget.open !== open)
          onOpenChange(event.currentTarget.open);
      }}
    >
      <summary
        data-ltm-tab-focus
        data-ltm-band
        className="flex cursor-pointer list-none items-center gap-2 px-3 font-semibold [&::-webkit-details-marker]:hidden"
      >
        <ChevronRight aria-hidden="true" size="0.875rem" data-ltm-chevron className="shrink-0 transition-transform" />
        <span className="shrink-0">{title}</span>
        {!open && summary ? (
          <span
            data-ltm-info-summary
            className="ml-auto min-w-0 truncate text-xs font-normal text-[var(--muted-foreground)]"
          >
            {summary}
          </span>
        ) : null}
      </summary>
      <div className="space-y-3 border-t border-[var(--border)] p-3">{children}</div>
    </details>
  );
}
