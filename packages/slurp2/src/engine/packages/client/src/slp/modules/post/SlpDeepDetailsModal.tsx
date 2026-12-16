import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Modal } from "../../../components/ui/Modal";
import { api } from "../../../lib/api-client";
import type { SlpDeepDetailsImageRun, SlpDeepDetailsResponse } from "../../../../../shared/src/slp/slp-deep-details.js";
import { getSlpAccentStyle, SLP_PINK, SLP_TYPE, useSlpMediaQuery } from "../../base/chrome/SlpChrome";
import { slpKeys } from "../../base/state/slp-query-keys";
import { SlpTimestamp } from "../../base/ui/SlpTimestamp";
import { SlpSegment } from "../chrome/SlpButton";
import { SlpErrorState, SlpSkeleton } from "../chrome/SlpStateKit";
import { buildSlpDeepDetailsFlow } from "./slp-deep-details-flow";
import { SlpDeepDetailsCanvas } from "./SlpDeepDetailsCanvas";
import { SlpDeepDetailsFlow } from "./SlpDeepDetailsFlow";
import { SlpDeepDetailsImageRuns } from "./SlpDeepDetailsImageRuns";
import { Block, CopyButton, formatRate, formatTime, Rows, Section, str } from "./SlpDeepDetailsParts";
import { SlpDeepDetailsSummary } from "./SlpDeepDetailsSummary";
import { slpDeepDetailsCost } from "./slp-deep-details-story";

type DeepView = "summary" | "flow" | "canvas" | "data";

type Label = readonly [key: string, english: string];

const VIEW_LABEL: Record<DeepView, Label> = {
  summary: ["ui.slurp.deepDetails.view.summary", "Summary"],
  flow: ["ui.slurp.deepDetails.view.flow", "Flowchart"],
  canvas: ["ui.slurp.deepDetails.view.canvas", "Canvas"],
  data: ["ui.slurp.deepDetails.view.data", "All data"],
};

// The run picker shows each run's trigger and result by their recorded names.
const RUN_TRIGGER: Record<SlpDeepDetailsImageRun["trigger"], Label> = {
  generation: ["ui.slurp.deepDetails.imageRun.trigger.generation", "generation"],
  review: ["ui.slurp.deepDetails.imageRun.trigger.review", "review"],
  reviewed: ["ui.slurp.deepDetails.imageRun.trigger.reviewed", "reviewed"],
  retry: ["ui.slurp.deepDetails.imageRun.trigger.retry", "retry"],
  reserve: ["ui.slurp.deepDetails.imageRun.trigger.reserve", "reserve"],
};

const RUN_STATUS: Record<SlpDeepDetailsImageRun["result"]["status"], Label> = {
  saved: ["ui.slurp.deepDetails.imageRun.status.saved", "saved"],
  preview: ["ui.slurp.deepDetails.imageRun.status.preview", "preview"],
  failed: ["ui.slurp.deepDetails.imageRun.status.failed", "failed"],
};

/**
 * Deep details: everything that flowed into one post, as numbered steps in the order they ran —
 * from the plan and the draws to the literal prompt, the model's raw answer, and every image run.
 * Missing steps say "Not recorded"; nothing is filled in from today's settings.
 */
