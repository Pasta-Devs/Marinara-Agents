import type {
  SlpDeepDetailsImageRun,
  SlpDeepDetailsRecord,
  SlpDeepDetailsResponse,
} from "../../../../../shared/src/slp/slp-deep-details.js";
import { formatFullTime } from "../../base/ui/slp-date-time";
import type { SlpFlowNode } from "./slp-deep-details-flow";
import { builders, chat, modelLabel, ROW } from "./slp-deep-details-flow-rows";
import { slpEnhanceChanges } from "./slp-deep-details-story-rows";
import { slpWord, str, type SlpLabel as Label, type SlpLocalize as Localize } from "./slp-deep-details-text";
import type { SlpStepStatus } from "./SlpDeepDetailsParts";

/* The picture's steps in Deep details' flowchart, or the reason a post has none. */

const VIEWPOINT_FAMILY: Record<string, Label> = {
  tags: ["ui.slurp.deepDetails.flow.viewpoint.tags", "in tag words for a tag model"],
  e621: ["ui.slurp.deepDetails.flow.viewpoint.e621", "in e621 tags for a drawn furry"],
  natural: ["ui.slurp.deepDetails.flow.viewpoint.natural", "in plain words"],
};

const REWRITE_OUTCOME: Record<SlpDeepDetailsImageRun["rewrite"]["status"], Label> = {
  skipped: ["ui.slurp.deepDetails.value.rewriteNotRun", "Not run"],
  accepted: ["ui.slurp.deepDetails.flow.rewrite.outcome.accepted", "Used, then styled again"],
  rejected: ["ui.slurp.deepDetails.flow.rewrite.outcome.rejected", "Discarded"],
  failed: ["ui.slurp.deepDetails.flow.rewrite.outcome.failed", "No answer"],
};

const REWRITE_STATUS: Record<SlpDeepDetailsImageRun["rewrite"]["status"], SlpStepStatus> = {
  skipped: "skipped",
  accepted: "done",
  rejected: "rejected",
  failed: "failed",
};

/** Each appearance source: its name and what it means. */
const APPEARANCE_SOURCE: Record<SlpDeepDetailsImageRun["appearance"]["source"], [Label, Label]> = {
  stage: [
    ["ui.slurp.deepDetails.imageRun.appearance.stage", "Creator stage appearance"],
    ["ui.slurp.deepDetails.flow.appearance.note.stage", "Written on the Creator profile."],
  ],
  "source-card": [
    ["ui.slurp.deepDetails.imageRun.appearance.sourceCard", "Linked card appearance"],
    [
      "ui.slurp.deepDetails.flow.appearance.note.sourceCard",
      "Taken from the linked character card; clothes are removed.",
    ],
  ],
  reference: [
    ["ui.slurp.deepDetails.imageRun.appearance.reference", "Reference appearance block"],
    ["ui.slurp.deepDetails.flow.appearance.note.reference", "Built from the linked card for the reference images."],
  ],
  none: [
    ["ui.slurp.deepDetails.flow.appearance.none", "None"],
    [
      "ui.slurp.deepDetails.flow.appearance.note.none",
      "The picture has no written look, so the image model invents one.",
    ],
  ],
};

const STYLE_CHOSEN_BY: Record<SlpDeepDetailsImageRun["styleProfile"]["chosenBy"], Label> = {
  creator: ["ui.slurp.deepDetails.flow.styleProfile.note.creator", "Chosen on the Creator."],
  slurp: ["ui.slurp.deepDetails.flow.styleProfile.note.slurp", "Chosen in Slurp settings."],
  none: ["ui.slurp.deepDetails.flow.styleProfile.note.none", "The default profile."],
};

