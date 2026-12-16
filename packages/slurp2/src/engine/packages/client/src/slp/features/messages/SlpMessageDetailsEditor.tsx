import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { SlpMessageDetailsPatch } from "../../../../../shared/src/slp/slp-message-details.js";
import { useSetSlurpMessageDetails } from "./slp-messages-hooks";
import type { SlurpFanRelationship } from "./slp-messages-contract";
import { slpMessageDetailFields, type SlpDetailFieldSpec } from "./slp-message-details-text";

type Editor = {
  fields: Record<string, SlpDetailFieldSpec>;
  save: (patch: SlpMessageDetailsPatch) => Promise<unknown>;
  pending: boolean;
};
const DetailsContext = createContext<Editor | null>(null);

export function SlpMessageDetailsEditor({
  relationship,
  threadId,
  personaId,
  enabled,
  children,
}: {
  relationship: SlurpFanRelationship;
  threadId: string | null;
  personaId: string | null;
  enabled: boolean;
  children: ReactNode;
}) {
  const mutation = useSetSlurpMessageDetails(threadId, personaId);
  const { t } = useTranslation();
  const fields = slpMessageDetailFields(relationship);
  return (
    <DetailsContext.Provider
      value={enabled ? { fields, save: (patch) => mutation.mutateAsync(patch), pending: mutation.isPending } : null}
    >
      <div className="mx-2 mt-1 flex min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl bg-[var(--slurp-surface-raised)] text-xs shadow-[var(--slurp-highlight)]">
        {children}
        {mutation.isError && (
          <p role="alert" className="px-3 pb-3 text-xs text-[var(--destructive)]">
            {t("ui.slurp.messages.detailsSaveError")}
          </p>
        )}
      </div>
    </DetailsContext.Provider>
  );
}

/** Whether the field with this id is being edited. The id, never the shown label, finds it. */
export function useSlpDetailEditing(field: string | undefined) {
  const editor = useContext(DetailsContext);
  return Boolean(field && editor?.fields[field]);
}

/** The field's control while editing, `children` otherwise. `field` is its id; `label` is what is shown and read out. */
export function SlpEditableDetail({ field, label, children }: { field?: string; label: string; children: ReactNode }) {
  const editor = useContext(DetailsContext);
  const spec = field ? editor?.fields[field] : undefined;
  if (!editor || !field || !spec) return <>{children}</>;
  return <DetailControl key={`${field}:${spec.value}`} id={field} label={label} field={spec} editor={editor} />;
}

function DetailControl({
  id,
  label,
  field,
  editor,
}: {
  id: string;
  label: string;
  field: SlpDetailFieldSpec;
  editor: Editor;
}) {
  const [value, setValue] = useState(field.value);
  const submitted = useRef(field.value);
  const save = () => {
    if (value !== submitted.current) {
      submitted.current = value;
      void editor.save(field.patch(value)).catch(() => {
        submitted.current = field.value;
      });
    }
  };
  const style = {
    accentColor: "var(--noodle-accent)",
    maxWidth: "100%",
    color: "var(--foreground)",
    backgroundColor: "var(--slurp-surface-raised)",
  };
  if (field.text)
    return (
      <input
        type="text"
        name={id}
        autoComplete="off"
        style={{ fontSize: 16 }}
        aria-label={label}
        value={value}
        maxLength={field.maxLength ?? 500}
        disabled={editor.pending}
        onChange={(event) => setValue(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className="min-h-11 w-full rounded-lg border border-[var(--noodle-divider)] bg-[var(--slurp-surface-raised)] text-xs"
      />
    );
  if (field.options)
    return (
      <select
        aria-label={label}
        name={id}
        disabled={editor.pending}
        multiple={field.multiple}
        value={field.multiple ? String(value).split(",") : value}
        onChange={(event) =>
          void editor
            .save(
              field.patch(
                field.multiple
                  ? Array.from(event.target.selectedOptions)
                      .map((option) => option.value)
                      .join(",")
                  : event.target.value,
              ),
            )
            .catch(() => {})
        }
        className="min-h-11 w-full rounded-lg border border-[var(--noodle-divider)] bg-[var(--slurp-surface-raised)] text-xs"
        style={style}
      >
        {field.options.map((option) => (
          <option
            key={option}
            value={option}
            disabled={
              field.multiple &&
              String(value).split(",").filter(Boolean).length >= 4 &&
              !String(value).split(",").includes(option)
            }
          >
            {option.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    );
  return (
    <span className="flex w-full items-center gap-2">
      <input
        type="range"
        aria-label={label}
        min={field.min}
        max={field.max}
        step={field.step ?? 1}
        value={value}
        disabled={editor.pending}
        onChange={(event) => setValue(Number(event.target.value))}
        onPointerUp={save}
        onKeyUp={save}
        onBlur={save}
        className="min-h-11 min-w-0 flex-1"
        style={style}
      />
      <output className="text-xs font-bold tabular-nums">{value}</output>
    </span>
  );
}
