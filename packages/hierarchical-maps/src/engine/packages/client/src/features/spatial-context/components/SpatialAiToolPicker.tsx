import { cn } from "../package-utils";

export type SpatialAiTool = "add" | "edit" | "lore";

const TOOLS: Array<{ value: SpatialAiTool; label: string }> = [
  { value: "add", label: "Add places" },
  { value: "edit", label: "Edit places" },
  { value: "lore", label: "Link lore" },
];

interface SpatialAiToolPickerProps {
  tool: SpatialAiTool;
  onChange: (tool: SpatialAiTool) => void;
}

/** Switches between the AI tools of a map that already has places. */
export function SpatialAiToolPicker({ tool, onChange }: SpatialAiToolPickerProps) {
  return (
    <div
      role="group"
      aria-label="AI tool"
      className="flex flex-wrap gap-1.5 border-b border-[var(--marinara-editor-divider)] px-4 py-2.5"
    >
      {TOOLS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={tool === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors duration-200",
            tool === option.value
              ? "border-[var(--marinara-chat-chrome-button-border-active)] bg-[var(--marinara-chat-chrome-highlight-bg)] text-[var(--marinara-chat-chrome-button-text-active)]"
              : "border-[var(--marinara-chat-chrome-panel-border)] bg-[var(--marinara-chat-chrome-panel-bg)] text-[var(--marinara-editor-muted)]",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
