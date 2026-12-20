import type { SlpDeepDetailsImageRun } from "../../../../../shared/src/slp/slp-deep-details.js";
import type { SlpFlowEdge, SlpFlowNode } from "./slp-deep-details-flow";
import { slpSay, type SlpLabel as Label, type SlpLocalize as Localize } from "./slp-deep-details-text";

/**
 * The data map behind Deep details: every place a post's data is kept, and which value on the
 * chart came from where.
 */
type SourceId = "creator" | "card" | "memory" | "slurp" | "prompts" | "engine";

/** Every place a post's data is kept, and where to change it. */
const SOURCES: Record<SourceId, { title: Label; where: Label; what: Label }> = {
  creator: {
    title: ["ui.slurp.deepDetails.origin.creator.title", "Creator profile"],
    where: ["ui.slurp.deepDetails.origin.creator.where", "Backstage › Creators › this Creator"],
    what: [
      "ui.slurp.deepDetails.origin.creator.what",
      "The Creator's own settings: posting strategy, appearance, access, image style, and image connection.",
    ],
  },
  card: {
    title: ["ui.slurp.deepDetails.origin.card.title", "Linked character card"],
    where: ["ui.slurp.deepDetails.origin.card.where", "The character or persona card in Marinara"],
    what: [
      "ui.slurp.deepDetails.origin.card.what",
      "The source character behind the Creator: personality, description, appearance, and avatar.",
    ],
  },
  memory: {
    title: ["ui.slurp.deepDetails.origin.memory.title", "Memory and schedule"],
    where: [
      "ui.slurp.deepDetails.origin.memory.where",
      "Backstage › Stories & events, Backstage › Posting › Automation, and the Creator's history",
    ],
    what: [
      "ui.slurp.deepDetails.origin.memory.what",
      "What already happened and what is due: continuity notes, storylines, subscriber requests, earlier posts, and the schedule.",
    ],
  },
  slurp: {
    title: ["ui.slurp.deepDetails.origin.slurp.title", "Slurp settings"],
    where: ["ui.slurp.deepDetails.origin.slurp.where", "Backstage › Posting › Images and Connections"],
    what: [
      "ui.slurp.deepDetails.origin.slurp.what",
      "Slurp-wide defaults: text and image connections, image style, image size, and appearance options.",
    ],
  },
  prompts: {
    title: ["ui.slurp.deepDetails.origin.prompts.title", "Prompt Studio"],
    where: ["ui.slurp.deepDetails.origin.prompts.where", "Backstage › Prompts › Prompt Studio"],
    what: ["ui.slurp.deepDetails.origin.prompts.what", "The templates and instructions Slurp sends to the models."],
  },
  engine: {
    title: ["ui.slurp.deepDetails.origin.engine.title", "Engine settings"],
    where: ["ui.slurp.deepDetails.origin.engine.where", "Marinara Settings › Connections and Settings › Generation"],
    what: [
      "ui.slurp.deepDetails.origin.engine.what",
      "The connections themselves (model, parameters, image instructions, fallback) and the style profile library.",
    ],
  },
};

type Origin = { sources: SourceId[]; field: string; where?: string };

const from = (sources: SourceId | SourceId[], field: string, where?: string): Origin => ({
  sources: Array.isArray(sources) ? sources : [sources],
  field,
  where,
});
/** A value produced by an earlier step of this same generation. */
const step = (title: string, output: string): Origin => ({ sources: [], field: `${title} › ${output}` });

