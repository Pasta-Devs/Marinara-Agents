import { Check, Code2, Copy, Play, RefreshCw } from "lucide-react";
import { SlpSparkleGlyph } from "../../base/chrome/SlpGlyphs";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SlurpPromptBlockOverride, SlurpReusablePromptInstruction } from "../../base/state/slp-state-types";
import type { SlurpPromptDefinition, SlurpPromptResultPreviewInput } from "./slp-settings-contract";
import type { SlurpPromptResultPreviewResponse } from "./slp-settings-contract";
import { useSlurpPromptBlockPreview, useSlurpPromptResultPreview } from "./slp-settings-hooks";
import { promptName } from "./slp-prompt-studio-model";
import { Select } from "../../../components/ui/Select";

type CreatorOption = { id: string; displayName: string };

export function SlpPromptPreviewInspector({
  prompt,
  creatorOptions,
  activeCreatorId,
  onCreatorChange,
  draftBlocks,
  currentBlocks,
  draftInstructions,
  currentInstructions,
  liveCompiled,
}: {
  prompt: SlurpPromptDefinition;
  creatorOptions: CreatorOption[];
  activeCreatorId: string;
  onCreatorChange: (id: string) => void;
  draftBlocks: Record<string, SlurpPromptBlockOverride[]>;
  currentBlocks: Record<string, SlurpPromptBlockOverride[]>;
  draftInstructions: SlurpReusablePromptInstruction[];
  currentInstructions: SlurpReusablePromptInstruction[];
  /** The draft compiled for the preview Creator, kept current by the studio. */
  liveCompiled?: string;
}) {
  const { t } = useTranslation();
  // The compiled prompt is free and always current, so it is what opens first.
  const [view, setView] = useState<"result" | "prompt">("prompt");
  const [access, setAccess] = useState<"public" | "locked">("public");
  const [format, setFormat] = useState<"caption" | "announcement" | "long_form">("caption");
  const [direction, setDirection] = useState("");
  const [promptCopied, setPromptCopied] = useState(false);
  const promptPreview = useSlurpPromptBlockPreview();
  const resultPreview = useSlurpPromptResultPreview();
  const currentPreview = useSlurpPromptResultPreview();
  const isPost = prompt.id === "post";
  const canCompare =
    JSON.stringify(draftBlocks[prompt.id] ?? []) !== JSON.stringify(currentBlocks[prompt.id] ?? []) ||
    JSON.stringify(draftInstructions) !== JSON.stringify(currentInstructions);

  useEffect(() => {
    promptPreview.reset();
    resultPreview.reset();
    currentPreview.reset();
    setPromptCopied(false);
    setView("prompt");
    // Mutation handles are stable and including them resets on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt.id, activeCreatorId]);

  // Keyed on the draft's VALUE, not on the objects holding it. `draftBlocks` and
  // `draftInstructions` are rebuilt whenever the settings query refetches, so depending on their
  // identity threw away a finished preview every time that happened in the background — including
  // while a slow generation was still running.
  const draftKey = JSON.stringify([draftBlocks, draftInstructions, access, format, direction]);
  useEffect(() => {
    promptPreview.reset();
    resultPreview.reset();
    currentPreview.reset();
    setPromptCopied(false);
    // An edited draft makes every previous result stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const resultInput = (
    blocks: Record<string, SlurpPromptBlockOverride[]>,
    instructions: SlurpReusablePromptInstruction[],
  ): SlurpPromptResultPreviewInput => ({
    promptId: "post",
    creatorAccountId: activeCreatorId,
    promptBlocks: blocks,
    promptInstructions: instructions,
    access,
    format,
    direction: direction.trim() || undefined,
  });

  // Never a silent no-op: a preview control that answers a click with nothing reads as broken.
  const [runBlocked, setRunBlocked] = useState<string | null>(null);
  const runPreview = () => {
    setRunBlocked(null);
    if (!activeCreatorId) {
      setRunBlocked(t("ui.slurp.settings.prompts.previewNoCreator"));
      return;
    }
    if (view === "result") {
      if (!isPost) {
        setRunBlocked(
          t("ui.slurp.settings.prompts.sampleOnlyForPosts", {
            defaultValue: "A sample post can only be generated from the Creator posts recipe.",
          }),
        );
        return;
      }
      resultPreview.mutate(resultInput(draftBlocks, draftInstructions));
      return;
    }
    promptPreview.mutate({
      promptId: prompt.id,
      creatorAccountId: activeCreatorId,
      promptBlocks: draftBlocks,
      promptInstructions: draftInstructions,
    });
  };

  const pending = promptPreview.isPending || resultPreview.isPending;
  const error = promptPreview.error ?? resultPreview.error;
  const compiledPrompt = liveCompiled ?? promptPreview.data?.compiledText ?? resultPreview.data?.compiledPrompt ?? "";

  return (
    <aside
      aria-labelledby="slurp-prompt-preview-title"
      className="min-w-0 space-y-4 rounded-xl bg-[var(--slurp-surface-raised)] p-4 ring-1 ring-inset ring-[var(--slurp-outline)] xl:sticky xl:top-3 xl:max-h-[calc(100dvh-1.5rem)] xl:overflow-y-auto"
    >
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--noodle-accent-foreground)]">
          {t("ui.slurp.settings.prompts.previewInspector", { defaultValue: "Try your changes" })}
        </p>
        <h3 id="slurp-prompt-preview-title" className="mt-1 text-lg font-black text-balance">
          {promptName(t, prompt.id)}
        </h3>
        <p className="mt-1 text-xs leading-5 text-[var(--slurp-muted)] text-pretty">
          {t("ui.slurp.settings.prompts.previewDraftOnly", {
            defaultValue: "Preview uses your draft. Nothing is published or applied.",
          })}
        </p>
      </div>

      {creatorOptions.length > 0 ? (
        <label className="block text-xs font-semibold">
          {t("ui.slurp.settings.prompts.previewCreator", { defaultValue: "Preview as" })}
          <Select
            label={t("ui.slurp.settings.prompts.previewCreator", { defaultValue: "Preview as" })}
            value={activeCreatorId}
            onChange={onCreatorChange}
            className="mt-1 min-h-11 w-full rounded-lg border border-[var(--slurp-outline)] bg-[var(--slurp-canvas)] px-3 text-base font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] sm:text-sm"
            options={creatorOptions.map((creator) => ({ value: creator.id, label: creator.displayName }))}
          />
        </label>
      ) : (
        <p className="rounded-lg bg-[var(--slurp-canvas)] p-3 text-xs leading-5 text-[var(--slurp-muted)] ring-1 ring-inset ring-[var(--slurp-outline)]">
          {t("ui.slurp.settings.prompts.previewNoCreator")}
        </p>
      )}

      {isPost && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          <label className="block text-xs font-semibold">
            {t("ui.slurp.settings.prompts.previewAccess", { defaultValue: "Access" })}
            <Select
              label={t("ui.slurp.settings.prompts.previewAccess", { defaultValue: "Access" })}
              value={access}
              onChange={setAccess}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--slurp-outline)] bg-[var(--slurp-canvas)] px-3 text-base font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] sm:text-sm"
              options={[
                { value: "public", label: t("ui.slurp.settings.prompts.previewPublic", { defaultValue: "Public" }) },
                { value: "locked", label: t("ui.slurp.settings.prompts.previewLocked", { defaultValue: "Locked" }) },
              ]}
            />
          </label>
          <label className="block text-xs font-semibold">
            {t("ui.slurp.settings.prompts.previewFormat", { defaultValue: "Format" })}
            <Select
              label={t("ui.slurp.settings.prompts.previewFormat", { defaultValue: "Format" })}
              value={format}
              onChange={setFormat}
              className="mt-1 min-h-11 w-full rounded-lg border border-[var(--slurp-outline)] bg-[var(--slurp-canvas)] px-3 text-base font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] sm:text-sm"
              options={[
                { value: "caption", label: t("ui.slurp.settings.prompts.previewCaption", { defaultValue: "Caption" }) },
                {
                  value: "announcement",
                  label: t("ui.slurp.settings.prompts.previewAnnouncement", { defaultValue: "Announcement" }),
                },
                {
                  value: "long_form",
                  label: t("ui.slurp.settings.prompts.previewLongForm", { defaultValue: "Long form" }),
                },
              ]}
            />
          </label>
        </div>
      )}

      {isPost && (
        <label className="block text-xs font-semibold">
          {t("ui.slurp.settings.prompts.previewDirection", { defaultValue: "Additional direction (optional)" })}
          <textarea
            value={direction}
            maxLength={2000}
            onChange={(event) => setDirection(event.target.value)}
            placeholder={t("ui.slurp.settings.prompts.previewDirectionExample", {
              defaultValue: "For example: a quiet morning routine, kept short.",
            })}
            className="mt-1 min-h-24 w-full resize-y rounded-lg border border-[var(--slurp-outline)] bg-[var(--slurp-canvas)] p-3 text-base leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] sm:text-sm"
          />
        </label>
      )}

      <div
        className="grid grid-cols-2 rounded-lg bg-[var(--slurp-canvas)] p-1"
        aria-label={t("ui.slurp.settings.prompts.previewView", { defaultValue: "Preview view" })}
      >
        <button
          type="button"
          aria-pressed={view === "result"}
          disabled={!isPost}
          onClick={() => setView("result")}
          className={`min-h-10 rounded-md px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] disabled:opacity-40 ${view === "result" ? "bg-[var(--slurp-surface)] shadow-sm" : "text-[var(--slurp-muted)]"}`}
        >
          {t("ui.slurp.settings.prompts.samplePostTab", { defaultValue: "Sample post" })}
        </button>
        <button
          type="button"
          aria-pressed={view === "prompt"}
          onClick={() => setView("prompt")}
          className={`min-h-10 rounded-md px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] ${view === "prompt" ? "bg-[var(--slurp-surface)] shadow-sm" : "text-[var(--slurp-muted)]"}`}
        >
          {t("ui.slurp.settings.prompts.compiledPrompt", { defaultValue: "Compiled prompt" })}
        </button>
      </div>

      {(view === "result" || liveCompiled === undefined) && (
        <button
          type="button"
          // Only the run itself disables this. A missing Creator explains itself below the button
          // instead of leaving a dimmed control that looks broken.
          disabled={pending}
          onClick={runPreview}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[var(--noodle-accent)] px-4 text-sm font-black text-[var(--slurp-on-accent)] transition-transform active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {view === "result" ? <Play size={16} aria-hidden="true" /> : <Code2 size={16} aria-hidden="true" />}
          {pending
            ? t("ui.slurp.settings.prompts.previewRunning", { defaultValue: "Running preview…" })
            : view === "result"
              ? t("ui.slurp.settings.prompts.runPreview", { defaultValue: "Run preview" })
              : t("ui.slurp.settings.prompts.inspectPrompt", { defaultValue: "Compile prompt" })}
        </button>
      )}

      {view === "result" && (
        <p className="text-xs leading-5 text-[var(--slurp-muted)]">
          {t("ui.slurp.settings.prompts.fullGenerationPreviewNote", {
            defaultValue: "This runs the post generator with the selected Creator and current settings.",
          })}
        </p>
      )}

      <div role="status" aria-live="polite" className="sr-only">
        {pending ? t("ui.slurp.settings.prompts.previewRunning", { defaultValue: "Running preview…" }) : ""}
      </div>
      {runBlocked && (
        <p role="alert" className="text-sm leading-6 text-[var(--destructive)]">
          {runBlocked}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm leading-6 text-[var(--destructive)]">
          {error instanceof Error
            ? error.message
            : t("ui.slurp.settings.prompts.resultError", { defaultValue: "Could not generate a preview result." })}
        </p>
      )}

      {view === "result" && resultPreview.data && (
        <div className={`grid gap-3 ${currentPreview.data ? "2xl:grid-cols-2" : ""}`}>
          <PreviewResultCard
            label={t("ui.slurp.settings.prompts.draftResult", { defaultValue: "Draft" })}
            data={resultPreview.data}
          />
          {currentPreview.data && (
            <PreviewResultCard
              label={t("ui.slurp.settings.prompts.currentResult", { defaultValue: "Currently applied" })}
              data={currentPreview.data}
            />
          )}
        </div>
      )}

      {view === "result" && resultPreview.data && canCompare && !currentPreview.data && (
        <button
          type="button"
          disabled={currentPreview.isPending}
          onClick={() => currentPreview.mutate(resultInput(currentBlocks, currentInstructions))}
          className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg px-3 text-xs font-bold text-[var(--noodle-accent-foreground)] ring-1 ring-inset ring-[var(--noodle-accent)]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)] disabled:opacity-45"
        >
          <RefreshCw size={14} aria-hidden="true" />
          {currentPreview.isPending
            ? t("ui.slurp.settings.prompts.comparingCurrent", { defaultValue: "Generating current result…" })
            : t("ui.slurp.settings.prompts.compareCurrent", { defaultValue: "Compare with current" })}
        </button>
      )}

      {currentPreview.error && (
        <p role="alert" className="text-sm leading-6 text-[var(--destructive)]">
          {currentPreview.error instanceof Error
            ? currentPreview.error.message
            : t("ui.slurp.settings.prompts.compareError", {
                defaultValue: "Could not generate the currently applied result.",
              })}
        </p>
      )}

      {view === "prompt" && compiledPrompt && (
        <div className="space-y-2">
          <p className="text-xs leading-5 text-[var(--slurp-muted)]">
            {t("ui.slurp.settings.prompts.blockPreviewNote", {
              defaultValue:
                "This shows the compiled prompt blocks. Runtime data can add more context during generation.",
            })}
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  .writeText(compiledPrompt)
                  .then(() => setPromptCopied(true))
                  .catch(() => setPromptCopied(false));
              }}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-xs font-bold text-[var(--noodle-accent-foreground)] ring-1 ring-inset ring-[var(--slurp-outline)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]"
            >
              {promptCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {promptCopied
                ? t("ui.slurp.settings.prompts.promptCopied", { defaultValue: "Copied" })
                : t("ui.slurp.settings.prompts.copyPrompt", { defaultValue: "Copy prompt" })}
            </button>
          </div>
          <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--slurp-canvas)] p-3 text-xs leading-5 text-[var(--slurp-muted)] ring-1 ring-inset ring-[var(--slurp-outline)]">
            {compiledPrompt}
          </pre>
        </div>
      )}
    </aside>
  );
}