const SAVE_TITLE: Label = ["ui.slurp.deepDetails.flow.result.title", "Save the picture"];
const DRAW_TITLE: Label = ["ui.slurp.deepDetails.flow.provider.title", "Draw the picture"];
const FILE_NOTE: Label = [
  "ui.slurp.deepDetails.flow.result.note.file",
  "Private Creator media, served only through the post.",
];
const SAVE_WHAT: Label = [
  "ui.slurp.deepDetails.flow.result.what",
  "The picture is stored in the Creator's private media folder and linked to the post.",
];
const SAVE_WHY: Label = [
  "ui.slurp.deepDetails.flow.result.why",
  "Locked posts must never leak through the public gallery.",
];
const NO_PICTURE: Label = ["ui.slurp.deepDetails.value.noPicture", "No picture"];
const NOT_RECORDED: Label = ["ui.slurp.deepDetails.status.missing", "Not recorded"];

export function imageNodes(
  t: Localize,
  run: SlpDeepDetailsImageRun,
  brief: string | null,
  start: number,
  locale: string,
): SlpFlowNode[] {
  const { say, row, fact, chars, messages } = builders(t);
  const style = run.styleProfile;
  const lastAttempt = run.attempts.at(-1);
  const failures = run.attempts.filter((attempt) => !attempt.ok).length;
  const servedBy = run.attempts.find((attempt) => attempt.servedBy)?.servedBy;
  const effective = run.attempts.find((attempt) => attempt.effectivePrompt)?.effectivePrompt;
  const lastError = [...run.attempts].reverse().find((attempt) => attempt.error)?.error ?? null;
  // A stored source outside the known set shows as recorded instead of throwing.
  const appearance = APPEARANCE_SOURCE[run.appearance.source];
  const appearanceLabel = appearance ? say(...appearance[0]) : run.appearance.source;
  const appearanceNote = appearance ? say(...appearance[1]) : undefined;
  const styleText = [style.styleText, style.positiveTags].filter(Boolean).join("\n");
  const accepted = run.rewrite.status === "accepted";
  const chosen = accepted ? run.rewrite.output : run.styledPrompt;
  const changes = slpEnhanceChanges(run, 12);
  const connection = modelLabel(run.connection.model, run.connection.name ?? run.connection.id);
  const rewriteModel = run.rewrite.model
    ? modelLabel(run.rewrite.model.model, run.rewrite.model.connectionName ?? run.rewrite.model.connectionId)
    : null;
  return [
    {
      id: "appearance",
      kind: "input",
      lane: "image",
      title: say("ui.slurp.deepDetails.section.appearance", "Appearance"),
      status: run.appearance.source === "none" ? "skipped" : "done",
      model: null,
      inputs: [],
      outputs: [
        fact(ROW.source, appearanceLabel, appearanceNote),
        row(ROW.look, run.appearance.text, {
          note: say("ui.slurp.deepDetails.flow.appearance.note.look", "Put first in the prompt, word for word."),
        }),
        fact(
          ROW.referenceImages,
          run.settings.avatarReferences ? String(run.referenceImages) : say("ui.slurp.deepDetails.value.off", "off"),
          say(
            "ui.slurp.deepDetails.flow.appearance.note.referenceImages",
            "Avatar pictures sent to the provider when it supports them.",
          ),
        ),
      ],
      what: say("ui.slurp.deepDetails.flow.appearance.what", "The written look of the Creator: body, face, and hair."),
      why: say(
        "ui.slurp.deepDetails.flow.appearance.why",
        "It keeps the Creator recognisable. The scene decides the clothes.",
      ),
      details: [],
      column: start,
    },
    {
      id: "template",
      kind: "step",
      lane: "image",
      title: say("ui.slurp.deepDetails.flow.template.title", "Fill the image template"),
      status: run.templatePrompt ? "done" : "missing",
      model: null,
      inputs: [
        row(ROW.imageBrief, brief, {
          note: say("ui.slurp.deepDetails.flow.template.note.imageBrief", "Becomes the scene part of the prompt."),
        }),
        fact(
          ROW.template,
          say("ui.slurp.deepDetails.flow.template.imagePostTemplate", "Image post template"),
          say("ui.slurp.deepDetails.flow.template.note.template", "Decides the order and wording around the brief."),
        ),
        fact(
          ROW.imageInstructions,
          say("ui.slurp.deepDetails.flow.template.instructions", "Slurp and connection image instructions"),
          say("ui.slurp.deepDetails.flow.template.note.imageInstructions", "Added to the template."),
        ),
        row(ROW.look, run.appearance.text, {
          note: say("ui.slurp.deepDetails.flow.template.note.look", "Leads the prompt."),
        }),
      ],
      outputs: [row(ROW.templatePrompt, run.templatePrompt, { value: chars(run.templatePrompt) })],
      what: say(
        "ui.slurp.deepDetails.flow.template.what",
        "Slurp renders the image template: the look first, then the brief, then your image instructions. Personality is left out.",
      ),
      why: say(
        "ui.slurp.deepDetails.flow.template.why",
        "Image models weigh the start of a prompt most, so the right person comes first. Personality words cannot be drawn.",
      ),
      details: [],
      column: start,
    },
    {
      id: "style-profile",
      kind: "input",
      lane: "image",
      title: say(...ROW.styleProfile),
      status: style.name ? "done" : "missing",
      model: null,
      inputs: [],
      outputs: [
        fact(ROW.profile, style.name || null, slpWord(t, STYLE_CHOSEN_BY[style.chosenBy], undefined)),
        row(ROW.styleText, style.styleText, {
          note: say(
            "ui.slurp.deepDetails.flow.styleProfile.note.styleText",
            "Added to the prompt and given to the rewrite as guidance.",
          ),
        }),
        row(ROW.tags, style.positiveTags, {
          note: say("ui.slurp.deepDetails.flow.styleProfile.note.tags", "Added to the prompt."),
        }),
        row(ROW.negativeTags, style.negativeTags, {
          note: say("ui.slurp.deepDetails.flow.styleProfile.note.negativeTags", "Added to the negative prompt."),
        }),
      ],
      what: say("ui.slurp.deepDetails.flow.styleProfile.what", "The art direction saved in the image settings."),
      why: say(
        "ui.slurp.deepDetails.flow.styleProfile.why",
        "The style belongs to your settings, not to a model, so Slurp applies it again after any rewrite.",
      ),
      details: [],
      column: start + 1,
    },
    {
      id: "style",
      kind: "step",
      lane: "image",
      title: say("ui.slurp.deepDetails.flow.style.title", "Apply the style"),
      status: run.styledPrompt ? "done" : "missing",
      model: null,
      inputs: [
        row(ROW.templatePrompt, run.templatePrompt, { value: chars(run.templatePrompt) }),
        row(ROW.style, styleText, { value: style.name || null }),
      ],
      outputs: [
        row(ROW.styledPrompt, run.styledPrompt, {
          value: chars(run.styledPrompt),
          note: say("ui.slurp.deepDetails.flow.style.note.styledPrompt", "Sent instead when the rewrite is not used."),
        }),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.style.what",
        "The compiler adds the profile's style text and tags. Words the prompt already has are not added twice.",
      ),
      why: say("ui.slurp.deepDetails.flow.style.why", "Every picture of this Creator gets the same look."),
      details: [],
      column: start + 1,
    },
    {
      id: "rewrite",
      kind: "model",
      lane: "image",
      title: say("ui.slurp.deepDetails.flow.rewrite.title", "Rewrite the prompt"),
      status: REWRITE_STATUS[run.rewrite.status],
      model: rewriteModel,
      inputs: [
        row(ROW.draft, run.rewrite.input, {
          value: chars(run.rewrite.input),
          note: say("ui.slurp.deepDetails.flow.rewrite.note.draft", "The styled brief to rewrite."),
        }),
        fact(
          ROW.connection,
          run.rewrite.model ? rewriteModel : run.rewrite.status === "skipped" ? null : say(...NOT_RECORDED),
        ),
        fact(
          ROW.rewriteRules,
          run.rewrite.status === "skipped"
            ? null
            : say("ui.slurp.deepDetails.flow.rewrite.instruction", "Image interpretation instruction"),
        ),
        row(ROW.chat, run.rewrite.messages ? chat(run.rewrite.messages) : null, {
          value: run.rewrite.messages ? messages(run.rewrite.messages.length) : null,
          note: say(
            "ui.slurp.deepDetails.flow.rewrite.note.chat",
            "Rules, the caption, the visual contract, the look, your instructions, and the style guidance.",
          ),
        }),
      ],
      outputs: [
        fact(ROW.outcome, slpWord(t, REWRITE_OUTCOME[run.rewrite.status], undefined)),
        fact(ROW.reason, run.rewrite.reason),
        fact(
          ROW.added,
          changes?.added.join(", ") || null,
          say("ui.slurp.deepDetails.flow.rewrite.note.added", "Prompt parts the enhance step put in."),
        ),
        fact(
          ROW.leftOut,
          changes?.dropped.join(", ") || null,
          say("ui.slurp.deepDetails.flow.rewrite.note.leftOut", "Prompt parts the enhance step dropped."),
        ),
        row(ROW.answer, run.rewrite.output, { value: chars(run.rewrite.output) }),
      ],
      what:
        run.rewrite.status === "skipped"
          ? say(
              "ui.slurp.deepDetails.flow.rewrite.whatSkipped",
              "Skipped: interpretation is off, or a reviewed prompt was used as is.",
            )
          : say(
              "ui.slurp.deepDetails.flow.rewrite.what",
              "A text model rewrites everything above into one provider-ready prompt. Slurp discards the answer when it copies private text, breaks the content level, or is empty.",
            ),
      why: say(
        "ui.slurp.deepDetails.flow.rewrite.why",
        "Image models follow a short, ordered prompt better than a filled template.",
      ),
      details: [],
      column: start + 2,
    },
    {
      id: "final",
      kind: "step",
      lane: "image",
      title: say("ui.slurp.deepDetails.flow.final.title", "Assemble the final prompt"),
      status: run.finalPrompt ? "done" : "missing",
      model: null,
      inputs: [
        row(accepted ? ROW.rewriteStyledAgain : ROW.styledTemplate, chosen, {
          value: chars(chosen),
          note: accepted
            ? say("ui.slurp.deepDetails.flow.final.note.rewriteWon", "The rewrite won.")
            : say(
                "ui.slurp.deepDetails.flow.final.note.styledTemplate",
                "The rewrite was not used, so the styled template is capped and sent.",
              ),
        }),
        row(ROW.look, run.appearance.source === "none" ? null : run.appearance.text, {
          note: say("ui.slurp.deepDetails.flow.final.note.look", "Added again if the text above lost it."),
        }),
      ],
      outputs: [
        row(ROW.finalPrompt, run.finalPrompt, {
          value: chars(run.finalPrompt),
          note: say("ui.slurp.deepDetails.flow.final.note.finalPrompt", "Handed to the image connection."),
        }),
        row(ROW.negativePrompt, run.negativePrompt, {
          note: say(
            "ui.slurp.deepDetails.flow.final.note.negativePrompt",
            "Style negatives and content-level negatives, merged.",
          ),
        }),
        fact(
          ROW.viewpoint,
          run.viewpoint?.phrase ?? null,
          run.viewpoint
            ? say("ui.slurp.deepDetails.flow.final.note.viewpoint", "Kept word for word, {{family}}.", {
                family:
                  slpWord(t, VIEWPOINT_FAMILY[run.viewpoint.family], null) ??
                  say("ui.slurp.deepDetails.flow.viewpoint.other", "for this model"),
              })
            : undefined,
        ),
        fact(ROW.size, run.size.width && run.size.height ? `${run.size.width} × ${run.size.height}` : null),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.final.what",
        "Slurp takes the winning text, makes sure the look is in it, and merges the negative prompts.",
      ),
      why: say("ui.slurp.deepDetails.flow.final.why", "One exact prompt, which you can compare with the picture."),
      details: [],
      column: start + 3,
    },
    {
      id: "provider",
      kind: "model",
      lane: "image",
      title: say(...DRAW_TITLE),
      status:
        run.attempts.length === 0
          ? run.result.status === "preview"
            ? "skipped"
            : "missing"
          : lastAttempt?.ok
            ? failures > 0 || servedBy
              ? "retried"
              : "done"
            : "failed",
      model: connection,
      inputs: [
        fact(ROW.connection, connection),
        row(ROW.finalPrompt, run.finalPrompt, { value: chars(run.finalPrompt) }),
        row(ROW.negativePrompt, run.negativePrompt),
        fact(ROW.referenceImages, String(run.referenceImages)),
        fact(
          ROW.fallbackConnection,
          run.connection.fallback
            ? modelLabel(run.connection.fallback.model, run.connection.fallback.name)
            : run.connection.hasFallback
              ? say("ui.slurp.deepDetails.value.configured", "configured")
              : say("ui.slurp.deepDetails.value.none", "none"),
          say(
            "ui.slurp.deepDetails.flow.provider.note.fallbackConnection",
            "Used by the Engine when this connection fails.",
          ),
        ),
      ],
      outputs: [
        fact(
          ROW.attempts,
          run.attempts.length
            ? say("ui.slurp.deepDetails.flow.provider.attempts", "{{attempts}} ({{failed}} failed)", {
                attempts: run.attempts.length,
                failed: failures,
              })
            : null,
        ),
        fact(
          ROW.servedByFallback,
          servedBy ? modelLabel(servedBy.model, servedBy.name) : null,
          say("ui.slurp.deepDetails.flow.provider.note.servedByFallback", "The primary connection failed."),
        ),
        row(ROW.providerReceived, effective, {
          value: chars(effective),
          note: say(
            "ui.slurp.deepDetails.flow.provider.note.providerReceived",
            "The Engine changed the prompt for this provider.",
          ),
        }),
        row(ROW.lastError, lastError),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.provider.what",
        "Slurp sends the prompt, the negative prompt, the size, and any reference images to the image connection. A login error stops at once; other errors are retried.",
      ),
      why: say(
        "ui.slurp.deepDetails.flow.provider.why",
        "The image connection draws the picture. The fallback keeps a post from losing its picture to one outage.",
      ),
      details: run.attempts.map((attempt) => {
        const attemptLabel = { number: attempt.attempt, seconds: (attempt.durationMs / 1000).toFixed(1) };
        return {
          label: attempt.ok
            ? say(
                "ui.slurp.deepDetails.flow.attempt.succeeded",
                "Attempt {{number}} · succeeded · {{seconds}} s",
                attemptLabel,
              )
            : say(
                "ui.slurp.deepDetails.flow.attempt.failed",
                "Attempt {{number}} · failed · {{seconds}} s",
                attemptLabel,
              ),
          text: [
            say("ui.slurp.deepDetails.flow.attempt.started", "Started {{time}}", {
              time: formatFullTime(attempt.startedAt, locale) || attempt.startedAt,
            }),
            attempt.route === "host"
              ? say("ui.slurp.deepDetails.flow.attempt.routeHost", "Route: Engine image service")
              : say("ui.slurp.deepDetails.flow.attempt.routeBundled", "Route: bundled image service"),
            attempt.servedBy
              ? say("ui.slurp.deepDetails.imageRun.servedByFallback", "Served by fallback: {{connection}}", {
                  connection: modelLabel(attempt.servedBy.model, attempt.servedBy.name),
                })
              : "",
            attempt.error
              ? say("ui.slurp.deepDetails.flow.attempt.error", "Error: {{error}}", { error: attempt.error })
              : "",
          ]
            .filter(Boolean)
            .join("\n"),
        };
      }),
      column: start + 4,
    },
    {
      id: "result",
      kind: "step",
      lane: "image",
      title: say(...SAVE_TITLE),
      status: run.result.status === "failed" ? "failed" : run.result.status === "preview" ? "skipped" : "done",
      model: null,
      inputs: [],
      outputs: [
        fact(
          ROW.outcome,
          run.result.status === "saved"
            ? say("ui.slurp.deepDetails.value.pictureSaved", "Picture saved")
            : run.result.status === "preview"
              ? say("ui.slurp.deepDetails.flow.result.waitsForReview", "Prompt waits for your review")
              : say(...NO_PICTURE),
        ),
        fact(ROW.file, run.result.mediaPath, say(...FILE_NOTE)),
        row(ROW.error, run.result.error),
      ],
      what: say(...SAVE_WHAT),
      why: say(...SAVE_WHY),
      details: [],
      column: start + 5,
    },
  ];
}

