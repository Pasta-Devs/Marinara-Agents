import { useId, type ReactNode } from "react";
import {
  type LtmDraftMutation,
  type LtmImportance,
  type LtmLink,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import {
  getLtmActiveKeywords,
  getLtmKeywordIntent,
  removeLtmKeyword,
  setLtmManualKeywords,
} from "../../../../../shared/src/features/agents/long-term-memory/keywords.js";
import { humanizeLabel, labelKeys, localizedLabel } from "../display-labels";
import type { PickerItem } from "../picker";
import { InfoPopover, inputClass } from "../shared-controls";
import { Select } from "../../../components/ui/Select";
import { KeywordListEditor, LinkListEditor, LinkTargetEditor } from "./ListEditors";
import { selectLtmPluralForm, useLtmTranslation } from "../localization";
import { MAX_APPEND_TEXT_LENGTH, MAX_SECTION_TEXT_LENGTH } from "./review-state";

const NEAR_TEXT_LIMIT_THRESHOLD = 500;

export const importanceOptions: LtmImportance[] = ["critical", "major", "moderate", "minor"];

function remainingCharacters(value: string, limit: number) {
  return limit - value.length;
}

function boundedTrim(value: string, max: number) {
  return value.trim().slice(0, max);
}

// The review draft saves 250 ms after each change, so a pick needs no save on blur as the text fields have.
function ImportanceField({
  value,
  onChange,
}: {
  value: LtmImportance | undefined;
  onChange: (value: LtmImportance | undefined) => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  return (
    <div className="space-y-1 text-xs font-medium text-[var(--muted-foreground)]">
      <span className="flex items-center gap-1 font-semibold text-[var(--foreground)]">
        {localizeUi("ui.longTermMemory.memoryvault.importance")}
        <InfoPopover
          label={localizeUi("ui.longTermMemory.memoryvault.importance")}
          content={localizeUi(
            "ui.longTermMemory.memoryvault.durabilityAndConsequenceCategoryCriticalMajorModerateOrMinor",
          )}
        />
      </span>
      <Select<LtmImportance | "">
        label={localizeUi("ui.longTermMemory.memoryvault.importance")}
        className={inputClass}
        value={value ?? ""}
        onChange={(importance) => onChange(importance || undefined)}
        options={[
          { value: "", label: localizeUi("ui.longTermMemory.importancefield.notSpecified") },
          ...importanceOptions.map((importance) => ({
            value: importance,
            label: localizedLabel(importance, localizeUi, labelKeys.importance),
          })),
        ]}
      />
    </div>
  );
}

/** The suggestions the Review page can edit; a title, status or subjects change is added or discarded as it is. */
export function isEditableMutation(mutation: LtmDraftMutation) {
  return (
    mutation.kind === "create_note" ||
    mutation.kind === "append_section" ||
    mutation.kind === "update_section" ||
    mutation.kind === "add_link"
  );
}

export function MutationEditor({
  mutation,
  canEditTitle,
  linkTargets,
  linkLabel,
  relationLabel,
  onChange,
  onBlur,
}: {
  mutation: LtmDraftMutation;
  canEditTitle: boolean;
  /** Saved memories a link can point at. */
  linkTargets: readonly PickerItem[];
  linkLabel: (link: LtmLink) => string;
  relationLabel: (relation: string) => string;
  onChange: (mutation: LtmDraftMutation) => void;
  onBlur?: () => void;
}) {
  const { t: localizeUi, locale } = useLtmTranslation();
  const counterId = useId();
  const renderCounter = (id: string, value: string, limit: number) => {
    const count = Math.max(0, remainingCharacters(value, limit));
    const key =
      selectLtmPluralForm(locale, count) === "one"
        ? "ui.longTermMemory.reviewqueue.charactersRemainingOne"
        : "ui.longTermMemory.reviewqueue.charactersRemainingOther";
    return (
      <>
        <span
          id={id}
          data-ltm-character-counter
          className={`block text-right text-[0.6875rem] font-normal ${
            count <= NEAR_TEXT_LIMIT_THRESHOLD ? "" : "text-[var(--muted-foreground)]"
          }`}
        >
          {localizeUi(key, { count })}
        </span>
        {count <= NEAR_TEXT_LIMIT_THRESHOLD ? (
          <span aria-live="polite" className="sr-only">
            {localizeUi(key, { count })}
          </span>
        ) : null}
      </>
    );
  };
  // The counter and the error sit outside the label, so the field's name stays its label; both
  // describe the field, and an invalid field names its own error.
  const renderTextField = (
    key: string,
    label: ReactNode,
    value: string,
    limit: number,
    setValue: (text: string) => void,
  ) => {
    const fieldId = `${counterId}-${key}`;
    const error =
      value.length > limit
        ? localizeUi("ui.longTermMemory.reviewqueue.textExceedsLimit", { limit })
        : value.trim()
          ? null
          : localizeUi("ui.longTermMemory.reviewqueue.sectionTextCannotBeEmpty");
    return (
      <div className="space-y-1 text-xs font-medium text-[var(--muted-foreground)]">
        <label className="block space-y-1">
          <span className="font-semibold text-[var(--foreground)]">{label}</span>
          <textarea
            className={`${inputClass} min-h-24 py-2`}
            maxLength={limit}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${fieldId}-error ${fieldId}` : fieldId}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onBlur={(event) => {
              setValue(event.target.value.trim());
              onBlur?.();
            }}
          />
        </label>
        {renderCounter(fieldId, value, limit)}
        {error ? (
          <p id={`${fieldId}-error`} role="alert" className="font-normal text-[var(--destructive)]">
            {error}
          </p>
        ) : null}
      </div>
    );
  };
  if (mutation.kind === "create_note") {
    // A suggestion from before 1.6.16 has no manual list: extraction chose its keywords (#2604).
    const keywordNote = { ...mutation.note, manualKeywords: mutation.note.manualKeywords ?? [] };
    return (
      <div data-ltm-mutation-editor className="space-y-3 pt-3">
        {canEditTitle ? (
          <label className="block space-y-1 text-xs font-medium text-[var(--muted-foreground)]">
            <span className="font-semibold text-[var(--foreground)]">
              {localizeUi("ui.longTermMemory.mutationeditor.memoryTitle")}
            </span>
            <input
              className={inputClass}
              maxLength={240}
              value={mutation.note.title ?? ""}
              onChange={(event) =>
                onChange({
                  ...mutation,
                  note: {
                    ...mutation.note,
                    title: event.target.value.slice(0, 240) || undefined,
                  },
                })
              }
              onBlur={(event) => {
                onChange({
                  ...mutation,
                  note: {
                    ...mutation.note,
                    title: boundedTrim(event.target.value, 240) || undefined,
                  },
                });
                onBlur?.();
              }}
            />
          </label>
        ) : null}
        {Object.entries(mutation.note.sections).map(([sectionKey, section]) => (
          <div key={sectionKey} data-ltm-review-field-grid className="grid gap-2">
            {renderTextField(sectionKey, humanizeLabel(sectionKey), section.text, MAX_SECTION_TEXT_LENGTH, (text) =>
              onChange({
                ...mutation,
                note: {
                  ...mutation.note,
                  sections: { ...mutation.note.sections, [sectionKey]: { ...section, text } },
                },
              }),
            )}
            <ImportanceField
              value={section.importance}
              onChange={(importance) =>
                onChange({
                  ...mutation,
                  note: {
                    ...mutation.note,
                    sections: {
                      ...mutation.note.sections,
                      [sectionKey]: { ...section, importance },
                    },
                  },
                })
              }
            />
          </div>
        ))}
        <KeywordListEditor
          keywords={getLtmActiveKeywords(keywordNote)}
          onAdd={(values) =>
            onChange({
              ...mutation,
              note: {
                ...mutation.note,
                ...setLtmManualKeywords(keywordNote, [...getLtmKeywordIntent(keywordNote).manual, ...values]),
              },
            })
          }
          onRemove={(keyword) =>
            onChange({ ...mutation, note: { ...mutation.note, ...removeLtmKeyword(keywordNote, keyword) } })
          }
          onBlur={onBlur}
        />
        <LinkListEditor
          links={mutation.note.links}
          linkLabel={linkLabel}
          relationLabel={relationLabel}
          targets={linkTargets.filter((item) => item.id !== mutation.note.id)}
          onAdd={(link) =>
            onChange({
              ...mutation,
              note: {
                ...mutation.note,
                links: mutation.note.links.some(
                  (item) => item.target === link.target && item.relation === link.relation,
                )
                  ? mutation.note.links
                  : [...mutation.note.links, link],
              },
            })
          }
          onRemove={(index) =>
            onChange({
              ...mutation,
              note: { ...mutation.note, links: mutation.note.links.filter((_, i) => i !== index) },
            })
          }
          onBlur={onBlur}
        />
      </div>
    );
  }

  if (mutation.kind === "add_link") {
    return (
      <div data-ltm-mutation-editor className="pt-3">
        <LinkTargetEditor
          link={mutation.link}
          linkLabel={linkLabel}
          relationLabel={relationLabel}
          targets={linkTargets.filter((item) => item.id !== mutation.noteId)}
          onChange={(link) => onChange({ ...mutation, link })}
          onBlur={onBlur}
        />
      </div>
    );
  }

  if (mutation.kind === "append_section") {
    return (
      <div data-ltm-mutation-editor data-ltm-review-field-grid className="grid gap-2 pt-3">
        {renderTextField(
          "text",
          <>
            {humanizeLabel(mutation.sectionKey)} {localizeUi("ui.longTermMemory.mutationeditor.text")}
          </>,
          mutation.text,
          MAX_APPEND_TEXT_LENGTH,
          (text) => onChange({ ...mutation, text }),
        )}
        <ImportanceField value={mutation.importance} onChange={(importance) => onChange({ ...mutation, importance })} />
      </div>
    );
  }

  if (mutation.kind === "update_section") {
    return (
      <div data-ltm-mutation-editor data-ltm-review-field-grid className="grid gap-2 pt-3">
        {renderTextField(
          "text",
          <>
            {humanizeLabel(mutation.sectionKey)} {localizeUi("ui.longTermMemory.mutationeditor.text")}
          </>,
          mutation.section.text,
          MAX_SECTION_TEXT_LENGTH,
          (text) => onChange({ ...mutation, section: { ...mutation.section, text } }),
        )}
        <ImportanceField
          value={mutation.section.importance}
          onChange={(importance) =>
            onChange({
              ...mutation,
              section: { ...mutation.section, importance },
            })
          }
        />
      </div>
    );
  }

  return null;
}