function PreviewResultCard({ label, data }: { label: string; data: SlurpPromptResultPreviewResponse }) {
  const { t } = useTranslation();
  return (
    <article className="rounded-lg bg-[var(--slurp-canvas)] p-3 ring-1 ring-inset ring-[var(--slurp-outline)]">
      <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--noodle-accent-foreground)]">
        <SlpSparkleGlyph size={13} aria-hidden="true" /> {label}
      </p>
      {data.title && <h4 className="mt-2 text-sm font-bold text-balance">{data.title}</h4>}
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{data.content}</p>
      {data.scene && (
        <details
          open
          className="mt-3 rounded-md bg-[var(--slurp-surface-raised)] ring-1 ring-inset ring-[var(--slurp-outline)]"
        >
          <summary className="min-h-10 cursor-pointer px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]">
            {t("ui.slurp.settings.prompts.previewScene", { defaultValue: "LLM scene plan" })}
          </summary>
          <dl className="grid gap-2 border-t border-[var(--slurp-outline)] p-3 text-xs leading-5 sm:grid-cols-[7rem_1fr]">
            <dt className="font-bold">
              {t("ui.slurp.settings.prompts.previewWardrobeId", { defaultValue: "Wardrobe ID" })}
            </dt>
            <dd className="break-words">{data.scene.wardrobeId || "—"}</dd>
            <dt className="font-bold">{t("ui.slurp.settings.prompts.previewSetting", { defaultValue: "Setting" })}</dt>
            <dd>{data.scene.setting}</dd>
            <dt className="font-bold">{t("ui.slurp.settings.prompts.previewAction", { defaultValue: "Action" })}</dt>
            <dd>{data.scene.action}</dd>
            <dt className="font-bold">
              {t("ui.slurp.settings.prompts.previewExpression", { defaultValue: "Expression" })}
            </dt>
            <dd>{data.scene.expression}</dd>
            <dt className="font-bold">
              {t("ui.slurp.settings.prompts.previewSceneDirection", { defaultValue: "Direction" })}
            </dt>
            <dd>{data.scene.visualDirection}</dd>
          </dl>
        </details>
      )}
      {(data.imageBrief || data.visualBrief) && (
        <details className="mt-3 rounded-md bg-[var(--slurp-surface-raised)] ring-1 ring-inset ring-[var(--slurp-outline)]">
          <summary className="min-h-10 cursor-pointer px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]">
            {t("ui.slurp.settings.prompts.previewEnforced", { defaultValue: "What Slurp enforced" })}
          </summary>
          <div className="space-y-3 border-t border-[var(--slurp-outline)] p-3 text-xs leading-5">
            <p>
              <strong>{t("ui.slurp.settings.prompts.previewSelectedLook", { defaultValue: "Selected look:" })}</strong>{" "}
              {data.wardrobeSelection.selectedId ||
                t("ui.slurp.settings.prompts.previewLegacyLook", { defaultValue: "legacy fallback" })}
              {data.wardrobeSelection.fallback
                ? ` ${t("ui.slurp.settings.prompts.previewLookFallback", {
                    defaultValue: "(fallback from {{requested}})",
                    requested:
                      data.wardrobeSelection.requestedId ||
                      t("ui.slurp.settings.prompts.previewNoChoice", { defaultValue: "no choice" }),
                  })}`
                : ""}
            </p>
            {data.visualBrief && (
              <pre className="whitespace-pre-wrap break-words">{JSON.stringify(data.visualBrief, null, 2)}</pre>
            )}
            {data.imageBrief && (
              <p className="whitespace-pre-wrap break-words text-[var(--slurp-muted)]">{data.imageBrief}</p>
            )}
          </div>
        </details>
      )}
      {data.providerPrompt && (
        <details
          open
          className="mt-3 rounded-md bg-[var(--slurp-surface-raised)] ring-1 ring-inset ring-[var(--slurp-outline)]"
        >
          <summary className="min-h-10 cursor-pointer px-3 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]">
            {t("ui.slurp.settings.prompts.providerPrompt", { defaultValue: "Final image-provider prompt" })}
          </summary>
          <div className="space-y-2 border-t border-[var(--slurp-outline)] p-3">
            <p className="text-xs leading-5 text-[var(--slurp-muted)]">
              {t("ui.slurp.settings.prompts.providerPromptDetail", {
                defaultValue: "After Slurp applied appearance, clothing, camera, policy, style, and prompt rewriting.",
              })}
            </p>
            <pre className="whitespace-pre-wrap break-words text-xs leading-5">{data.providerPrompt}</pre>
          </div>
        </details>
      )}
    </article>
  );
}