/** Step titles and outputs, with the chart's own keys where the chart shows the same words. */
const STEP = {
  creatorStrategy: ["ui.slurp.deepDetails.section.creatorStrategy", "Creator strategy"],
  plan: ["ui.slurp.deepDetails.flow.plan.title", "Plan the post"],
  angle: ["ui.slurp.deepDetails.flow.angle.title", "Pick the angle"],
  planAndAngle: ["ui.slurp.deepDetails.origin.step.planAndAngle", "Plan the post and Pick the angle"],
  writingPrompt: ["ui.slurp.deepDetails.flow.writingPrompt.title", "Build the writing prompt"],
  write: ["ui.slurp.deepDetails.flow.write.title", "Write the post"],
  brief: ["ui.slurp.deepDetails.flow.brief.title", "Brief the picture"],
  appearance: ["ui.slurp.deepDetails.section.appearance", "Appearance"],
  template: ["ui.slurp.deepDetails.flow.template.title", "Fill the image template"],
  styleProfile: ["ui.slurp.deepDetails.row.styleProfile", "Style profile"],
  style: ["ui.slurp.deepDetails.flow.style.title", "Apply the style"],
  rewrite: ["ui.slurp.deepDetails.flow.rewrite.title", "Rewrite the prompt"],
  earlierSteps: ["ui.slurp.deepDetails.origin.step.earlierSteps", "Earlier steps"],
  styleAndBrief: ["ui.slurp.deepDetails.origin.step.styleAndBrief", "Style profile and Brief the picture"],
  final: ["ui.slurp.deepDetails.flow.final.title", "Assemble the final prompt"],
  provider: ["ui.slurp.deepDetails.flow.provider.title", "Draw the picture"],
} as const satisfies Record<string, Label>;

const OUTPUT = {
  intentWeights: ["ui.slurp.deepDetails.row.intentWeights", "Intent weights"],
  intent: ["ui.slurp.deepDetails.row.intent", "Intent"],
  allOutputs: ["ui.slurp.deepDetails.origin.output.allOutputs", "all outputs"],
  chat: ["ui.slurp.deepDetails.row.chat", "Chat"],
  scene: ["ui.slurp.deepDetails.row.scene", "Scene"],
  camera: ["ui.slurp.deepDetails.row.camera", "Camera"],
  modelImagePrompt: ["ui.slurp.deepDetails.row.modelImagePrompt", "Model image prompt"],
  imageBrief: ["ui.slurp.deepDetails.row.imageBrief", "Image brief"],
  look: ["ui.slurp.deepDetails.row.look", "Look"],
  templatePrompt: ["ui.slurp.deepDetails.row.templatePrompt", "Template prompt"],
  styleTextAndTags: ["ui.slurp.deepDetails.origin.output.styleTextAndTags", "Style text and tags"],
  styledDraft: ["ui.slurp.deepDetails.origin.output.styledDraft", "Styled draft"],
  rewriteContext: [
    "ui.slurp.deepDetails.origin.output.rewriteContext",
    "caption, visual contract, look, image instructions, and style guidance",
  ],
  answer: ["ui.slurp.deepDetails.row.answer", "Answer"],
  styledPrompt: ["ui.slurp.deepDetails.row.styledPrompt", "Styled prompt"],
  negativeTagsAndLevel: ["ui.slurp.deepDetails.origin.output.negativeTagsAndLevel", "Negative tags and content level"],
  finalPrompt: ["ui.slurp.deepDetails.section.finalPrompt", "Final prompt"],
  negativePrompt: ["ui.slurp.deepDetails.block.negativePrompt", "Negative prompt"],
  referenceImages: ["ui.slurp.deepDetails.row.referenceImages", "Reference images"],
  savedBrief: ["ui.slurp.deepDetails.origin.output.savedBrief", "Image brief, saved on the post"],
  picture: ["ui.slurp.deepDetails.origin.output.picture", "Picture"],
} as const satisfies Record<string, Label>;

/**
 * Where every value on the map comes from, keyed by `node:row id` (a row's English label, see SlpFlowRow).
 * This one table is the map: the "From" line on each row and every source arrow are drawn from it, so they
 * cannot drift apart.
 */
