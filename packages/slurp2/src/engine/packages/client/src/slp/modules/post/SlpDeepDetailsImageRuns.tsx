import { useTranslation } from "react-i18next";
import type { SlpDeepDetailsImageRun } from "../../../../../shared/src/slp/slp-deep-details.js";
import { Block, CopyButton, formatTime, Rows, Section, type SlpStepStatus } from "./SlpDeepDetailsParts";

type Localize = (key: string, options?: Record<string, unknown>) => string;
type Label = readonly [key: string, english: string];

const TRIGGER_LABEL: Record<SlpDeepDetailsImageRun["trigger"], Label> = {
  generation: ["ui.slurp.deepDetails.imageRun.triggerLabel.generation", "Drawn with the post"],
  review: ["ui.slurp.deepDetails.imageRun.triggerLabel.review", "Prepared for prompt review"],
  reviewed: ["ui.slurp.deepDetails.imageRun.triggerLabel.reviewed", "Drawn from the reviewed prompt"],
  retry: ["ui.slurp.deepDetails.imageRun.triggerLabel.retry", "Automatic redraw"],
  reserve: ["ui.slurp.deepDetails.imageRun.triggerLabel.reserve", "Drawn for the post reserve"],
};

const APPEARANCE_LABEL: Record<SlpDeepDetailsImageRun["appearance"]["source"], Label> = {
  stage: ["ui.slurp.deepDetails.imageRun.appearance.stage", "Creator stage appearance"],
  "source-card": ["ui.slurp.deepDetails.imageRun.appearance.sourceCard", "Linked card appearance"],
  reference: ["ui.slurp.deepDetails.imageRun.appearance.reference", "Reference appearance block"],
  none: ["ui.slurp.deepDetails.imageRun.appearance.none", "No appearance"],
};

const REWRITE_STATUS: Record<SlpDeepDetailsImageRun["rewrite"]["status"], SlpStepStatus> = {
  skipped: "skipped",
  accepted: "done",
  rejected: "rejected",
  failed: "failed",
};

const LOW_LIGHT =
  /\b(?:dim(?:ly)?|dark(?:ness)?|low[- ]light|shadows?|grainy?|noise|night|moody|motion blur|soft focus)\b/giu;

/**
 * Plain facts about the final prompt, so a reader can scan what it asked for. They say what the
 * text contains, never what it did to the picture.
 */
function promptNotes(run: SlpDeepDetailsImageRun, t: Localize): string[] {
  const prompt = run.finalPrompt?.toLowerCase() ?? "";
  if (!prompt) return [];
  const notes: string[] = [];
  const styleTags = run.styleProfile.positiveTags
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag && prompt.includes(tag.toLowerCase()));
  if (styleTags.length > 0)
    notes.push(
      t("ui.slurp.deepDetails.imageRun.note.styleTags", {
        defaultValue: "Includes {{name}} tags: {{tags}}",
        name:
          run.styleProfile.name ||
          t("ui.slurp.deepDetails.imageRun.note.styleProfile", { defaultValue: "style profile" }),
        tags: styleTags.join(", "),
      }),
    );
  const lowLight = [...new Set(prompt.match(LOW_LIGHT) ?? [])];
  if (lowLight.length > 0)
    notes.push(
      t("ui.slurp.deepDetails.imageRun.note.lowLight", {
        defaultValue: "Includes low-light wording: {{words}}",
        words: lowLight.join(", "),
      }),
    );
  const look = run.appearance.text.trim().slice(0, 60).toLowerCase();
  if (look.length >= 20 && prompt.split(look).length > 2)
    notes.push(
      t("ui.slurp.deepDetails.imageRun.note.repeatsAppearance", {
        defaultValue: "Repeats the appearance description",
      }),
    );
  return notes;
}

