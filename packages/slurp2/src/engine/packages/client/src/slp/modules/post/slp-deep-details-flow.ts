import type {
  SlpDeepDetailsImageRun,
  SlpDeepDetailsRecord,
  SlpDeepDetailsResponse,
} from "../../../../../shared/src/slp/slp-deep-details.js";
import { formatFullTime } from "../../base/ui/slp-date-time";
import { formatSlpPercent } from "../../base/ui/slp-number-format";
import { imageNodes, pictureWithoutRun } from "./slp-deep-details-flow-image";
import { builders, chat, clip, modelLabel, ROW } from "./slp-deep-details-flow-rows";
import { mapOrigins, originTable } from "./slp-deep-details-origins";
import { buildSlpDeepDetailsStory, SLP_STORY_NODES, slpStoryNode, type SlpDeepRowId } from "./slp-deep-details-story";
import { slpSay, type SlpLocalize as Localize } from "./slp-deep-details-text";
import type { SlpStepStatus } from "./SlpDeepDetailsParts";

/**
 * One fact on a node. `value` is the short form that fits the card; `text` is the exact recorded
 * text behind it, opened on demand; `note` says what the step took from it or what it is for.
 */
export type SlpFlowRow = {
  /** The label's English, never shown: the origin table keys rows by it, so a translated label still finds its source. */
  id?: string;
  label: string;
  value: string | null;
  text?: string | null;
  note?: string | null;
  /** Where the value comes from: a setting and where to change it, or the step that produced it. */
  from?: string | null;
};

/**
 * One post's generation as a graph: the steps Slurp ran, in order, and the inputs that fed each of
 * them. The vertical flowchart and the canvas both draw this one graph, so they can never disagree.
 */
export type SlpFlowNode = {
  id: string;
  /**
   * `source` is a place data is kept (a profile, a setting, a template); `input` is a value resolved
   * from sources for this post; `step` is on the main line; `model` is a step a model ran.
   */
  kind: "source" | "input" | "step" | "model";
  /** Text steps write the post; image steps draw its picture. */
  lane: "text" | "image";
  title: string;
  status: SlpStepStatus;
  /** The connection and model that ran this step, when a model ran it. */
  model: string | null;
  inputs: SlpFlowRow[];
  outputs: SlpFlowRow[];
  /** What the step does, mechanically. */
  what: string;
  /** Why the step exists. */
  why: string;
  /** Records that are neither an input nor an output, such as the provider attempt log. */
  details: { label: string; text: string }[];
  /** Main-line position. Inputs take the column of the step they feed. */
  column: number;
};

export type SlpFlowEdge = { from: string; to: string; label: string | null };

export type SlpFlowGraph = { nodes: SlpFlowNode[]; edges: SlpFlowEdge[] };

const json = (value: unknown) => (value ? JSON.stringify(value, null, 2) : null);

