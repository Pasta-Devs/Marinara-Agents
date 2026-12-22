import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link2, Plus } from "lucide-react";
import { type LtmLink } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Select } from "../../../components/ui/Select";
import { SearchPicker, type PickerItem } from "../picker";
import { Button, RemovableChip, inputClass } from "../shared-controls";
import { useLtmTranslation } from "../localization";
import { parseKeywordInput } from "./keyword-input";

/** Every relation a person can pick; `extracted_from` is the engine's own record of the source. */
export const editableRelations: LtmLink["relation"][] = [
  "involves",
  "occurred_in",
  "triggered_by",
  "caused_by",
  "evidenced_by",
  "affects_character",
  "affects_relationship",
  "blocks",
  "resolved_in",
  "planted_in",
  "paid_off_in",
];

export function KeywordListEditor({
  keywords,
  onAdd,
  onRemove,
  onBlur,
}: {
  keywords: readonly string[];
  onAdd: (keywords: string[]) => void;
  onRemove: (keyword: string) => void;
  onBlur?: () => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const errorId = useId();
  const [input, setInput] = useState("");
  const [error, setError] = useState<{ input: string; message: string } | null>(null);
  const visibleError = error && error.input === input ? error.message : null;
  const add = () => {
    const parsed = parseKeywordInput(input, keywords);
    if ("error" in parsed) {
      setError({
        input,
        message: localizeUi(
          parsed.error === "tooLong"
            ? "ui.longTermMemory.memoryvault.manualKeywordTooLong"
            : "ui.longTermMemory.reviewqueue.keywordLimit",
        ),
      });
      return;
    }
    setError(null);
    setInput("");
    if (parsed.add.length) onAdd(parsed.add);
    onBlur?.();
  };
  return (
    <section data-ltm-review-keywords className="space-y-2">
      <h4 className="text-xs font-medium">{localizeUi("ui.longTermMemory.memoryvault.keywords")}</h4>
      <div className="flex flex-wrap gap-1.5">
        {keywords.map((keyword) => (
          <RemovableChip
            key={keyword}
            data-ltm-review-keyword={keyword}
            label={keyword}
            onRemove={() => {
              onRemove(keyword);
              onBlur?.();
            }}
          >
            {keyword}
          </RemovableChip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          className={`${inputClass} min-w-0 flex-1 basis-[min(100%,10rem)]`}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
          placeholder={localizeUi("ui.longTermMemory.memoryvault.addKeyword")}
          aria-label={localizeUi("ui.longTermMemory.memoryvault.addKeyword")}
          aria-invalid={visibleError ? true : undefined}
          aria-describedby={visibleError ? errorId : undefined}
          data-ltm-keyword-input
        />
        <Button disabled={!input.trim()} onClick={add} data-ltm-keyword-add>
          <Plus aria-hidden="true" size="0.75rem" />
          {localizeUi("ui.longTermMemory.tokeneditor.add")}
        </Button>
      </div>
      {visibleError ? (
        <p id={errorId} role="alert" data-ltm-keyword-error className="text-xs text-[var(--destructive)]">
          {visibleError}
        </p>
      ) : null}
    </section>
  );
}

function RelationSelect({
  id,
  value,
  onChange,
  relationLabel,
}: {
  id?: string;
  value: LtmLink["relation"];
  onChange: (relation: LtmLink["relation"]) => void;
  relationLabel: (relation: string) => string;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const options = editableRelations.includes(value) ? editableRelations : [value, ...editableRelations];
  return (
    <Select
      id={id}
      label={localizeUi("ui.longTermMemory.memorysettings.relationship")}
      className={inputClass}
      value={value}
      onChange={(next) => onChange(next as LtmLink["relation"])}
      options={options.map((relation) => ({ value: relation, label: relationLabel(relation) }))}
    />
  );
}

function memoryPicker(
  targets: readonly PickerItem[],
  onSelect: (id: string) => void,
  localizeUi: ReturnType<typeof useLtmTranslation>["t"],
) {
  return (
    <SearchPicker
      testId="review-link"
      items={targets as PickerItem[]}
      placeholder={localizeUi("ui.longTermMemory.memoryvault.searchMemoryToLink")}
      emptyLabel={localizeUi("ui.longTermMemory.memoryvault.noMatchingMemories")}
      clearLabel={localizeUi("ui.longTermMemory.memoryvault.clearTargetSearch")}
      onSelect={(item) => onSelect(item.id)}
    />
  );
}

/** A new memory's links: take one away, or add one by picking a saved memory and a relation. */
export function LinkListEditor({
  links,
  linkLabel,
  relationLabel,
  targets,
  onAdd,
  onRemove,
  onBlur,
}: {
  links: readonly LtmLink[];
  linkLabel: (link: LtmLink) => string;
  relationLabel: (relation: string) => string;
  targets: readonly PickerItem[];
  onAdd: (link: LtmLink) => void;
  onRemove: (index: number) => void;
  onBlur?: () => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const relationId = useId();
  const section = useRef<HTMLElement>(null);
  // Several link editors can be open at once, so focus is only ever looked up inside this one.
  const [target, setTarget] = useState<string | null>(null);
  const [relation, setRelation] = useState<LtmLink["relation"]>("involves");
  // The draft schema's limit; one more would only fail when the suggestion is added.
  const full = links.length >= 250;
  const linkedIds = new Set(links.map((link) => link.target));
  const available = targets.filter((item) => !linkedIds.has(item.id));
  const targetLabel = target ? (targets.find((item) => item.id === target)?.label ?? target) : "";
  return (
    <section ref={section} data-ltm-review-links className="space-y-2">
      <h4 className="text-xs font-medium">{localizeUi("ui.longTermMemory.memoryvault.linkedMemories")}</h4>
      <div className="flex flex-wrap gap-1.5">
        {links.map((link, index) =>
          link.relation === "extracted_from" ? (
            <span
              key={`${link.relation}-${link.target}-${link.aspect ?? ""}`}
              data-ltm-review-link-fixed
              className="text-xs"
            >
              {linkLabel(link)}
            </span>
          ) : (
            <RemovableChip
              key={`${link.relation}-${link.target}-${link.aspect ?? ""}`}
              data-ltm-review-link={`${link.relation}:${link.target}`}
              label={linkLabel(link)}
              onRemove={() => {
                onRemove(index);
                onBlur?.();
              }}
            >
              {linkLabel(link)}
            </RemovableChip>
          ),
        )}
      </div>
      <div className="space-y-2">
        {target ? (
          <RemovableChip
            label={targetLabel}
            removeLabel={localizeUi("ui.longTermMemory.memoryvault.clearLinkTarget")}
            onRemove={() => {
              flushSync(() => setTarget(null));
              section.current?.querySelector<HTMLInputElement>('[data-ltm-picker-search="review-link"]')?.focus();
            }}
          >
            {targetLabel}
          </RemovableChip>
        ) : (
          memoryPicker(
            available,
            (id) => {
              flushSync(() => setTarget(id));
              document.getElementById(relationId)?.focus();
            },
            localizeUi,
          )
        )}
        <RelationSelect id={relationId} value={relation} onChange={setRelation} relationLabel={relationLabel} />
        <Button
          data-ltm-review-link-add
          disabled={!target || full}
          onClick={() => {
            if (!target || full) return;
            onAdd({ target, relation });
            setTarget(null);
            onBlur?.();
          }}
        >
          <Link2 aria-hidden="true" size="1rem" className="shrink-0" />
          {localizeUi("ui.longTermMemory.memoryvault.link")}
        </Button>
        {full ? (
          <p role="status" className="text-xs text-[var(--muted-foreground)]">
            {localizeUi("ui.longTermMemory.reviewqueue.linkLimit")}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** A suggested link on its own: change what it is called and which memory it points at. */
export function LinkTargetEditor({
  link,
  linkLabel,
  relationLabel,
  targets,
  onChange,
  onBlur,
}: {
  link: LtmLink;
  linkLabel: (link: LtmLink) => string;
  relationLabel: (relation: string) => string;
  targets: readonly PickerItem[];
  onChange: (link: LtmLink) => void;
  onBlur?: () => void;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const [picking, setPicking] = useState(false);
  const section = useRef<HTMLElement>(null);
  return (
    <section ref={section} data-ltm-review-link-editor className="space-y-2">
      <RelationSelect
        value={link.relation}
        onChange={(relation) => {
          onChange({ ...link, relation });
          onBlur?.();
        }}
        relationLabel={relationLabel}
      />
      {picking ? (
        memoryPicker(
          targets.filter((item) => item.id !== link.target),
          (id) => {
            onChange({ ...link, target: id });
            flushSync(() => setPicking(false));
            section.current?.querySelector<HTMLButtonElement>("[data-ltm-review-link-change]")?.focus();
            onBlur?.();
          },
          localizeUi,
        )
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span data-ltm-review-link-target className="text-xs">
            {linkLabel(link)}
          </span>
          <Button
            data-ltm-review-link-change
            onClick={() => {
              flushSync(() => setPicking(true));
              section.current?.querySelector<HTMLInputElement>('[data-ltm-picker-search="review-link"]')?.focus();
            }}
          >
            {localizeUi("ui.longTermMemory.reviewqueue.changeLinkTarget")}
          </Button>
        </div>
      )}
    </section>
  );
}