function seconds(ms: number) {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** Every recorded pass through the image pipeline, newest open, each step in the order it ran. */
export function SlpDeepDetailsImageRuns({
  runs,
  firstStep,
  imageUrl,
}: {
  runs: SlpDeepDetailsImageRun[];
  firstStep: number;
  imageUrl: string | null;
}) {
  const { t } = useTranslation();
  const label = (key: string, defaultValue: string) => t(key, { defaultValue });
  const latestSaved = runs.map((run) => run.result.status).lastIndexOf("saved");
  return (
    <div className="space-y-3">
      {runs.map((run, index) => (
        <details
          key={`${run.startedAt}-${index}`}
          open={index === runs.length - 1}
          className="rounded-2xl bg-[var(--slurp-canvas)]"
        >
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--slurp-focus)]">
            <span className="text-sm font-bold">
              {t("ui.slurp.deepDetails.imageRun.heading", {
                defaultValue: "Image run {{number}} of {{total}}",
                number: index + 1,
                total: runs.length,
              })}
            </span>
            <span>{label(...TRIGGER_LABEL[run.trigger])}</span>
            <span className="tabular-nums text-[var(--muted-foreground)]">{formatTime(run.startedAt)}</span>
            <span
              className={`font-bold ${run.result.status === "failed" ? "text-[var(--destructive)]" : "text-[var(--slurp-success)]"}`}
            >
              {run.result.status === "saved"
                ? label("ui.slurp.deepDetails.imageRun.saved", "Saved")
                : run.result.status === "preview"
                  ? label("ui.slurp.deepDetails.imageRun.promptOnly", "Prompt only")
                  : label("ui.slurp.deepDetails.imageRun.failed", "Failed")}
            </span>
          </summary>
          <div className="space-y-3 p-3 pt-0">
            <ImageRunSteps run={run} firstStep={firstStep} imageUrl={index === latestSaved ? imageUrl : null} />
          </div>
        </details>
      ))}
    </div>
  );
}