function postNodes(
  t: Localize,
  data: SlpDeepDetailsResponse,
  details: SlpDeepDetailsRecord,
  locale: string,
): SlpFlowNode[] {
  const { say, row, fact, chars, messages } = builders(t);
  const plan = details.plan;
  const weights = Object.entries(details.strategy.intentWeights).sort(([, a], [, b]) => b - a);
  const weightText = weights.map(([intent, weight]) => `${intent}: ${weight}`).join("\n");
  const topWeights = weights
    .slice(0, 3)
    .map(([intent, weight]) => `${intent} ${weight}`)
    .join(", ");
  const scene = details.modelOutput.scene;
  const sceneShort = scene ? [scene.setting, scene.action].filter(Boolean).join(" · ") : null;
  const project = plan.project
    ? `${plan.project.title}${plan.project.chapter ? ` · ${plan.project.chapter}` : ""}`
    : null;
  return [
    {
      id: "strategy",
      kind: "input",
      lane: "text",
      title: say("ui.slurp.deepDetails.section.creatorStrategy", "Creator strategy"),
      status: "done",
      model: null,
      inputs: [],
      outputs: [
        fact(
          ROW.productionStyle,
          details.strategy.style,
          say(
            "ui.slurp.deepDetails.flow.strategy.note.productionStyle",
            "Shapes how the post is written and how the picture is staged.",
          ),
        ),
        row(ROW.intentWeights, weightText, {
          value: topWeights || null,
          note: say(
            "ui.slurp.deepDetails.flow.strategy.note.intentWeights",
            "The plan draws the post's intent from these odds.",
          ),
        }),
        // Both rates are stored as whole percents; one percent format for both.
        fact(
          ROW.skippedPosts,
          formatSlpPercent(details.strategy.skipRate / 100, locale),
          say("ui.slurp.deepDetails.flow.strategy.note.skippedPosts", "Chance that a scheduled slot stays empty."),
        ),
        fact(
          ROW.postsWithoutPictures,
          formatSlpPercent(details.strategy.textOnlyRate / 100, locale),
          say("ui.slurp.deepDetails.flow.strategy.note.postsWithoutPictures", "Chance of a text-only post."),
        ),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.strategy.what",
        "The Creator's saved posting habits, read from the profile before every post.",
      ),
      why: say("ui.slurp.deepDetails.flow.strategy.why", "They keep one Creator's feed consistent from post to post."),
      details: [],
      column: 0,
    },
    {
      id: "request",
      kind: "input",
      lane: "text",
      title: say("ui.slurp.deepDetails.flow.request.title", "Request and schedule"),
      status: data.plan || details.direction ? "done" : "skipped",
      model: null,
      inputs: [],
      outputs: [
        fact(
          ROW.workflow,
          data.plan?.workflow ?? null,
          say(
            "ui.slurp.deepDetails.flow.request.note.workflow",
            "What asked for the post: the schedule, run now, or you.",
          ),
        ),
        fact(ROW.due, data.plan?.dueAt ? formatFullTime(data.plan.dueAt, locale) : null),
        row(ROW.playerDirection, details.direction, {
          note: say(
            "ui.slurp.deepDetails.flow.request.note.playerDirection",
            "Copied into the writing prompt as your direction.",
          ),
        }),
        fact(
          ROW.subscribersAskedFor,
          plan.demandTopic,
          say("ui.slurp.deepDetails.flow.request.note.subscribersAskedFor", "A topic the post should answer."),
        ),
        fact(ROW.campaign, plan.campaignId),
        fact(
          ROW.project,
          project,
          say("ui.slurp.deepDetails.flow.request.note.project", "The story arc this post belongs to."),
        ),
      ],
      what: say("ui.slurp.deepDetails.flow.request.what", "The reason a post was made at this moment."),
      why: say(
        "ui.slurp.deepDetails.flow.request.why",
        "A post answers a slot, a request, or your direction. Anything shown here was passed on.",
      ),
      details: [],
      column: 0,
    },
    {
      id: "plan",
      kind: "step",
      lane: "text",
      title: say("ui.slurp.deepDetails.flow.plan.title", "Plan the post"),
      status: "done",
      model: null,
      inputs: [
        fact(
          ROW.postNumber,
          String(details.sequence + 1),
          say(
            "ui.slurp.deepDetails.flow.plan.note.postNumber",
            "The seed. The same number always gives the same draw.",
          ),
        ),
        fact(ROW.accessSetting, plan.access),
        row(ROW.intentWeights, weightText, {
          value: topWeights || null,
          note: say("ui.slurp.deepDetails.flow.plan.note.intentWeights", "The odds for each intent."),
        }),
      ],
      outputs: [
        fact(ROW.intent, plan.intent, say("ui.slurp.deepDetails.flow.plan.note.intent", "What the post is for.")),
        fact(
          ROW.delivery,
          plan.delivery,
          say(
            "ui.slurp.deepDetails.flow.plan.note.delivery",
            "Text only, one picture, a set, or a picture reused from an earlier post.",
          ),
        ),
        fact(ROW.access, plan.access, say("ui.slurp.deepDetails.flow.plan.note.access", "Who can see the post.")),
        fact(
          ROW.format,
          plan.rotatedFormat && plan.rotatedFormat !== plan.format
            ? `${plan.rotatedFormat} → ${plan.format}`
            : plan.format,
          say("ui.slurp.deepDetails.flow.plan.note.format", "The shape of the text."),
        ),
        fact(
          ROW.teaser,
          plan.teaser ? say("ui.slurp.deepDetails.value.yes", "yes") : null,
          say("ui.slurp.deepDetails.flow.plan.note.teaser", "A free preview of a locked post."),
        ),
        fact(
          ROW.reusesPictureFrom,
          plan.reusedFromPostId,
          say("ui.slurp.deepDetails.flow.plan.note.reusesPictureFrom", "No new picture is drawn for this post."),
        ),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.plan.what",
        "A seeded draw picks the intent from the weights, then the delivery and the format. Access comes from the Creator's access setting.",
      ),
      why: say(
        "ui.slurp.deepDetails.flow.plan.why",
        "Every post gets one clear job, and the feed does not repeat itself.",
      ),
      details: [],
      column: 0,
    },
    {
      id: "angle",
      kind: "step",
      lane: "text",
      title: say("ui.slurp.deepDetails.flow.angle.title", "Pick the angle"),
      status: details.angle ? "done" : "skipped",
      model: null,
      inputs: [
        fact(
          ROW.intent,
          plan.intent,
          say("ui.slurp.deepDetails.flow.angle.note.intent", "Some places and moments only fit some intents."),
        ),
      ],
      outputs: [
        fact(ROW.place, details.angle?.place ?? null),
        fact(ROW.moment, details.angle?.moment ?? null),
        fact(
          ROW.company,
          details.angle?.company ?? null,
          say("ui.slurp.deepDetails.flow.angle.note.company", "Who else is in the scene."),
        ),
        fact(
          ROW.camera,
          details.camera,
          say("ui.slurp.deepDetails.flow.angle.note.camera", "Who holds the camera, and why they are there."),
        ),
        fact(
          ROW.effort,
          details.effort,
          say("ui.slurp.deepDetails.flow.angle.note.effort", "How staged or casual the post is."),
        ),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.angle.what",
        "A second seeded draw picks a place, a moment, and company. The camera follows from what is in the scene.",
      ),
      why: say(
        "ui.slurp.deepDetails.flow.angle.why",
        "Without it, posts fall back to the same room and the same pose.",
      ),
      details: [],
      column: 1,
    },
    {
      id: "writing-prompt",
      kind: "step",
      lane: "text",
      title: say("ui.slurp.deepDetails.flow.writingPrompt.title", "Build the writing prompt"),
      status: "done",
      model: null,
      inputs: [
        fact(
          ROW.planAndAngle,
          [plan.intent, plan.delivery, details.angle?.place].filter(Boolean).join(" · ") || null,
          say("ui.slurp.deepDetails.flow.writingPrompt.note.planAndAngle", "Written into the prompt as the task."),
        ),
        fact(
          ROW.cardAndMemory,
          say("ui.slurp.deepDetails.flow.writingPrompt.insideChat", "inside the chat"),
          say(
            "ui.slurp.deepDetails.flow.writingPrompt.note.cardAndMemory",
            "Personality, appearance, and continuity notes.",
          ),
        ),
        fact(
          ROW.promptTemplate,
          say("ui.slurp.deepDetails.flow.writingPrompt.postTemplate", "Post writing prompt"),
          say("ui.slurp.deepDetails.flow.writingPrompt.note.promptTemplate", "The rules and the order of the chat."),
        ),
      ],
      outputs: [
        row(ROW.chat, chat(details.messages), {
          value: `${messages(details.messages.length)} · ${chars(chat(details.messages))}`,
          note: say("ui.slurp.deepDetails.flow.writingPrompt.note.chat", "Sent to the text model without changes."),
        }),
      ],
      what: say(
        "ui.slurp.deepDetails.flow.writingPrompt.what",
        "Slurp fills the post template: system rules, the Creator card, continuity notes, the plan, the angle, and your direction.",
      ),
      why: say("ui.slurp.deepDetails.flow.writingPrompt.why", "The text model knows only what is in this chat."),
      details: [],
      column: 2,
    },
    {
      id: "write",
      kind: "model",
      lane: "text",
      title: say("ui.slurp.deepDetails.flow.write.title", "Write the post"),
      status: details.attempts > 1 ? "retried" : "done",
      model: modelLabel(details.model.model, details.model.connectionName ?? details.model.provider),
      inputs: [
        row(ROW.chat, chat(details.messages), { value: messages(details.messages.length) }),
        fact(ROW.connection, modelLabel(details.model.model, details.model.connectionName ?? details.model.provider)),
        fact(
          ROW.temperature,
          details.model.temperature?.toString() ?? null,
          say("ui.slurp.deepDetails.flow.write.note.temperature", "Higher means more varied wording."),
        ),
        fact(ROW.maxTokens, details.model.maxTokens?.toString() ?? null),
      ],
      outputs: [
        row(ROW.title, details.modelOutput.title),
        row(ROW.caption, details.modelOutput.content, {
          note: say("ui.slurp.deepDetails.flow.write.note.caption", "Published as the post text."),
        }),
        row(ROW.scene, json(scene), {
          value: clip(sceneShort),
          note: say("ui.slurp.deepDetails.flow.write.note.scene", "The image brief is built from this."),
        }),
        row(ROW.modelImagePrompt, details.modelOutput.imagePrompt, {
          note: details.askedModelForImagePrompt
            ? say("ui.slurp.deepDetails.flow.write.note.imagePromptUsed", "Used as the image brief.")
            : say(
                "ui.slurp.deepDetails.flow.write.note.imagePromptUnused",
                "Not used; Slurp briefs the picture itself.",
              ),
        }),
        fact(
          ROW.wardrobe,
          details.wardrobeSelection?.selectedId ?? null,
          details.wardrobeSelection?.fallback
            ? say(
                "ui.slurp.deepDetails.flow.write.note.wardrobeFallback",
                "The requested look was missing, so a fallback look was used.",
              )
            : say("ui.slurp.deepDetails.flow.write.note.wardrobe", "The look worn in the picture."),
        ),
        row(ROW.rawAnswer, details.rawResponse, {
          value: chars(details.rawResponse),
          note: say("ui.slurp.deepDetails.flow.write.note.rawAnswer", "Exactly what the model returned."),
        }),
      ],
      what:
        details.attempts > 1
          ? say(
              "ui.slurp.deepDetails.flow.write.whatRetried",
              "The text model answered with JSON. The first answer was not valid JSON, so Slurp asked once more.",
            )
          : say(
              "ui.slurp.deepDetails.flow.write.what",
              "The text model answers with JSON: a title, a caption, and a scene plan (setting, action, expression, outfit).",
            ),
      why: say(
        "ui.slurp.deepDetails.flow.write.why",
        "Structured output lets Slurp use each part for a different job.",
      ),
      details: [],
      column: 3,
    },
    {
      id: "brief",
      kind: "step",
      lane: "image",
      title: say("ui.slurp.deepDetails.flow.brief.title", "Brief the picture"),
      status: details.imageBrief ? "done" : "skipped",
      model: null,
      inputs: [
        row(ROW.scene, json(scene), { value: clip(sceneShort) }),
        fact(ROW.camera, details.camera),
        row(ROW.modelImagePrompt, details.askedModelForImagePrompt ? details.modelOutput.imagePrompt : null),
      ],
      outputs: [
        row(ROW.imageBrief, details.imageBrief, {
          note: say("ui.slurp.deepDetails.flow.brief.note.imageBrief", "The draft that the image template receives."),
        }),
        row(ROW.visualContract, json(details.visualBrief), {
          value: details.visualBrief
            ? [details.visualBrief.subject, details.visualBrief.setting].filter(Boolean).join(" · ")
            : null,
          note: say(
            "ui.slurp.deepDetails.flow.brief.note.visualContract",
            "Subject, setting, clothes, camera, and content level. A rewrite that breaks it is discarded.",
          ),
        }),
        fact(
          ROW.contentLevel,
          details.visualBrief?.sexualLevel ?? null,
          say("ui.slurp.deepDetails.flow.brief.note.contentLevel", "The most the picture may show."),
        ),
      ],
      what: details.askedModelForImagePrompt
        ? say("ui.slurp.deepDetails.flow.brief.whatModel", "The model's own image prompt becomes the brief.")
        : say(
            "ui.slurp.deepDetails.flow.brief.what",
            "Slurp turns the scene plan into a short picture brief and a typed visual contract.",
          ),
      why: say(
        "ui.slurp.deepDetails.flow.brief.why",
        "The contract fixes what the picture must show, so later steps cannot drift from the post.",
      ),
      details: [],
      column: 4,
    },
  ];
}

