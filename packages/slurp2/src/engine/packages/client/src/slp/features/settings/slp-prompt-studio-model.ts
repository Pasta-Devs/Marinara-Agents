import type { SlurpPromptBlockOverride } from "../../base/state/slp-state-types";
import type { SlurpPromptBlockDefinition, SlurpPromptDefinition } from "./slp-settings-contract";

type Localize = (key: string, options?: Record<string, unknown>) => string;
type Label = readonly [key: string, english: string];

const say = (t: Localize, [key, defaultValue]: Label) => t(key, { defaultValue });

export const SLP_PROMPT_GROUP_ORDER = ["writing", "messages", "audience", "profiles", "images", "world"] as const;

const PROMPT_NAMES: Record<string, Label> = {
  post: ["ui.slurp.settings.promptStudio.name.post", "Creator posts"],
  dmReply: ["ui.slurp.settings.promptStudio.name.dmReply", "Direct messages"],
  commentReply: ["ui.slurp.settings.promptStudio.name.commentReply", "Comments and replies"],
  fanActivity: ["ui.slurp.settings.promptStudio.name.fanActivity", "Audience activity"],
  stageProfile: ["ui.slurp.settings.promptStudio.name.stageProfile", "Creator profiles"],
  ambientProfile: ["ui.slurp.settings.promptStudio.name.ambientProfile", "Audience profiles"],
  publicProfile: ["ui.slurp.settings.promptStudio.name.publicProfile", "Character profiles"],
  arc: ["ui.slurp.settings.promptStudio.name.arc", "World and stories"],
  pendingCommission: ["ui.slurp.settings.promptStudio.name.pendingCommission", "Commission requests"],
  pendingQuestion: ["ui.slurp.settings.promptStudio.name.pendingQuestion", "Post questions"],
  pendingOpener: ["ui.slurp.settings.promptStudio.name.pendingOpener", "First messages"],
  pendingDelivery: ["ui.slurp.settings.promptStudio.name.pendingDelivery", "Commission delivery"],
  pendingDesk: ["ui.slurp.settings.promptStudio.name.pendingDesk", "Support desk messages"],
  fanReply: ["ui.slurp.settings.promptStudio.name.fanReply", "Fan replies"],
  postGuidance: ["ui.slurp.settings.promptStudio.name.postGuidance", "Post guidance"],
  conversationSchedule: ["ui.slurp.settings.promptStudio.name.conversationSchedule", "Conversation schedules"],
  invitedPost: ["ui.slurp.settings.promptStudio.name.invitedPost", "Invited posts"],
  reactionBank: ["ui.slurp.settings.promptStudio.name.reactionBank", "Reusable comments"],
  imageInterpretation: ["ui.slurp.settings.promptStudio.name.imageInterpretation", "Image interpretation"],
  imagePost: ["ui.slurp.settings.promptStudio.name.imagePost", "Image prompts"],
  garnishAds: ["ui.slurp.settings.promptStudio.name.garnishAds", "Advertisements"],
};

