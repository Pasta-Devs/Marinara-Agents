import { memo, type RefObject } from "react";
import { Archive, ArchiveRestore, Globe, Trash2 } from "lucide-react";
import type { LtmNote } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Checkbox } from "../../../components/ui/Checkbox";
import { Button, Chip, ClickSurface, IconButton, openRowStyle } from "../shared-controls";
import { labelKeys, localizedLabel } from "../display-labels";
import { useLtmTranslation } from "../localization";
import { hasExplicitScope, rowPlaceText, type RowPlace } from "./vault-shared";

type NoteActionEvent = { preventDefault: () => void; stopPropagation: () => void };

/** The Vault's row handlers. Rows read them through a ref, so a new handler does not re-render every row. */
export type VaultRowActions = {
  openNote: (note: LtmNote) => void;
  toggleChecked: (noteId: string) => void;
  runNoteAction: (event: NoteActionEvent, note: LtmNote, action: "archive" | "restore" | "delete") => void;
  /** Narrow this chat's list to the memories one of its other branches added. */
  filterByBranch: (chatId: string) => void;
};

type VaultRowProps = {
  note: LtmNote;
  label: string;
  previewLabel?: string;
  previewText?: string;
  originLabel?: string;
  /**
   * "From branch …": this chat recalls the memory from another branch of its conversation. The text is the visible
   * label, the label the accessible name (it says what the button does), and the button narrows the list to that
   * branch. Plain strings, so `sameRow` compares them by value. Absent while a branch is already shown.
   */
  fromBranchChatId?: string;
  fromBranchText?: string;
  fromBranchLabel?: string;
  /** Where the memory is available; the row compares the entries by value, so a new array does not re-render it. */
  places?: readonly RowPlace[];
  /** The short age ("2 hr. ago"), already worded; empty when the note has no usable timestamp. */
  updatedText?: string;
  /** The tooltip for the age: "Updated" and the full date and time. */
  updatedTitle?: string;
  /** Who the memory is about, already worded ("About Rika"). */
  subjectText?: string;
  /** False where every row of the list or group has the same status, so a chip on each says nothing. */
  showStatus: boolean;
  selected: boolean;
  selectMode: boolean;
  checked: boolean;
  busy: boolean;
  actions: RefObject<VaultRowActions | null>;
};

/**
 * One memory in the Vault navigator. It takes only the note and plain values, so a search keystroke
 * re-renders just the rows whose preview, selection or state changed.
 */