export function originTable(t: Localize, run: SlpDeepDetailsImageRun | null): Record<string, Origin> {
  const say = (key: string, english: string) => slpSay(t, key, english);
  const after = (title: Label, output: Label) => step(say(...title), say(...output));
  const creator = say(...SOURCES.creator.where);
  const creatorImages = say(
    "ui.slurp.deepDetails.origin.where.creatorImages",
    "Backstage › Creators › this Creator › Images",
  );
  const slurpImages = say("ui.slurp.deepDetails.origin.where.slurpImages", "Backstage › Posting › Images");
  const engineConnections = say(
    "ui.slurp.deepDetails.origin.where.engineConnections",
    "Marinara Settings › Connections",
  );
  const styleProfiles = from(
    "engine",
    say("ui.slurp.deepDetails.origin.field.styleProfiles", "Style profiles"),
    say("ui.slurp.deepDetails.origin.where.engineGeneration", "Marinara Settings › Generation"),
  );
  const imageStyle = say("ui.slurp.deepDetails.origin.field.imageStyle", "Image style");
  const textConnection = say("ui.slurp.deepDetails.origin.field.textConnection", "Text generation connection");
  const appearanceField = say(...STEP.appearance);
  const appearance: Origin = !run
    ? from("creator", appearanceField)
    : run.appearance.source === "stage"
      ? from(
          "creator",
          appearanceField,
          say("ui.slurp.deepDetails.origin.where.creatorProfile", "Backstage › Creators › this Creator › Profile"),
        )
      : run.appearance.source === "none"
        ? from(
            "slurp",
            say(
              "ui.slurp.deepDetails.origin.field.includeDescriptions",
              "Include descriptions (off, or nothing written)",
            ),
            slurpImages,
          )
        : from(
            ["card", "slurp"],
            say("ui.slurp.deepDetails.origin.field.cardAppearance", "Appearance, used because the Creator has none"),
            say(
              "ui.slurp.deepDetails.origin.where.cardAppearance",
              "the card's Appearance field; mode in Slurp › Images",
            ),
          );
  const chosenBy = run?.styleProfile.chosenBy;
  const styleChoice: Origin =
    chosenBy === "creator"
      ? from("creator", imageStyle, creatorImages)
      : chosenBy === "slurp"
        ? from("slurp", imageStyle, slurpImages)
        : from("engine", say("ui.slurp.deepDetails.origin.field.defaultStyle", "Connection or Engine default style"));
  const connectionBy = run?.connection.chosenBy;
  const imageConnection: Origin =
    connectionBy === "creator"
      ? from("creator", say("ui.slurp.deepDetails.origin.field.imageConnection", "Image connection"), creatorImages)
      : connectionBy === "slurp"
        ? from(
            "slurp",
            say("ui.slurp.deepDetails.origin.field.slurpImageConnection", "Image generation connection"),
            say("ui.slurp.deepDetails.origin.where.slurpConnections", "Backstage › Posting › Connections"),
          )
        : connectionBy === "engine"
          ? from(
              "engine",
              say("ui.slurp.deepDetails.origin.field.engineImageConnection", "Default image connection"),
              engineConnections,
            )
          : from(
              ["creator", "slurp", "engine"],
              say(
                "ui.slurp.deepDetails.origin.field.imageConnectionOrder",
                "Image connection: Creator, then Slurp, then Engine default",
              ),
            );
  const chosenText =
    run?.rewrite.status === "accepted" ? after(STEP.rewrite, OUTPUT.answer) : after(STEP.style, OUTPUT.styledPrompt);
  return {
    "strategy:Production style": from(
      "creator",
      say("ui.slurp.deepDetails.origin.field.productionStyle", "Posting strategy › Production style"),
      creator,
    ),
    "strategy:Intent weights": from(
      "creator",
      say("ui.slurp.deepDetails.origin.field.intentWeights", "Posting strategy › Intent weights"),
      creator,
    ),
    "strategy:Skipped posts": from(
      "creator",
      say("ui.slurp.deepDetails.origin.field.skippedPosts", "Posting strategy › Skipped posts"),
      creator,
    ),
    "strategy:Posts without pictures": from(
      "creator",
      say("ui.slurp.deepDetails.origin.field.textOnlyRate", "Posting strategy › Text-only rate"),
      creator,
    ),
    "request:Workflow": from(
      "memory",
      say("ui.slurp.deepDetails.origin.field.workflow", "Schedule or run-now request"),
    ),
    "request:Due": from("memory", say("ui.slurp.deepDetails.origin.field.scheduleSlot", "Schedule slot")),
    "request:Player direction": from(
      "memory",
      say("ui.slurp.deepDetails.origin.field.playerDirection", "Your direction for this post (Guide)"),
    ),
    "request:Subscribers asked for": from(
      "memory",
      say("ui.slurp.deepDetails.origin.field.subscriberRequests", "Subscriber requests"),
    ),
    "request:Campaign": from("memory", say("ui.slurp.deepDetails.origin.field.campaigns", "Campaigns")),
    "request:Project": from(
      "memory",
      say("ui.slurp.deepDetails.origin.field.storylines", "Storylines"),
      say("ui.slurp.deepDetails.origin.where.storylines", "Backstage › Stories & events › Storylines"),
    ),
    "plan:Post number": from("memory", say("ui.slurp.deepDetails.origin.field.postCount", "The Creator's post count")),
    "plan:Intent weights": after(STEP.creatorStrategy, OUTPUT.intentWeights),
    "plan:Access setting": from(
      "creator",
      say("ui.slurp.deepDetails.origin.field.postAccess", "Automatic post access"),
      creator,
    ),
    "angle:Intent": after(STEP.plan, OUTPUT.intent),
    "writing-prompt:Plan and angle": after(STEP.planAndAngle, OUTPUT.allOutputs),
    "writing-prompt:Creator card and memory": from(
      ["card", "memory"],
      say("ui.slurp.deepDetails.origin.field.cardAndMemory", "Personality, description, and continuity notes"),
    ),
    "writing-prompt:Prompt template": from(
      "prompts",
      say("ui.slurp.deepDetails.origin.field.postPromptBlocks", "Post writing prompt blocks"),
    ),
    "write:Chat": after(STEP.writingPrompt, OUTPUT.chat),
    "write:Connection": from(
      ["slurp", "engine"],
      textConnection,
      say(
        "ui.slurp.deepDetails.origin.where.textConnection",
        "Slurp › Connections picks it; its model is set in Marinara Settings › Connections",
      ),
    ),
    "write:Temperature": from(
      "engine",
      say("ui.slurp.deepDetails.origin.field.temperature", "Connection parameters (Slurp default 0.9)"),
    ),
    "write:Max tokens": from(
      ["engine", "slurp"],
      say("ui.slurp.deepDetails.origin.field.maxTokens", "Connection limit, raised to fit the post length setting"),
    ),
    "brief:Scene": after(STEP.write, OUTPUT.scene),
    "brief:Camera": after(STEP.angle, OUTPUT.camera),
    "brief:Model image prompt": after(STEP.write, OUTPUT.modelImagePrompt),
    "appearance:Source": appearance,
    "appearance:Look": appearance,
    "appearance:Reference images": from(
      ["card", "slurp", "engine"],
      say(
        "ui.slurp.deepDetails.origin.field.referenceImages",
        "Card avatar; Avatar references setting; the connection must support references",
      ),
    ),
    "template:Image brief": after(STEP.brief, OUTPUT.imageBrief),
    "template:Look": after(STEP.appearance, OUTPUT.look),
    "template:Template": from(
      "prompts",
      say("ui.slurp.deepDetails.flow.template.imagePostTemplate", "Image post template"),
    ),
    "template:Image instructions": from(
      ["prompts", "engine"],
      say(
        "ui.slurp.deepDetails.origin.field.imageInstructions",
        "Image instructions, plus the connection's image prompt instructions",
      ),
    ),
    "style-profile:Profile": styleChoice,
    "style-profile:Style text": styleProfiles,
    "style-profile:Tags": styleProfiles,
    "style-profile:Negative tags": styleProfiles,
    "style:Template prompt": after(STEP.template, OUTPUT.templatePrompt),
    "style:Style": after(STEP.styleProfile, OUTPUT.styleTextAndTags),
    "rewrite:Draft": after(STEP.style, OUTPUT.styledDraft),
    "rewrite:Connection": from(
      ["slurp", "engine"],
      textConnection,
      say("ui.slurp.deepDetails.origin.where.slurpConnectionsShort", "Slurp › Connections"),
    ),
    "rewrite:Rewrite rules": from(
      ["prompts", "slurp"],
      say(
        "ui.slurp.deepDetails.origin.field.rewriteRules",
        "Image interpretation instruction; interpretation on or off",
      ),
    ),
    "rewrite:Chat": after(STEP.earlierSteps, OUTPUT.rewriteContext),
    "final:Rewrite, styled again": chosenText,
    "final:Styled template": chosenText,
    "final:Look": after(STEP.appearance, OUTPUT.look),
    "final:Size": from(
      "slurp",
      say("ui.slurp.deepDetails.origin.field.size", "Image width and height (Story size for stories)"),
      slurpImages,
    ),
    "final:Negative prompt": after(STEP.styleAndBrief, OUTPUT.negativeTagsAndLevel),
    "provider:Connection": imageConnection,
    "provider:Final prompt": after(STEP.final, OUTPUT.finalPrompt),
    "provider:Negative prompt": after(STEP.final, OUTPUT.negativePrompt),
    "provider:Reference images": after(STEP.appearance, OUTPUT.referenceImages),
    "provider:Fallback connection": from(
      "engine",
      say("ui.slurp.deepDetails.origin.field.fallbackConnection", "Fallback connection for image generation"),
      engineConnections,
    ),
    "provider:Style profile": from(
      ["creator", "slurp"],
      say("ui.slurp.deepDetails.origin.field.styleAtTheTime", "Image style at the time"),
    ),
    "reuse:Source post": from(
      "memory",
      say("ui.slurp.deepDetails.origin.field.earlierPosts", "The Creator's earlier posts"),
    ),
    "final:Stored image prompt": after(STEP.brief, OUTPUT.savedBrief),
    "result:File": after(STEP.provider, OUTPUT.picture),
  };
}