const PROMPT_PURPOSES: Record<string, Label> = {
  post: ["ui.slurp.settings.promptStudio.purpose.post", "Plans and writes timeline posts in the Creator's voice."],
  dmReply: [
    "ui.slurp.settings.promptStudio.purpose.dmReply",
    "Replies to private messages with the right relationship context.",
  ],
  commentReply: [
    "ui.slurp.settings.promptStudio.purpose.commentReply",
    "Responds to comments and joins public conversations naturally.",
  ],
  fanActivity: [
    "ui.slurp.settings.promptStudio.purpose.fanActivity",
    "Creates believable activity around Creator content.",
  ],
  stageProfile: [
    "ui.slurp.settings.promptStudio.purpose.stageProfile",
    "Writes the public identity for a managed Creator.",
  ],
  ambientProfile: [
    "ui.slurp.settings.promptStudio.purpose.ambientProfile",
    "Creates lightweight profiles for audience members.",
  ],
  publicProfile: [
    "ui.slurp.settings.promptStudio.purpose.publicProfile",
    "Sets up public profiles for existing characters.",
  ],
  arc: ["ui.slurp.settings.promptStudio.purpose.arc", "Develops continuing events and Creator storylines."],
  pendingCommission: [
    "ui.slurp.settings.promptStudio.purpose.pendingCommission",
    "Responds to new commission requests.",
  ],
  pendingQuestion: [
    "ui.slurp.settings.promptStudio.purpose.pendingQuestion",
    "Answers questions attached to Creator posts.",
  ],
  pendingOpener: ["ui.slurp.settings.promptStudio.purpose.pendingOpener", "Starts a new private conversation."],
  pendingDelivery: [
    "ui.slurp.settings.promptStudio.purpose.pendingDelivery",
    "Writes notes for completed commission deliveries.",
  ],
  pendingDesk: [
    "ui.slurp.settings.promptStudio.purpose.pendingDesk",
    "Writes what a Creator sends to Slurp Support: tickets, complaints, a leave warning.",
  ],
  fanReply: [
    "ui.slurp.settings.promptStudio.purpose.fanReply",
    "Writes a fan's next message in a conversation you play as the Creator.",
  ],
  postGuidance: [
    "ui.slurp.settings.promptStudio.purpose.postGuidance",
    "Turns a short direction into usable post guidance.",
  ],
  conversationSchedule: [
    "ui.slurp.settings.promptStudio.purpose.conversationSchedule",
    "Plans when conversations should continue.",
  ],
  invitedPost: ["ui.slurp.settings.promptStudio.purpose.invitedPost", "Drafts posts requested through an invitation."],
  reactionBank: ["ui.slurp.settings.promptStudio.purpose.reactionBank", "Builds reusable audience reactions."],
  imageInterpretation: [
    "ui.slurp.settings.promptStudio.purpose.imageInterpretation",
    "Turns an image idea into provider-ready direction.",
  ],
  imagePost: ["ui.slurp.settings.promptStudio.purpose.imagePost", "Assembles the image prompt for a Creator post."],
  garnishAds: ["ui.slurp.settings.promptStudio.purpose.garnishAds", "Writes sponsored posts that fit the feed."],
};

const BLOCK_PURPOSES: Record<string, Label> = {
  identity: [
    "ui.slurp.settings.promptStudio.blockPurpose.identity",
    "Provides the Creator's public identity and voice.",
  ],
  creatorIdentity: [
    "ui.slurp.settings.promptStudio.blockPurpose.creatorIdentity",
    "Provides the Creator's public identity and voice.",
  ],
  relationshipState: [
    "ui.slurp.settings.promptStudio.blockPurpose.relationshipState",
    "Adds the current relationship and conversation state.",
  ],
  recentPosts: [
    "ui.slurp.settings.promptStudio.blockPurpose.recentPosts",
    "Adds recent content so the result stays varied and continuous.",
  ],
  recentContinuity: [
    "ui.slurp.settings.promptStudio.blockPurpose.recentContinuity",
    "Adds recent content so the result stays varied and continuous.",
  ],
  task: ["ui.slurp.settings.promptStudio.blockPurpose.task", "Defines what this result should achieve."],
  objective: ["ui.slurp.settings.promptStudio.blockPurpose.objective", "Defines what this result should achieve."],
  guidance: [
    "ui.slurp.settings.promptStudio.blockPurpose.guidance",
    "Applies the writing direction shared across Slurp.",
  ],
  output: ["ui.slurp.settings.promptStudio.blockPurpose.output", "Defines the response shape Slurp can safely read."],
  outputContract: [
    "ui.slurp.settings.promptStudio.blockPurpose.outputContract",
    "Defines the response shape Slurp can safely read.",
  ],
  privacy: ["ui.slurp.settings.promptStudio.blockPurpose.privacy", "Protects private source identity details."],
  safety: ["ui.slurp.settings.promptStudio.blockPurpose.safety", "Applies content boundaries and safety rules."],
  continuity: [
    "ui.slurp.settings.promptStudio.blockPurpose.continuity",
    "Keeps the result consistent with recent activity.",
  ],
  schedule: ["ui.slurp.settings.promptStudio.blockPurpose.schedule", "Adds relevant timing and schedule context."],
  image: ["ui.slurp.settings.promptStudio.blockPurpose.image", "Adds the current visual direction."],
  imageDirection: ["ui.slurp.settings.promptStudio.blockPurpose.imageDirection", "Adds the current visual direction."],
};

