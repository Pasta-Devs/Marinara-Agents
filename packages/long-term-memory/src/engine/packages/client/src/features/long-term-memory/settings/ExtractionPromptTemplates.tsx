import { useEffect, useId, useRef, useState } from "react";
import { DEFAULT_LTM_EXTRACTION_PROMPTS_BY_MODE } from "../../../../../shared/src/features/agents/long-term-memory/constants.js";
import type { LtmMode } from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { Plus, Trash2 } from "lucide-react";
import { Select } from "../../../components/ui/Select";
import { Button, inputClass, lockedActionProps } from "../shared-controls";
import { useLtmTranslation } from "../localization";
import { promptModeLabelKeys } from "./settings-entries";
import { activeTemplate, promptModes, type ExtractionForm, type PromptTemplate } from "./settings-form";
import { AskBox, SettingRow, type SettingUndo } from "./settings-rows";

const TEMPLATE_LIMIT = 50;

/** The open editor: under a chat type it shows what that type uses, under "New prompt template" the one just made. */
type Editor = { mode: LtmMode } | { templateId: string };

function newId(templates: PromptTemplate[]) {
  let id = `template_${Date.now().toString(36)}`;
  let suffix = 2;
  while (templates.some((template) => template.id === id)) id = `template_${Date.now().toString(36)}_${suffix++}`;
  return id;
}