/** Builds the graph for one post and one of its image runs. Returns null when nothing was recorded. */
export function buildSlpDeepDetailsFlow(
  t: Localize,
  data: SlpDeepDetailsResponse,
  run: SlpDeepDetailsImageRun | null,
  locale = "en",
): SlpFlowGraph | null {
  const details = data.details;
  if (!details) return null;
  const story = buildSlpDeepDetailsStory(t, data, locale)
    .map((row) => slpStoryNode(t, row))
    .filter((node): node is SlpFlowNode => Boolean(node));
  const nodes = [
    ...story,
    ...postNodes(t, data, details, locale),
    ...(run ? imageNodes(t, run, details.imageBrief, 5, locale) : pictureWithoutRun(t, data, details, 5)),
  ];
  const main = nodes.filter((node) => node.kind === "step" || node.kind === "model");
  const edges: SlpFlowEdge[] = main.slice(1).map((node, index) => ({
    from: main[index]!.id,
    to: node.id,
    label: null,
  }));
  const feeds: [string, string, string][] = [
    ["strategy", "plan", slpSay(t, "ui.slurp.deepDetails.flow.edge.weights", "weights")],
    ["request", "plan", slpSay(t, "ui.slurp.deepDetails.flow.edge.whyNow", "why now")],
    ["appearance", "template", slpSay(t, "ui.slurp.deepDetails.flow.edge.look", "look")],
    ["style-profile", "style", slpSay(t, "ui.slurp.deepDetails.flow.edge.style", "style")],
    ["appearance", "rewrite", slpSay(t, "ui.slurp.deepDetails.flow.edge.characterContext", "character context")],
    ["style-profile", "rewrite", slpSay(t, "ui.slurp.deepDetails.flow.edge.styleGuidance", "style guidance")],
  ];
  for (const node of story) {
    for (const [to, [key, english]] of SLP_STORY_NODES[node.id.slice("story-".length) as SlpDeepRowId]?.feeds ?? []) {
      feeds.push([node.id, to, slpSay(t, key, english)]);
    }
  }
  for (const [from, to, label] of feeds) {
    if (nodes.some((node) => node.id === from) && nodes.some((node) => node.id === to)) {
      edges.push({ from, to, label });
    }
  }
  const mapped = mapOrigins(t, nodes, originTable(t, run));
  return { nodes: [...mapped.sources, ...nodes], edges: [...edges, ...mapped.edges] };
}