export function SlpDeepDetailsModal({ postId, open, onClose }: { postId: string; open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const label = (key: string, defaultValue: string) => t(key, { defaultValue });
  const named = (entry: Label | undefined, fallback: string) =>
    entry ? t(entry[0], { defaultValue: entry[1] }) : fallback;
  const wide = useSlpMediaQuery("(min-width: 768px)");
  const query = useQuery({
    queryKey: [...slpKeys.noodlerRoot(), "deep-details", postId],
    queryFn: () => api.get<SlpDeepDetailsResponse>(`/slurp2/slurp/posts/${encodeURIComponent(postId)}/deep-details`),
    enabled: open,
  });
  const data = query.data;
  const details = data?.details ?? null;
  const imageRuns = details?.imageRuns ?? [];
  const recorded = details ? "done" : "missing";
  const [view, setView] = useState<DeepView | null>(null);
  const [runChoice, setRunChoice] = useState<number | null>(null);
  const runIndex = runChoice ?? imageRuns.length - 1;
  const graph = data ? buildSlpDeepDetailsFlow(t, data, imageRuns[runIndex] ?? null, i18n.language) : null;
  // Phones read the summary; the Flowchart and Canvas need the width of a tablet or a desktop.
  const views: DeepView[] = wide && graph ? ["summary", "flow", "canvas", "data"] : ["summary", "data"];
  const shownView: DeepView = view && views.includes(view) ? view : wide && graph ? "flow" : "summary";
  const retrying = query.isPending && query.failureCount > 0;
  const cost = slpDeepDetailsCost(details);

  return (
    <SlpDeepDetailsFrame open={open} onClose={onClose}>
      {query.isPending ? (
        <SlpSkeleton
          shape="rows"
          count={5}
          waitText={retrying ? t("ui.slurp.deepDetails.retrying", { defaultValue: "Retrying…" }) : undefined}
        />
      ) : query.isError || !data ? (
        <SlpErrorState
          title={t("ui.slurp.deepDetails.loadError", { defaultValue: "Could not load this post's details." })}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div className="space-y-4 text-sm">
          <header className="space-y-1">
            <p className={`${SLP_TYPE.meta} text-[var(--slurp-muted)]`}>
              {data.creator.displayName} · @{data.creator.handle} ·{" "}
              <SlpTimestamp value={data.post.createdAt} tappable />
            </p>
            <h3 className={`${SLP_TYPE.title} line-clamp-3 text-balance`}>
              {data.post.title || data.post.content.slice(0, 160)}
            </h3>
            {details && (
              <p className={`${SLP_TYPE.meta} text-[var(--slurp-muted)]`}>
                {[
                  details.model.model,
                  t("ui.slurp.deepDetails.attempts", { count: details.attempts }),
                  cost && t("ui.slurp.deepDetails.aiCalls", { count: cost.total }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </header>

          {!details && (
            <p className={`${SLP_TYPE.meta} text-[var(--slurp-muted)]`}>
              {t("ui.slurp.deepDetails.notRecorded", {
                defaultValue:
                  "This post was written before Slurp recorded deep details, or by hand. Its stored plan, tags, and numbers are below.",
              })}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <SlpSegment
              label={label("ui.slurp.deepDetails.view.label", "View")}
              options={views.map((value) => ({ value, label: named(VIEW_LABEL[value], value) }))}
              value={shownView}
              onChange={setView}
            />
            <div className="flex flex-wrap items-center gap-2">
              {imageRuns.length > 1 && (shownView === "flow" || shownView === "canvas") && (
                <label className="flex items-center gap-2 text-xs font-semibold">
                  {label("ui.slurp.deepDetails.imageRun.label", "Image run")}
                  <select
                    value={runIndex}
                    onChange={(event) => setRunChoice(Number(event.target.value))}
                    className="min-h-9 rounded-full bg-[var(--slurp-surface-raised)] px-3 text-xs"
                  >
                    {imageRuns.map((run, index) => (
                      <option key={`${run.startedAt}-${index}`} value={index}>
                        {t("ui.slurp.deepDetails.imageRun.option", {
                          defaultValue: "{{number}} of {{total}} · {{trigger}} · {{status}}",
                          number: index + 1,
                          total: imageRuns.length,
                          trigger: named(RUN_TRIGGER[run.trigger], run.trigger),
                          status: named(RUN_STATUS[run.result.status], run.result.status),
                        })}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <CopyButton
                value={JSON.stringify(data, null, 2)}
                label={t("ui.slurp.deepDetails.copyAll", { defaultValue: "Copy all as JSON" })}
              />
            </div>
          </div>

          {shownView === "summary" && <SlpDeepDetailsSummary data={data} />}
          {graph && shownView === "flow" && <SlpDeepDetailsFlow graph={graph} />}
          {graph && shownView === "canvas" && <SlpDeepDetailsCanvas graph={graph} />}

          {shownView === "data" && (
            <>
              <Section
                title={label("ui.slurp.deepDetails.section.whyThisPost", "Why this post")}
                step={1}
                status={data.plan || details ? "done" : "missing"}
              >
                <Rows
                  rows={[
                    [
                      label("ui.slurp.deepDetails.row.plan", "Plan"),
                      data.plan ? `${data.plan.workflow} · ${data.plan.id}` : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.planned", "Planned"),
                      data.plan ? formatTime(data.plan.plannedAt) : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.due", "Due"),
                      data.plan?.dueAt ? formatTime(data.plan.dueAt) : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.completed", "Completed"),
                      data.plan?.completedAt ? formatTime(data.plan.completedAt) : null,
                    ],
                    [label("ui.slurp.deepDetails.row.scheduledSlot", "Scheduled slot"), data.plan?.slotId ?? null],
                    [
                      label("ui.slurp.deepDetails.row.answersRequest", "Answers request"),
                      data.plan?.sourceEventId ?? null,
                    ],
                    [label("ui.slurp.deepDetails.row.promisedSubject", "Promised subject"), data.plan?.topic ?? null],
                    [label("ui.slurp.deepDetails.row.playerDirection", "Player direction"), details?.direction ?? null],
                    [label("ui.slurp.deepDetails.row.campaign", "Campaign"), details?.plan.campaignId ?? null],
                    [
                      label("ui.slurp.deepDetails.row.shoot", "Shoot"),
                      details?.plan.shootId ?? str(data.post.metadata.shootId),
                    ],
                    [
                      label("ui.slurp.deepDetails.row.reusedPictureFrom", "Reused picture from"),
                      details?.plan.reusedFromPostId ?? str(data.post.metadata.reusedFromPostId),
                    ],
                    [
                      label("ui.slurp.deepDetails.row.subscribersAskedFor", "Subscribers asked for"),
                      details?.plan.demandTopic ?? null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.project", "Project"),
                      details?.plan.project
                        ? `${details.plan.project.title}${details.plan.project.chapter ? ` · ${details.plan.project.chapter}` : ""}`
                        : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.postNumber", "Post number"),
                      details ? String(details.sequence + 1) : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.written", "Written"),
                      details ? formatTime(details.generatedAt) : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.publishes", "Publishes"),
                      details?.publicationTime ? formatTime(details.publicationTime) : null,
                    ],
                  ]}
                />
              </Section>

              {details && (
                <Section
                  title={label("ui.slurp.deepDetails.section.theAngle", "The angle")}
                  step={2}
                  status={details.angle ? "done" : "skipped"}
                >
                  <Rows
                    rows={[
                      [label("ui.slurp.deepDetails.row.place", "Place"), details.angle?.place ?? null],
                      [label("ui.slurp.deepDetails.row.moment", "Moment"), details.angle?.moment ?? null],
                      [label("ui.slurp.deepDetails.row.company", "Company"), details.angle?.company ?? null],
                      [
                        label("ui.slurp.deepDetails.row.framing", "Framing"),
                        details.camera ? null : (details.angle?.framing ?? null),
                      ],
                      [label("ui.slurp.deepDetails.row.camera", "Camera"), details.camera],
                      // The drawn composition tag leads the camera phrase the image brief received.
                      [
                        label("ui.slurp.deepDetails.row.shot", "Shot"),
                        details.camera ? (details.visualBrief?.camera ?? null) : null,
                      ],
                      [label("ui.slurp.deepDetails.row.effort", "Effort"), details.effort],
                      [label("ui.slurp.deepDetails.row.planner", "Planner"), details.planner?.mode ?? null],
                      [
                        label("ui.slurp.deepDetails.row.heat", "Heat"),
                        details.planner?.heat
                          ? t("ui.slurp.deepDetails.value.heatDial", {
                              defaultValue: "{{planned}} (dial: {{dial}})",
                              planned: details.planner.heat.planned,
                              dial: details.planner.heat.dial,
                            })
                          : null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.beat", "Beat"),
                        details.planner?.beat ? `${details.planner.beat.type}: ${details.planner.beat.line}` : null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.anchor", "Anchor"),
                        details.planner?.beat
                          ? `${details.planner.beat.anchorKind}: ${details.planner.beat.anchor}`
                          : null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.cast", "Cast"),
                        details.planner?.beat
                          ? details.planner.beat.cast.join(", ") ||
                            label("ui.slurp.deepDetails.value.noNamedPeople", "no named people")
                          : null,
                      ],
                      [label("ui.slurp.deepDetails.row.beatPlace", "Beat place"), details.planner?.beat?.place ?? null],
                      [
                        label("ui.slurp.deepDetails.row.callback", "Callback"),
                        details.planner?.beat?.reference
                          ? `${details.planner.beat.reference.kind}: ${details.planner.beat.reference.text}`
                          : null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.claimCheck", "Claim check"),
                        details.planner?.claimCheck
                          ? details.planner.claimCheck.ok
                            ? details.planner.claimCheck.revised
                              ? label(
                                  "ui.slurp.deepDetails.value.claimPassedAfterRevision",
                                  "passed after one revision",
                                )
                              : label("ui.slurp.deepDetails.value.claimPassed", "passed")
                            : t("ui.slurp.deepDetails.value.claimProblems", {
                                defaultValue: "{{verdict}}: {{problems}}",
                                verdict: details.planner.claimCheck.revised
                                  ? label("ui.slurp.deepDetails.value.claimStillOff", "still off after revision")
                                  : label("ui.slurp.deepDetails.value.claimMismatch", "mismatch"),
                                problems: details.planner.claimCheck.problems.join("; "),
                              })
                          : null,
                      ],
                    ]}
                  />
                </Section>
              )}

              {details && (
                <Section
                  title={label("ui.slurp.deepDetails.section.creatorStrategy", "Creator strategy")}
                  step={3}
                  status={recorded}
                >
                  <Rows
                    rows={[
                      [label("ui.slurp.deepDetails.row.productionStyle", "Production style"), details.strategy.style],
                      [
                        label("ui.slurp.deepDetails.row.skippedPosts", "Skipped posts"),
                        formatRate(details.strategy.skipRate),
                      ],
                      [
                        label("ui.slurp.deepDetails.row.postsWithoutPictures", "Posts without pictures"),
                        formatRate(details.strategy.textOnlyRate),
                      ],
                    ]}
                  />
                  <WeightBars weights={details.strategy.intentWeights} highlight={details.plan.intent} />
                </Section>
              )}

              {details && (
                <Section
                  title={label("ui.slurp.deepDetails.section.writingModel", "Writing model")}
                  step={4}
                  status={details.attempts > 1 ? "retried" : "done"}
                >
                  <Rows
                    rows={[
                      [label("ui.slurp.deepDetails.row.provider", "Provider"), details.model.provider],
                      [label("ui.slurp.deepDetails.row.model", "Model"), details.model.model],
                      [
                        label("ui.slurp.deepDetails.row.temperature", "Temperature"),
                        details.model.temperature?.toString() ?? null,
                      ],
                      [label("ui.slurp.deepDetails.row.topP", "Top P"), details.model.topP?.toString() ?? null],
                      [
                        label("ui.slurp.deepDetails.row.maxTokens", "Max tokens"),
                        details.model.maxTokens?.toString() ?? null,
                      ],
                      [label("ui.slurp.deepDetails.row.attempts", "Attempts"), String(details.attempts)],
                      [
                        label("ui.slurp.deepDetails.row.modelWroteImagePrompt", "Model wrote the image prompt"),
                        details.askedModelForImagePrompt
                          ? label("ui.slurp.deepDetails.value.yes", "yes")
                          : label("ui.slurp.deepDetails.value.briefedFromSituation", "no, briefed from the situation"),
                      ],
                    ]}
                  />
                </Section>
              )}

              {details && (
                <Section
                  title={label("ui.slurp.deepDetails.section.writingPrompt", "Writing prompt")}
                  step={5}
                  status="done"
                  action={
                    <CopyButton
                      value={details.messages.map((m) => `# ${m.role}\n${m.content}`).join("\n\n")}
                      label={label("ui.slurp.deepDetails.copyPrompt", "Copy prompt")}
                    />
                  }
                >
                  <div className="space-y-3">
                    {details.messages.map((message, index) => (
                      <PromptMessage key={index} role={message.role} content={message.content} />
                    ))}
                  </div>
                </Section>
              )}

              {details && (
                <Section title={label("ui.slurp.deepDetails.section.theDraft", "The draft")} step={6} status="done">
                  <Rows
                    rows={[
                      [label("ui.slurp.deepDetails.row.title", "Title"), details.modelOutput.title],
                      [label("ui.slurp.deepDetails.row.content", "Content"), details.modelOutput.content],
                      [label("ui.slurp.deepDetails.row.imagePrompt", "Image prompt"), details.modelOutput.imagePrompt],
                      [
                        label("ui.slurp.deepDetails.row.scenePlan", "Scene plan"),
                        details.modelOutput.scene ? JSON.stringify(details.modelOutput.scene, null, 2) : null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.requestedWardrobe", "Requested wardrobe"),
                        details.wardrobeSelection?.requestedId ?? null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.selectedWardrobe", "Selected wardrobe"),
                        details.wardrobeSelection?.selectedId ?? null,
                      ],
                      [
                        label("ui.slurp.deepDetails.row.wardrobeFallback", "Wardrobe fallback"),
                        details.wardrobeSelection?.fallback ? label("ui.slurp.deepDetails.value.yes", "yes") : null,
                      ],
                    ]}
                  />
                  <Block
                    label={label("ui.slurp.deepDetails.rawResponse", "Raw response")}
                    text={details.rawResponse}
                    collapsed
                  />
                </Section>
              )}

              <Section
                title={label("ui.slurp.deepDetails.section.imageBrief", "Image brief")}
                step={details ? 7 : undefined}
                status={details?.imageBrief ? "done" : "missing"}
              >
                <Rows
                  rows={[
                    [label("ui.slurp.deepDetails.row.imageBrief", "Image brief"), details?.imageBrief ?? null],
                    [
                      label("ui.slurp.deepDetails.row.typedVisualBrief", "Typed visual brief"),
                      details?.visualBrief ? JSON.stringify(details.visualBrief, null, 2) : null,
                    ],
                  ]}
                />
              </Section>

              {imageRuns.length > 0 ? (
                <SlpDeepDetailsImageRuns runs={imageRuns} firstStep={8} imageUrl={data.post.imageUrl} />
              ) : (
                details && (
                  <p className="text-xs leading-5 text-[var(--muted-foreground)]">
                    {t("ui.slurp.deepDetails.imageRunsNotRecorded", {
                      defaultValue:
                        "Image settings, the prompt rewrite, and provider attempts were not recorded for this post. Posts made after this update record every image run.",
                    })}
                  </p>
                )
              )}

              <Section title={label("ui.slurp.deepDetails.section.thePictureNow", "The picture now")}>
                <Rows
                  rows={[
                    [
                      label("ui.slurp.deepDetails.row.finalProviderPrompt", "Final provider prompt"),
                      imageRuns.length > 0 ? null : (details?.providerPrompt ?? null),
                    ],
                    [label("ui.slurp.deepDetails.row.storedImagePrompt", "Stored image prompt"), data.post.imagePrompt],
                    [label("ui.slurp.deepDetails.row.provider", "Provider"), str(data.post.metadata.imageProvider)],
                    [label("ui.slurp.deepDetails.row.imageModel", "Image model"), str(data.post.metadata.imageModel)],
                    [
                      label("ui.slurp.deepDetails.row.styleProfile", "Style profile"),
                      str(data.post.metadata.imageStyleProfileId),
                    ],
                    [
                      label("ui.slurp.deepDetails.row.generationFailed", "Generation failed"),
                      data.post.metadata.imageGenerationFailed === true
                        ? (str(data.post.metadata.imageGenerationError) ??
                          label("ui.slurp.deepDetails.value.yes", "yes"))
                        : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.attachments", "Attachments"),
                      data.post.images.length > 1 ? String(data.post.images.length) : null,
                    ],
                  ]}
                />
                {data.post.images.slice(1).map((image) => (
                  <Block
                    key={image.position}
                    label={t("ui.slurp.deepDetails.picturePrompt", {
                      defaultValue: "Picture {{number}} prompt",
                      number: image.position + 1,
                    })}
                    text={image.imagePrompt ?? "—"}
                  />
                ))}
              </Section>

              <Section title={label("ui.slurp.deepDetails.section.sinceItWentUp", "Since it went up")}>
                <Rows
                  rows={[
                    [label("ui.slurp.deepDetails.row.likes", "Likes"), String(data.stats.likes)],
                    [label("ui.slurp.deepDetails.row.replies", "Replies"), String(data.stats.replies)],
                    [label("ui.slurp.deepDetails.row.unlocks", "Unlocks"), String(data.stats.unlocks)],
                    [
                      label("ui.slurp.deepDetails.row.lastEdited", "Last edited"),
                      data.post.updatedAt !== data.post.createdAt ? formatTime(data.post.updatedAt) : null,
                    ],
                  ]}
                />
                {data.links.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-[var(--muted-foreground)]">
                    {data.links.map((link, index) => (
                      <li key={index} className="break-all">
                        {link.fromType} {link.fromId} —{link.relation}→ {link.toType} {link.toId}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title={label("ui.slurp.deepDetails.section.tagsAndMetadata", "Tags and metadata")}>
                <Rows
                  rows={Object.entries(data.post.metadata).map(([key, value]) => [
                    key,
                    typeof value === "string" ? value : JSON.stringify(value),
                  ])}
                  mono
                />
              </Section>
            </>
          )}
        </div>
      )}
    </SlpDeepDetailsFrame>
  );
}

/** The Deep details window itself, shared by a post's details and a message's. */
export function SlpDeepDetailsFrame({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("ui.slurp.deepDetails.title", { defaultValue: "Deep details" })}
      width="max-w-4xl"
      mobileFullscreen
      panelClassName="noodle-icon-scope"
      // Opaque: the feed must not ghost through a full-screen panel.
      panelStyle={getSlpAccentStyle(SLP_PINK, {
        background: "var(--slurp-surface)",
        color: "var(--slurp-text)",
        "--background": "var(--slurp-surface)",
        "--foreground": "var(--slurp-text)",
        "--muted-foreground": "var(--slurp-muted)",
        "--accent": "color-mix(in srgb, var(--noodle-accent) 12%, transparent)",
      })}
    >
      {children}
    </Modal>
  );
}

/** One chat message, split at its markdown headings so each part of the prompt reads on its own. */
export function PromptMessage({ role, content }: { role: string; content: string }) {
  const { t } = useTranslation();
  const parts = content.split(/\n(?=#{1,2} )/u);
  return (
    <div className="overflow-hidden rounded-lg bg-[var(--slurp-canvas)]">
      <p className="flex items-center justify-between border-b border-[var(--noodle-divider)] px-3 py-2 text-xs font-bold">
        {role}
        <span className="font-normal tabular-nums text-[var(--muted-foreground)]">
          {t("ui.slurp.deepDetails.characters", { count: content.length })}
        </span>
      </p>
      <div className="divide-y divide-[var(--noodle-divider)]">
        {parts.map((part, index) => {
          const heading = /^#{1,2} (.+)$/mu.exec(part.split("\n")[0] ?? "");
          const body = heading ? part.split("\n").slice(1).join("\n") : part;
          return (
            <div key={index} className="px-3 py-2.5">
              {heading && <p className="mb-1 text-xs font-bold text-[var(--noodle-accent-foreground)]">{heading[1]}</p>}
              <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-5 text-[var(--foreground)]">
                {body.trim()}
              </pre>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeightBars({ weights, highlight }: { weights: Record<string, number>; highlight: string | null }) {
  const { t } = useTranslation();
  const entries = Object.entries(weights);
  if (entries.length === 0) return null;
  const max = Math.max(...entries.map(([, weight]) => weight), 1);
  return (
    <div className="mt-3 space-y-1.5">
      <p className="text-xs font-semibold text-[var(--muted-foreground)]">
        {t("ui.slurp.deepDetails.intentWeights", { defaultValue: "Saved intent weights" })}
      </p>
      {entries.map(([intent, weight]) => (
        <div key={intent} className="grid grid-cols-[8rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-xs">
          <span className={intent === highlight ? "font-bold text-[var(--noodle-accent-foreground)]" : ""}>
            {intent}
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-[var(--slurp-canvas)]">
            <span
              className="block h-full rounded-full bg-[var(--noodle-accent)]"
              style={{ width: `${(weight / max) * 100}%` }}
            />
          </span>
          <span className="text-end tabular-nums text-[var(--muted-foreground)]">{weight}</span>
        </div>
      ))}
    </div>
  );
}