export function ExtractionPromptTemplates({
  value,
  onChange,
  undo,
}: {
  value: ExtractionForm;
  onChange: (value: ExtractionForm) => void;
  undo: (mode: LtmMode) => SettingUndo | null;
}) {
  const { t: localizeUi } = useLtmTranslation();
  const id = useId();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [asking, setAsking] = useState(false);
  // Says what New, Duplicate, Copy to edit or Delete just did; any other action clears it.
  const [notice, setNotice] = useState("");
  // The name a field held when it took focus, put back if it is left empty: a template without a name can't be saved.
  const lastName = useRef("");
  const modeLabel = (mode: LtmMode) => localizeUi(promptModeLabelKeys[mode]);
  const open = (next: Editor | null, text = "") => {
    setEditor(next);
    setAsking(false);
    setNotice(text);
  };
  const freshId = editor && "templateId" in editor ? editor.templateId : null;
  const freshGone = freshId !== null && !value.promptTemplates.some((template) => template.id === freshId);
  // Discard took the new template away: close its editor.
  useEffect(() => {
    if (!freshGone) return;
    setEditor(null);
    setAsking(false);
    setNotice("");
  }, [freshGone]);

  const atLimit = value.promptTemplates.length >= TEMPLATE_LIMIT;
  const setActive = (mode: LtmMode, templateId: string | null) => {
    setAsking(false);
    setNotice("");
    onChange({
      ...value,
      activePromptTemplateIdsByMode: { ...value.activePromptTemplateIdsByMode, [mode]: templateId },
    });
  };
  /** A copy made under a chat type is used by it straight away. */
  const addTemplate = (name: string, prompt: string, mode: LtmMode | null) => {
    if (atLimit || !prompt.trim()) return;
    const template = { id: newId(value.promptTemplates), name: name.slice(0, 120), prompt };
    onChange({
      ...value,
      promptTemplates: [...value.promptTemplates, template],
      activePromptTemplateIdsByMode: mode
        ? { ...value.activePromptTemplateIdsByMode, [mode]: template.id }
        : value.activePromptTemplateIdsByMode,
    });
    open(
      mode ? { mode } : { templateId: template.id },
      mode
        ? localizeUi("ui.longTermMemory.extractionprompttemplates.nowUsedForMode", { mode: modeLabel(mode) })
        : localizeUi("ui.longTermMemory.extractionprompttemplates.copySelectedNotice"),
    );
    // Its editor opens below the button, so the name field takes focus and comes into view.
    if (!mode) requestAnimationFrame(() => document.getElementById(`${id}-name`)?.focus());
  };
  const remove = (template: PromptTemplate, mode: LtmMode | null) => {
    onChange({
      ...value,
      promptTemplates: value.promptTemplates.filter((item) => item.id !== template.id),
      activePromptTemplateIdsByMode: Object.fromEntries(
        Object.entries(value.activePromptTemplateIdsByMode).map(([key, active]) => [
          key,
          active === template.id ? null : active,
        ]),
      ),
    });
    open(mode && { mode }, localizeUi("ui.longTermMemory.extractionprompttemplates.templateDeleted"));
    document.getElementById(`${id}-${mode ?? "new"}`)?.focus();
  };

  const editorBox = (mode: LtmMode | null, template: PromptTemplate | null) => {
    const name =
      template?.name ||
      (mode
        ? localizeUi("ui.longTermMemory.extractionprompttemplates.builtInDefaultForMode", { mode: modeLabel(mode) })
        : localizeUi("ui.longTermMemory.extractionprompttemplates.template"));
    const promptMissing = template !== null && !template.prompt.trim();
    const update = (patch: Partial<PromptTemplate>) =>
      onChange({
        ...value,
        promptTemplates: value.promptTemplates.map((item) => (item.id === template?.id ? { ...item, ...patch } : item)),
      });
    return (
      <div data-ltm-prompt-template-editor className="space-y-3 pb-4">
        <div className="space-y-1">
          <h4 className="text-sm font-semibold">{name}</h4>
          <p role="status" data-ltm-template-notice className="text-xs text-[var(--muted-foreground)]">
            {notice}
          </p>
        </div>
        {template ? (
          <label className="block space-y-1 text-sm font-medium">
            <span>{localizeUi("ui.longTermMemory.extractionprompttemplates.name")}</span>
            <input
              id={`${id}-name`}
              className={inputClass}
              maxLength={120}
              value={template.name}
              onFocus={() => {
                lastName.current = template.name;
              }}
              onChange={(event) => update({ name: event.target.value })}
              onBlur={() => {
                if (!template.name.trim() && lastName.current.trim()) update({ name: lastName.current });
              }}
            />
          </label>
        ) : null}
        <div className="space-y-1">
          <label htmlFor={`${id}-prompt`} className="block text-sm font-medium">
            {localizeUi(
              template
                ? "ui.longTermMemory.extractionprompttemplates.templatePrompt"
                : "ui.longTermMemory.extractionprompttemplates.templatePromptReadOnly",
            )}
          </label>
          <textarea
            id={`${id}-prompt`}
            aria-describedby={promptMissing ? `${id}-prompt-problem ${id}-prompt-hint` : `${id}-prompt-hint`}
            aria-invalid={promptMissing}
            className={`${inputClass} min-h-48 py-2`}
            readOnly={!template}
            maxLength={20000}
            value={template ? template.prompt : mode ? DEFAULT_LTM_EXTRACTION_PROMPTS_BY_MODE[mode] : ""}
            onChange={template ? (event) => update({ prompt: event.target.value }) : undefined}
          />
          {promptMissing ? (
            <p id={`${id}-prompt-problem`} role="alert" className="text-xs text-[var(--destructive)]">
              {localizeUi("ui.longTermMemory.extractionprompttemplates.promptRequired")}
            </p>
          ) : null}
          <p id={`${id}-prompt-hint`} data-ltm-field-hint className="text-xs text-[var(--muted-foreground)]">
            {localizeUi(
              template
                ? "ui.longTermMemory.extractionprompttemplates.instructionsAddedToTheExtractionRequestThePackageS"
                : "ui.longTermMemory.extractionprompttemplates.builtInHint",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            {...lockedActionProps(atLimit)}
            onClick={() =>
              addTemplate(
                localizeUi("ui.longTermMemory.extractionprompttemplates.templateCopy", { template: name }),
                template ? template.prompt : mode ? DEFAULT_LTM_EXTRACTION_PROMPTS_BY_MODE[mode] : "",
                mode,
              )
            }
          >
            {localizeUi(
              template
                ? "ui.longTermMemory.extractionprompttemplates.duplicate"
                : "ui.longTermMemory.extractionprompttemplates.copyToEdit",
            )}
          </Button>
          {template ? (
            <Button id={`${id}-delete`} destructive aria-expanded={asking} onClick={() => setAsking(true)}>
              <Trash2 aria-hidden="true" size="0.875rem" />
              {localizeUi("ui.longTermMemory.extractionprompttemplates.delete")}
            </Button>
          ) : null}
          <Button
            onClick={() => {
              open(null);
              document.getElementById(`${id}-${mode ?? "new"}`)?.focus();
            }}
          >
            {localizeUi("ui.longTermMemory.extractionprompttemplates.closeEditor")}
          </Button>
        </div>
        {asking && template ? (
          <AskBox
            title={localizeUi("ui.longTermMemory.extractionprompttemplates.deleteTemplate")}
            text={localizeUi("ui.longTermMemory.extractionprompttemplates.deleteTemplateDescription", {
              template: name,
            })}
            confirmLabel={localizeUi("ui.longTermMemory.extractionprompttemplates.deleteTemplateAction")}
            cancelLabel={localizeUi("ui.longTermMemory.memoryvault.cancel")}
            destructive
            onConfirm={() => remove(template, mode)}
            onCancel={() => {
              setAsking(false);
              document.getElementById(`${id}-delete`)?.focus();
            }}
          />
        ) : null}
      </div>
    );
  };

  return (
    <>
      {promptModes.map((mode) => {
        const label = modeLabel(mode);
        const expanded = editor !== null && "mode" in editor && editor.mode === mode;
        return (
          <div key={mode}>
            <SettingRow id={`${id}-row-${mode}`} label={label} undo={undo(mode)} data-ltm-prompt-mode={mode}>
              <div className="flex w-full items-center gap-2">
                <Select
                  label={localizeUi("ui.longTermMemory.extractionprompttemplates.value1ActiveTemplate", {
                    value1: label,
                  })}
                  className={`${inputClass} min-w-0 flex-1`}
                  value={activeTemplate(value, mode)?.id ?? ""}
                  onChange={(templateId) => setActive(mode, templateId || null)}
                  options={[
                    { value: "", label: localizeUi("ui.longTermMemory.extractionprompttemplates.builtInDefault") },
                    ...value.promptTemplates.map((template) => ({ value: template.id, label: template.name })),
                  ]}
                />
                <Button
                  id={`${id}-${mode}`}
                  aria-label={`${localizeUi("ui.longTermMemory.extractionprompttemplates.editInstructions")} ${label}`}
                  aria-expanded={expanded}
                  onClick={() => open(expanded ? null : { mode })}
                >
                  {localizeUi("ui.longTermMemory.extractionprompttemplates.edit")}
                </Button>
              </div>
            </SettingRow>
            {expanded ? editorBox(mode, activeTemplate(value, mode)) : null}
          </div>
        );
      })}
      <div data-ltm-setting-row>
        <div data-ltm-field-hint className="space-y-1 text-xs text-[var(--muted-foreground)]">
          <p>
            {localizeUi("ui.longTermMemory.extractionprompttemplates.ownTemplatesHint")}
            {atLimit ? ` ${localizeUi("ui.longTermMemory.extractionprompttemplates.templateLimitReached")}` : ""}
          </p>
          <p role="status">{editor ? null : notice}</p>
        </div>
        <div data-ltm-setting-control>
          <Button
            id={`${id}-new`}
            {...lockedActionProps(atLimit)}
            onClick={() =>
              addTemplate(
                localizeUi("ui.longTermMemory.extractionprompttemplates.newTemplate"),
                localizeUi("ui.longTermMemory.extractionprompttemplates.defaultCustomPrompt"),
                null,
              )
            }
          >
            <Plus aria-hidden="true" size="0.875rem" />
            {localizeUi("ui.longTermMemory.extractionprompttemplates.createTemplate")}
          </Button>
        </div>
      </div>
      {freshId !== null && !freshGone
        ? editorBox(null, value.promptTemplates.find((template) => template.id === freshId) ?? null)
        : null}
    </>
  );
}