function ImageRunSteps({
  run,
  firstStep,
  imageUrl,
}: {
  run: SlpDeepDetailsImageRun;
  firstStep: number;
  imageUrl: string | null;
}) {
  const { t } = useTranslation();
  const label = (key: string, defaultValue: string) => t(key, { defaultValue });
  const notes = promptNotes(run, t);
  const failedAttempts = run.attempts.filter((attempt) => !attempt.ok).length;
  return (
    <>
      <Section
        title={label("ui.slurp.deepDetails.section.imageSettings", "Image settings")}
        step={firstStep}
        status="done"
      >
        <Rows
          rows={[
            [label("ui.slurp.deepDetails.row.connection", "Connection"), run.connection.name ?? run.connection.id],
            [label("ui.slurp.deepDetails.row.provider", "Provider"), run.connection.provider],
            [label("ui.slurp.deepDetails.row.model", "Model"), run.connection.model],
            [
              label("ui.slurp.deepDetails.row.service", "Service"),
              [run.connection.source, run.connection.service].filter(Boolean).join(" · ") || null,
            ],
            [
              label("ui.slurp.deepDetails.row.fallbackConnection", "Fallback connection"),
              run.connection.hasFallback
                ? label("ui.slurp.deepDetails.value.configured", "configured")
                : label("ui.slurp.deepDetails.value.none", "none"),
            ],
            [
              label("ui.slurp.deepDetails.row.size", "Size"),
              run.size.width && run.size.height ? `${run.size.width} × ${run.size.height}` : null,
            ],
            [
              label("ui.slurp.deepDetails.row.includeDescriptions", "Include descriptions"),
              run.settings.includeDescriptions
                ? label("ui.slurp.deepDetails.value.on", "on")
                : label("ui.slurp.deepDetails.value.off", "off"),
            ],
            [
              label("ui.slurp.deepDetails.row.avatarReferences", "Avatar references"),
              run.settings.avatarReferences
                ? t("ui.slurp.deepDetails.value.referencesSent", {
                    defaultValue: "on · {{count}} sent",
                    count: run.referenceImages,
                  })
                : label("ui.slurp.deepDetails.value.off", "off"),
            ],
            [
              label("ui.slurp.deepDetails.row.promptRewrite", "Prompt rewrite"),
              run.settings.interpretation
                ? label("ui.slurp.deepDetails.value.on", "on")
                : label("ui.slurp.deepDetails.value.off", "off"),
            ],
          ]}
        />
      </Section>

      <Section
        title={label("ui.slurp.deepDetails.section.appearance", "Appearance")}
        step={firstStep + 1}
        status={run.appearance.source === "none" ? "skipped" : "done"}
      >
        <Rows
          rows={[
            [label("ui.slurp.deepDetails.row.source", "Source"), label(...APPEARANCE_LABEL[run.appearance.source])],
          ]}
        />
        {run.appearance.text && (
          <Block
            label={label("ui.slurp.deepDetails.block.appearanceText", "Appearance text")}
            text={run.appearance.text}
            collapsed
          />
        )}
      </Section>

      <Section
        title={label("ui.slurp.deepDetails.section.templateAndStyle", "Template and style")}
        step={firstStep + 2}
        status={run.templatePrompt ? "done" : "missing"}
      >
        <Rows
          rows={[
            [
              label("ui.slurp.deepDetails.row.styleProfile", "Style profile"),
              run.styleProfile.name
                ? t("ui.slurp.deepDetails.value.styleChosenBy", {
                    defaultValue: "{{name}} · {{source}}",
                    name: run.styleProfile.name,
                    source:
                      run.styleProfile.chosenBy === "creator"
                        ? label("ui.slurp.deepDetails.value.styleCreatorSetting", "Creator setting")
                        : run.styleProfile.chosenBy === "slurp"
                          ? label("ui.slurp.deepDetails.value.styleSlurpSetting", "Slurp setting")
                          : label("ui.slurp.deepDetails.value.styleDefault", "default"),
                  })
                : null,
            ],
            [label("ui.slurp.deepDetails.row.styleText", "Style text"), run.styleProfile.styleText || null],
            [label("ui.slurp.deepDetails.row.styleTags", "Style tags"), run.styleProfile.positiveTags || null],
            [
              label("ui.slurp.deepDetails.row.styleNegativeTags", "Style negative tags"),
              run.styleProfile.negativeTags || null,
            ],
          ]}
        />
        {run.templatePrompt && (
          <Block
            label={label("ui.slurp.deepDetails.block.renderedTemplate", "Rendered template")}
            text={run.templatePrompt}
            collapsed
          />
        )}
        {run.styledPrompt && (
          <Block
            label={label("ui.slurp.deepDetails.block.templateWithStyle", "Template with style applied")}
            text={run.styledPrompt}
            collapsed
          />
        )}
      </Section>

      <Section
        title={label("ui.slurp.deepDetails.section.promptRewrite", "Prompt rewrite")}
        step={firstStep + 3}
        status={REWRITE_STATUS[run.rewrite.status]}
      >
        <Rows
          rows={[
            [
              label("ui.slurp.deepDetails.row.result", "Result"),
              run.rewrite.status === "skipped"
                ? label("ui.slurp.deepDetails.value.rewriteNotRun", "Not run")
                : run.rewrite.status === "accepted"
                  ? label("ui.slurp.deepDetails.value.rewriteUsed", "Rewrite used, style applied again")
                  : run.rewrite.status === "rejected"
                    ? label(
                        "ui.slurp.deepDetails.value.rewriteDiscarded",
                        "Rewrite discarded; the styled template was sent",
                      )
                    : label(
                        "ui.slurp.deepDetails.value.rewriteMissing",
                        "No rewrite came back; the styled template was sent",
                      ),
            ],
            [label("ui.slurp.deepDetails.row.reason", "Reason"), run.rewrite.reason],
          ]}
        />
        {run.rewrite.input && (
          <Block
            label={label("ui.slurp.deepDetails.block.sentToRewriteModel", "Sent to the rewrite model")}
            text={run.rewrite.input}
            collapsed
          />
        )}
        {run.rewrite.output && (
          <Block
            label={label("ui.slurp.deepDetails.block.rewriteModelAnswer", "Rewrite model answer")}
            text={run.rewrite.output}
            collapsed
          />
        )}
      </Section>

      <Section
        title={label("ui.slurp.deepDetails.section.finalPrompt", "Final prompt")}
        step={firstStep + 4}
        status={run.finalPrompt ? "done" : "missing"}
        action={
          run.finalPrompt ? (
            <CopyButton value={run.finalPrompt} label={label("ui.slurp.deepDetails.copyPrompt", "Copy prompt")} />
          ) : undefined
        }
      >
        <div className={imageUrl ? "grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem]" : ""}>
          <div className="min-w-0">
            {notes.length > 0 && (
              <ul className="mb-2 space-y-1 text-xs">
                {notes.map((note) => (
                  <li key={note} className="rounded-md bg-[var(--slurp-canvas)] px-2 py-1">
                    {note}
                  </li>
                ))}
              </ul>
            )}
            {run.finalPrompt && (
              <Block
                label={label("ui.slurp.deepDetails.block.sentToImageProvider", "Sent to the image provider")}
                text={run.finalPrompt}
              />
            )}
            {run.negativePrompt && (
              <Block
                label={label("ui.slurp.deepDetails.block.negativePrompt", "Negative prompt")}
                text={run.negativePrompt}
                collapsed
              />
            )}
          </div>
          {imageUrl && (
            <img
              src={imageUrl}
              alt={label("ui.slurp.deepDetails.imageRun.savedPicture", "The picture this run saved")}
              className="w-full rounded-lg object-cover ring-1 ring-inset ring-[var(--slurp-outline)]"
            />
          )}
        </div>
      </Section>

      <Section
        title={label("ui.slurp.deepDetails.section.providerAttempts", "Provider attempts")}
        step={firstStep + 5}
        status={
          run.attempts.length === 0
            ? run.result.status === "preview"
              ? "skipped"
              : "missing"
            : run.attempts.at(-1)?.ok
              ? failedAttempts > 0 || run.attempts.some((attempt) => attempt.servedBy)
                ? "retried"
                : "done"
              : "failed"
        }
      >
        {run.attempts.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]">
            {run.result.status === "preview"
              ? label("ui.slurp.deepDetails.imageRun.nothingSent", "Nothing was sent; the prompt waited for review.")
              : "—"}
          </p>
        ) : (
          <ol className="space-y-1.5 text-xs">
            {run.attempts.map((attempt) => (
              <li
                key={attempt.attempt}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md bg-[var(--slurp-canvas)] px-2 py-1.5"
              >
                <span className="font-bold tabular-nums">#{attempt.attempt}</span>
                <span className="tabular-nums text-[var(--muted-foreground)]">{formatTime(attempt.startedAt)}</span>
                <span className="tabular-nums">{seconds(attempt.durationMs)}</span>
                <span>
                  {attempt.route === "host"
                    ? label("ui.slurp.deepDetails.imageRun.routeHost", "Engine image service")
                    : label("ui.slurp.deepDetails.imageRun.routeBundled", "Bundled image service")}
                </span>
                <span
                  className={`font-bold ${attempt.ok ? "text-[var(--slurp-success)]" : "text-[var(--destructive)]"}`}
                >
                  {attempt.ok
                    ? label("ui.slurp.deepDetails.imageRun.succeeded", "Succeeded")
                    : label("ui.slurp.deepDetails.imageRun.failed", "Failed")}
                </span>
                {attempt.error && <span className="basis-full break-words">{attempt.error}</span>}
                {attempt.servedBy && (
                  <span className="basis-full">
                    {t("ui.slurp.deepDetails.imageRun.servedByFallback", {
                      defaultValue: "Served by fallback: {{connection}}",
                      connection: [attempt.servedBy.model, attempt.servedBy.name].filter(Boolean).join(" · "),
                    })}
                  </span>
                )}
                {attempt.effectivePrompt && (
                  <span className="basis-full">
                    <Block
                      label={label("ui.slurp.deepDetails.block.promptProviderReceived", "Prompt the provider received")}
                      text={attempt.effectivePrompt}
                      collapsed
                    />
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section
        title={label("ui.slurp.deepDetails.section.result", "Result")}
        step={firstStep + 6}
        status={run.result.status === "failed" ? "failed" : run.result.status === "preview" ? "skipped" : "done"}
      >
        <Rows
          rows={[
            [
              label("ui.slurp.deepDetails.row.outcome", "Outcome"),
              run.result.status === "saved"
                ? label("ui.slurp.deepDetails.value.pictureSaved", "Picture saved")
                : run.result.status === "preview"
                  ? label("ui.slurp.deepDetails.value.promptPrepared", "Prompt prepared for review")
                  : label("ui.slurp.deepDetails.value.noPicture", "No picture"),
            ],
            [label("ui.slurp.deepDetails.row.savedFile", "Saved file"), run.result.mediaPath],
            [label("ui.slurp.deepDetails.row.error", "Error"), run.result.error],
          ]}
          mono
        />
      </Section>
    </>
  );
}