const REUSE_KIND: Record<string, Label> = {
  existing_media: ["ui.slurp.deepDetails.flow.reuse.kind.existingMedia", "An earlier picture, posted again."],
  cropped_preview: [
    "ui.slurp.deepDetails.flow.reuse.kind.croppedPreview",
    "A cropped preview of an earlier picture, as a teaser.",
  ],
  story: ["ui.slurp.deepDetails.flow.reuse.kind.story", "An earlier picture, shown as a story."],
};

/**
 * The picture half of a post that has no recorded image run: a reused picture, a text-only post,
 * or a post drawn before runs were recorded. It shows what the post did keep and says plainly what
 * was never saved, instead of leaving the picture half of the chart empty.
 */
export function pictureWithoutRun(
  t: Localize,
  data: SlpDeepDetailsResponse,
  details: SlpDeepDetailsRecord,
  start: number,
): SlpFlowNode[] {
  const { say, row, fact, chars } = builders(t);
  const metadata = data.post.metadata;
  const reusedFrom = details.plan.reusedFromPostId ?? str(metadata.reusedFromPostId);
  const delivery = details.plan.delivery ?? "";
  const stored = row(ROW.storedImagePrompt, data.post.imagePrompt, {
    note: say("ui.slurp.deepDetails.flow.reuse.note.storedImagePrompt", "Saved on the post. A redraw starts from it."),
  });
  const hasPicture = Boolean(data.post.imageUrl);
  const failed = metadata.imageGenerationFailed === true;
  const result: SlpFlowNode = {
    id: "result",
    kind: "step",
    lane: "image",
    title: say(...SAVE_TITLE),
    status: hasPicture ? "done" : failed ? "failed" : "skipped",
    model: null,
    inputs: [],
    outputs: [
      fact(
        ROW.outcome,
        hasPicture
          ? say("ui.slurp.deepDetails.flow.result.hasPicture", "The post has a picture")
          : failed
            ? say(...NO_PICTURE)
            : say("ui.slurp.deepDetails.flow.result.notPlanned", "No picture was planned"),
      ),
      fact(ROW.file, str(metadata.noodlerMediaPath), say(...FILE_NOTE)),
      row(ROW.error, str(metadata.imageGenerationError)),
      fact(
        ROW.retriesSoFar,
        typeof metadata.imageRetryAttempts === "number" ? String(metadata.imageRetryAttempts) : null,
      ),
    ],
    what: say(...SAVE_WHAT),
    why: say(...SAVE_WHY),
    details: [],
    column: start + 2,
  };
  if (delivery === "text_only" && !hasPicture) {
    return [
      {
        ...result,
        id: "no-picture",
        title: say(...NO_PICTURE),
        status: "skipped",
        outputs: [
          fact(
            ROW.delivery,
            "text_only",
            say("ui.slurp.deepDetails.flow.noPicture.note.delivery", "The plan chose a text-only post."),
          ),
        ],
        what: say("ui.slurp.deepDetails.flow.noPicture.what", "Nothing is drawn for a text-only post."),
        why: say(
          "ui.slurp.deepDetails.flow.noPicture.why",
          "The Creator strategy's text-only rate makes some posts words only.",
        ),
        column: start,
      },
    ];
  }
  if (reusedFrom) {
    return [
      {
        id: "reuse",
        kind: "step",
        lane: "image",
        title: say("ui.slurp.deepDetails.flow.reuse.title", "Reuse an earlier picture"),
        status: "done",
        model: null,
        inputs: [
          fact(
            ROW.sourcePost,
            reusedFrom,
            say("ui.slurp.deepDetails.flow.reuse.note.sourcePost", "The post the picture comes from."),
          ),
        ],
        outputs: [
          fact(
            ROW.delivery,
            delivery || null,
            slpWord(t, REUSE_KIND[delivery], null) ??
              say("ui.slurp.deepDetails.flow.reuse.kind.other", "An earlier picture."),
          ),
          stored,
        ],
        what: say(
          "ui.slurp.deepDetails.flow.reuse.what",
          "Slurp takes a picture the Creator already posted. No image model runs, so no image prompt was written for this post.",
        ),
        why: say(
          "ui.slurp.deepDetails.flow.reuse.why",
          "Real creators repost and tease pictures they already have. It also saves a generation. Open the source post to see how its picture was made.",
        ),
        details: [],
        column: start,
      },
      { ...result, column: start + 1 },
    ];
  }
  const provider = str(metadata.imageProvider);
  const model = str(metadata.imageModel);
  return [
    {
      id: "final",
      kind: "step",
      lane: "image",
      title: say(...ROW.finalPrompt),
      status: details.providerPrompt ? "done" : "missing",
      model: null,
      inputs: [
        fact(
          ROW.earlierImageSteps,
          say(...NOT_RECORDED),
          say(
            "ui.slurp.deepDetails.flow.legacy.note.earlierImageSteps",
            "This post was made before Slurp recorded each image step.",
          ),
        ),
      ],
      outputs: [
        row(ROW.finalPrompt, details.providerPrompt, {
          value: chars(details.providerPrompt),
          note: say(
            "ui.slurp.deepDetails.flow.legacy.note.finalPrompt",
            "The exact prompt sent to the image connection.",
          ),
        }),
        stored,
      ],
      what: say(
        "ui.slurp.deepDetails.flow.legacy.finalWhat",
        "Only the final prompt and the stored draft were saved for this post. Posts made after this update record every image step.",
      ),
      why: say(
        "ui.slurp.deepDetails.flow.legacy.finalWhy",
        "Even without the steps, the final prompt shows what the image model was asked to draw.",
      ),
      details: [],
      column: start,
    },
    {
      id: "provider",
      kind: "model",
      lane: "image",
      title: say(...DRAW_TITLE),
      status: hasPicture ? "done" : failed ? "failed" : "missing",
      model: modelLabel(model, provider),
      inputs: [row(ROW.finalPrompt, details.providerPrompt, { value: chars(details.providerPrompt) })],
      outputs: [
        fact(ROW.styleProfile, str(metadata.imageStyleProfileId)),
        fact(ROW.attempts, say(...NOT_RECORDED)),
        row(ROW.error, str(metadata.imageGenerationError)),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.legacy.providerWhat",
        "The image connection drew the picture from the final prompt.",
      ),
      why: say(
        "ui.slurp.deepDetails.flow.legacy.providerWhy",
        "Provider, model, and style are what the post saved when it was drawn.",
      ),
      details: [],
      column: start + 1,
    },
    result,
  ];
}