export function promptName(t: Localize, id: string) {
  const name = PROMPT_NAMES[id];
  if (name) return say(t, name);
  return id.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/^./u, (letter) => letter.toUpperCase());
}

export function promptPurpose(t: Localize, id: string) {
  return say(
    t,
    PROMPT_PURPOSES[id] ?? [
      "ui.slurp.settings.promptStudio.purposeFallback",
      "Controls one part of Slurp's content system.",
    ],
  );
}

export function promptGroupName(t: Localize, group: SlurpPromptDefinition["group"]) {
  const names: Record<SlurpPromptDefinition["group"], Label> = {
    writing: ["ui.slurp.settings.promptStudio.group.writing", "Content and writing"],
    messages: ["ui.slurp.settings.promptStudio.group.messages", "Conversations"],
    audience: ["ui.slurp.settings.promptStudio.group.audience", "Audience"],
    profiles: ["ui.slurp.settings.promptStudio.group.profiles", "Identity"],
    images: ["ui.slurp.settings.promptStudio.group.images", "Visuals"],
    world: ["ui.slurp.settings.promptStudio.group.world", "World and stories"],
  };
  return say(t, names[group]);
}

export function promptGroupPurpose(t: Localize, group: SlurpPromptDefinition["group"]) {
  const purposes: Record<SlurpPromptDefinition["group"], Label> = {
    writing: ["ui.slurp.settings.promptStudio.groupPurpose.writing", "Shape what Creators make and how posts read."],
    messages: ["ui.slurp.settings.promptStudio.groupPurpose.messages", "Shape private and public conversations."],
    audience: ["ui.slurp.settings.promptStudio.groupPurpose.audience", "Shape activity around Creator content."],
    profiles: ["ui.slurp.settings.promptStudio.groupPurpose.profiles", "Shape Creator and audience identities."],
    images: ["ui.slurp.settings.promptStudio.groupPurpose.images", "Shape visual interpretation and image creation."],
    world: ["ui.slurp.settings.promptStudio.groupPurpose.world", "Shape continuing stories and scheduled context."],
  };
  return say(t, purposes[group]);
}

export function blockName(id: string) {
  return id.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/^./u, (letter) => letter.toUpperCase());
}

export function blockPurpose(t: Localize, block: SlurpPromptBlockDefinition) {
  return say(
    t,
    BLOCK_PURPOSES[block.id] ??
      (block.kind === "required"
        ? [
            "ui.slurp.settings.promptStudio.blockRequired",
            "Keeps this recipe safe and gives the model a reliable output contract.",
          ]
        : block.kind === "context"
          ? ["ui.slurp.settings.promptStudio.blockContext", "Adds live context when this recipe runs."]
          : ["ui.slurp.settings.promptStudio.blockEditable", "Adds editable direction to this recipe."]),
  );
}

export function completePromptLayout(
  prompt: SlurpPromptDefinition,
  value: SlurpPromptBlockOverride[] | undefined,
): SlurpPromptBlockOverride[] {
  const known = new Set(prompt.blocks.map((block) => block.id));
  const configured = (value ?? []).filter((block) => known.has(block.id));
  const present = new Set(configured.map((block) => block.id));
  return [...configured, ...prompt.blocks.filter((block) => !present.has(block.id)).map((block) => ({ id: block.id }))];
}

export function promptCustomizationCount(prompt: SlurpPromptDefinition, value: SlurpPromptBlockOverride[] | undefined) {
  if (!value?.length) return 0;
  const defaultOrder = prompt.blocks.map((block) => block.id).join("\n");
  const configuredOrder = completePromptLayout(prompt, value)
    .map((block) => block.id)
    .join("\n");
  const edited = value.filter(
    (block) => block.text !== undefined || block.instructionId !== undefined || block.enabled === false,
  ).length;
  return edited + (configuredOrder === defaultOrder ? 0 : 1);
}

export function blockDefinition(prompt: SlurpPromptDefinition, id: string) {
  return prompt.blocks.find((block) => block.id === id)!;
}