export const VaultRow = memo(function VaultRow({
  note,
  label,
  previewLabel,
  previewText,
  originLabel,
  fromBranchChatId,
  fromBranchText,
  fromBranchLabel,
  places,
  updatedText,
  updatedTitle,
  subjectText,
  showStatus,
  selected,
  selectMode,
  checked,
  busy,
  actions,
}: VaultRowProps) {
  const { t: localizeUi } = useLtmTranslation();
  // No explicit place: the one place chip says "Available everywhere" and carries a globe.
  const everywhere = note.type !== "source" && !hasExplicitScope(note.scope);
  const statusShown = showStatus && note.status !== "active";
  const hasChips = statusShown || Boolean(originLabel) || Boolean(places?.length);
  return (
    <ClickSurface
      data-ltm-note-id={note.id}
      data-ltm-note-type={note.type}
      data-ltm-note-source={note.type === "source" || undefined}
      data-ltm-row-selected={selected || undefined}
      data-ltm-row-reveal
      className="group relative border-b border-[var(--border)]/70 p-2"
      style={openRowStyle(selected)}
    >
      <div className="flex min-w-0 gap-2">
        {selectMode && note.type !== "source" ? (
          <label className="flex min-h-11 min-w-11 items-center justify-center">
            <Checkbox
              className="shrink-0"
              checked={checked}
              onChange={() => actions.current?.toggleChecked(note.id)}
              aria-label={localizeUi("ui.longTermMemory.memoryvault.selectValue1", {
                value1: label,
              })}
            />
          </label>
        ) : null}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            aria-current={selected ? "true" : undefined}
            onClick={() => actions.current?.openNote(note)}
            className="min-h-11 w-full min-w-0 overflow-hidden rounded-md px-2 py-1 text-left hover:bg-[var(--accent)]"
          >
            <span
              data-ltm-row-title
              title={label}
              className={`line-clamp-2 break-words text-sm ${selected ? "font-bold" : "font-medium"}`}
            >
              {label}
            </span>
            {previewText !== undefined || updatedText ? (
              // One line under the name: what it says, cut short, and how old it is.
              <span className="flex min-w-0 gap-2 text-xs leading-5 text-[var(--muted-foreground)]">
                {previewText !== undefined ? (
                  <span data-ltm-row-preview className="min-w-0 flex-1 truncate">
                    {previewLabel ? (
                      <>
                        <span className="font-medium text-[var(--foreground)]">{previewLabel}:</span>{" "}
                      </>
                    ) : null}
                    {previewText}
                  </span>
                ) : null}
                {updatedText ? (
                  <span data-ltm-row-updated title={updatedTitle} className="ml-auto shrink-0">
                    {updatedText}
                  </span>
                ) : null}
              </span>
            ) : null}
            {hasChips ? (
              // One line: place pills shrink and cut with "…", the full name stays in the title and the text.
              <span data-ltm-row-chips className="mt-1 flex min-w-0 gap-1 overflow-hidden text-xs">
                {/* The type is the heading the row sits under. An active memory is the normal case, so only the other states earn a chip. */}
                {statusShown ? (
                  <Chip className="shrink-0">{localizedLabel(note.status, localizeUi, labelKeys.status)}</Chip>
                ) : null}
                {originLabel ? <Chip className="shrink-0">{originLabel}</Chip> : null}
                {places?.slice(0, maxPlacePills).map((place, index) =>
                  place.chat ? (
                    <Chip
                      key={index}
                      tone="muted"
                      data-ltm-row-place
                      title={rowPlaceText(place)}
                      className="grid min-w-0"
                      style={sharedLine}
                    >
                      <span data-ltm-row-place-chat className="truncate">
                        {place.chat}
                      </span>
                      <span>{"\u00a0-\u00a0"}</span>
                      <span data-ltm-row-place-branch className="truncate">
                        {place.label}
                      </span>
                    </Chip>
                  ) : (
                    <Chip
                      key={index}
                      tone="muted"
                      data-ltm-row-place
                      title={place.label}
                      className="flex min-w-0 items-center gap-1"
                    >
                      {everywhere ? <Globe aria-hidden="true" size="0.75rem" className="shrink-0" /> : null}
                      <span className="truncate">{place.label}</span>
                    </Chip>
                  ),
                )}
                {places && places.length > maxPlacePills ? (
                  <Chip
                    tone="muted"
                    data-ltm-row-place
                    className="shrink-0"
                    title={places.slice(maxPlacePills).map(rowPlaceText).join(", ")}
                  >
                    +{places.length - maxPlacePills}
                    <span className="sr-only"> ({places.slice(maxPlacePills).map(rowPlaceText).join(", ")})</span>
                  </Chip>
                ) : null}
              </span>
            ) : null}
            {subjectText ? (
              <span data-ltm-row-subject className="mt-1 block truncate text-xs text-[var(--muted-foreground)]">
                {subjectText}
              </span>
            ) : null}
          </button>
          {/* A button of its own: it cannot sit inside the open button above, and it must not open the memory. */}
          {fromBranchChatId && fromBranchText ? (
            <Button
              data-ltm-row-from-branch={fromBranchChatId}
              aria-label={fromBranchLabel}
              title={fromBranchLabel}
              className="mt-1 max-w-full justify-start text-xs"
              onClick={() => actions.current?.filterByBranch(fromBranchChatId)}
            >
              <span className="truncate">{fromBranchText}</span>
            </Button>
          ) : null}
        </div>
        {note.type !== "source" && !selectMode ? (
          <div
            data-ltm-note-actions
            data-ltm-row-hover-actions
            className="flex shrink-0 items-start gap-1 text-[var(--muted-foreground)]"
          >
            {note.status === "archived" ? (
              <IconButton
                icon={ArchiveRestore}
                label={localizeUi("ui.longTermMemory.memoryvault.restoreValue1", { value1: label })}
                aria-disabled={busy || undefined}
                onClick={(event) => actions.current?.runNoteAction(event, note, "restore")}
              />
            ) : (
              <IconButton
                icon={Archive}
                label={localizeUi("ui.longTermMemory.memoryvault.archiveValue1", { value1: label })}
                aria-disabled={busy || undefined}
                onClick={(event) => actions.current?.runNoteAction(event, note, "archive")}
              />
            )}
            <IconButton
              icon={Trash2}
              label={localizeUi("ui.longTermMemory.memoryvault.deleteValue1", { value1: label })}
              destructive
              aria-disabled={busy || undefined}
              onClick={(event) => actions.current?.runNoteAction(event, note, "delete")}
            />
          </div>
        ) : null}
      </div>
    </ClickSurface>
  );
}, sameRow);

const maxPlacePills = 2;

/**
 * A branch pill shares its line: grid gives the free space to both names equally and stops a short one at its own
 * width, so the other name takes what is left. Only when both are long are both cut, each at about half.
 */
const sharedLine = { gridTemplateColumns: "minmax(0, max-content) auto minmax(0, max-content)" };

/** Props compare by value (`updatedText` and `updatedTitle` included), except `places`, which is rebuilt on every render of the list. */
function sameRow(previous: VaultRowProps, next: VaultRowProps) {
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]) as Set<keyof VaultRowProps>;
  for (const key of keys) {
    if (key === "places") continue;
    if (!Object.is(previous[key], next[key])) return false;
  }
  return (
    previous.places?.length === next.places?.length &&
    (previous.places ?? []).every(
      (place, index) => place.label === next.places?.[index]?.label && place.chat === next.places?.[index]?.chat,
    )
  );
}
