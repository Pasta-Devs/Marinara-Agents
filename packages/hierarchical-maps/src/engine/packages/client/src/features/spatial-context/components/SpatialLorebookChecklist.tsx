import { BookOpen } from "lucide-react";
import type { Lorebook } from "@marinara-engine/shared";

interface SpatialLorebookChecklistProps {
  lorebooks: Lorebook[];
  selectedIds: string[];
  disabled: boolean;
  onChange: (lorebookIds: string[]) => void;
}

/** The lorebooks an AI request may read. Leaves out what the chat cannot use anyway. */
export function eligibleSpatialLorebooks(lorebooks: Lorebook[], excludedLorebookIds: string[]): Lorebook[] {
  const excluded = new Set(excludedLorebookIds);
  return lorebooks
    .filter((lorebook) => lorebook.enabled !== false && !excluded.has(lorebook.id))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function SpatialLorebookChecklist({
  lorebooks,
  selectedIds,
  disabled,
  onChange,
}: SpatialLorebookChecklistProps) {
  return (
    <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
      {lorebooks.map((lorebook) => {
        const checked = selectedIds.includes(lorebook.id);
        return (
          <label
            key={lorebook.id}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs hover:bg-[var(--marinara-chat-chrome-highlight-bg)]"
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={() =>
                onChange(checked ? selectedIds.filter((id) => id !== lorebook.id) : [...selectedIds, lorebook.id])
              }
            />
            <BookOpen size="0.75rem" className="shrink-0 text-[var(--marinara-editor-muted)]" />
            <span className="min-w-0 flex-1 truncate">{lorebook.name}</span>
          </label>
        );
      })}
    </div>
  );
}