function originText(t: Localize, origin: Origin) {
  const places = origin.sources.map((source) => slpSay(t, ...SOURCES[source].title)).join(" + ");
  const head = places
    ? `${places} › ${origin.field}`
    : slpSay(t, "ui.slurp.deepDetails.origin.step", "Step: {{field}}", { field: origin.field });
  return origin.where
    ? slpSay(t, "ui.slurp.deepDetails.origin.withWhere", "{{origin}} ({{where}})", {
        origin: head,
        where: origin.where,
      })
    : head;
}

/** Stamps every row with its origin and adds the source nodes and their arrows. */
export function mapOrigins(
  t: Localize,
  nodes: SlpFlowNode[],
  table: Record<string, Origin>,
): { sources: SlpFlowNode[]; edges: SlpFlowEdge[] } {
  const uses = new Map<SourceId, Map<string, Set<string>>>();
  for (const node of nodes) {
    for (const entry of [...node.inputs, ...node.outputs]) {
      const origin = table[`${node.id}:${entry.id}`];
      if (!origin || (!entry.value && !entry.text)) continue;
      entry.from = originText(t, origin);
      for (const source of origin.sources) {
        const fields = uses.get(source) ?? new Map<string, Set<string>>();
        const users = fields.get(origin.field) ?? new Set<string>();
        users.add(node.id);
        fields.set(origin.field, users);
        uses.set(source, fields);
      }
    }
  }
  const title = new Map(nodes.map((node) => [node.id, node.title]));
  const sources: SlpFlowNode[] = [];
  const edges: SlpFlowEdge[] = [];
  for (const [id, fields] of uses) {
    const source = SOURCES[id];
    sources.push({
      id: `source-${id}`,
      kind: "source",
      lane: "text",
      title: slpSay(t, ...source.title),
      status: "done",
      model: null,
      inputs: [],
      outputs: [...fields].map(([field, users]) => ({
        label: field,
        value: [...users].map((user) => title.get(user)).join(", "),
        note: slpSay(t, "ui.slurp.deepDetails.origin.usedInSteps", "Used in these steps."),
      })),
      what: slpSay(t, "ui.slurp.deepDetails.origin.sourceWhat", "{{what}} Change it in {{where}}.", {
        what: slpSay(t, ...source.what),
        where: slpSay(t, ...source.where),
      }),
      why: slpSay(t, "ui.slurp.deepDetails.origin.sourceWhy", "Every value on the map starts in one of these places."),
      details: [],
      column: 0,
    });
    const byNode = new Map<string, string[]>();
    for (const [field, users] of fields) {
      for (const user of users) byNode.set(user, [...(byNode.get(user) ?? []), field]);
    }
    for (const [user, list] of byNode) {
      edges.push({
        from: `source-${id}`,
        to: user,
        label: list.length > 1 ? `${list[0]} +${list.length - 1}` : list[0]!,
      });
    }
  }
  return { sources, edges };
}
