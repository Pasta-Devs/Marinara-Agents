/**
 * The conversation overview's words (SlpMessageInsights.tsx) and its editable fields (SlpMessageDetailsEditor.tsx).
 * Pure: the panel hands in Slurp's `t`, and every label is a locale key with its English.
 *
 * A field's id is the English name it always had ("Day vibe"). The panel and the editor find a field by its id and
 * never show it, so a translated label still finds its field. A save sends only the field's patch, built from the
 * schema's own keys: no id and no label reaches the server.
 */
import type { z } from "zod";
import {
  slpConversationDetailsSchema,
  slpCreatorDetailsSchema,
  slpMessageDetailsSchema,
  type SlpMessageDetailsPatch,
} from "../../../../../shared/src/slp/slp-message-details.js";
import type { SlurpFanRelationship } from "./slp-messages-contract";

/** Slurp's `t`, handed in by the panel. */
export type SlpLocalize = (key: string, options?: Record<string, unknown>) => string;
type Label = readonly [key: string, english: string];

const say = (t: SlpLocalize, [key, defaultValue]: Label, values?: Record<string, unknown>) =>
  t(key, { defaultValue, ...values });

/** Each editable figure's id, and its label. */
export const SLP_DETAIL_FIELDS = {
  Emotion: ["ui.slurp.messages.overview.field.emotion", "Emotion"],
  Intent: ["ui.slurp.messages.overview.field.intent", "Intent"],
  Energy: ["ui.slurp.messages.overview.field.energy", "Energy"],
  Arousal: ["ui.slurp.messages.overview.field.arousal", "Arousal"],
  Exposure: ["ui.slurp.messages.overview.field.exposure", "Exposure"],
  "Emotion intensity": ["ui.slurp.messages.overview.field.emotionIntensity", "Emotion intensity"],
  Posture: ["ui.slurp.messages.overview.field.posture", "Posture"],
  "Adult level": ["ui.slurp.messages.overview.field.adultLevel", "Adult level"],
  Familiarity: ["ui.slurp.messages.overview.field.familiarity", "Familiarity"],
  "Sexual comfort": ["ui.slurp.messages.overview.field.sexualComfort", "Sexual comfort"],
  "Emotional trust": ["ui.slurp.messages.overview.field.emotionalTrust", "Emotional trust"],
  Respect: ["ui.slurp.messages.overview.field.respect", "Respect"],
  Resentment: ["ui.slurp.messages.overview.field.resentment", "Resentment"],
  "Conversation desire": ["ui.slurp.messages.overview.field.threadDesire", "Conversation desire"],
  "Creator updated at": ["ui.slurp.messages.overview.field.creatorUpdatedAt", "Creator updated at"],
  "Conversation updated at": ["ui.slurp.messages.overview.field.threadUpdatedAt", "Conversation updated at"],
  "Cool-off until": ["ui.slurp.messages.overview.field.coolUntil", "Cool-off until"],
  Mood: ["ui.slurp.messages.overview.field.mood", "Mood"],
  Rapport: ["ui.slurp.messages.relationshipScore", "Rapport"],
  Tier: ["ui.slurp.messages.overview.field.tier", "Tier"],
  Strikes: ["ui.slurp.messages.relationshipStrikes", "Strikes"],
  Spent: ["ui.slurp.messages.overview.field.spent", "Spent"],
  Availability: ["ui.slurp.messages.overview.field.availability", "Availability"],
  "Back in": ["ui.slurp.messages.overview.field.backIn", "Back in"],
  Activity: ["ui.slurp.messages.overview.field.activity", "Activity"],
  "Day vibe": ["ui.slurp.messages.overview.field.dayVibe", "Day vibe"],
  "Audience tone": ["ui.slurp.messages.overview.field.audienceTone", "Audience tone"],
  Pictures: ["ui.slurp.messages.relationshipImages", "Pictures"],
  "True right now": ["ui.slurp.messages.overview.field.modifiers", "True right now"],
} as const satisfies Record<string, Label>;
export type SlpDetailField = keyof typeof SLP_DETAIL_FIELDS;

export const slpDetailFieldName = (t: SlpLocalize, field: SlpDetailField) => say(t, SLP_DETAIL_FIELDS[field]);

/** A stored id as words, for a value outside the tables below: "invite_attention" reads "Invite Attention". */
export const humanizeValue = (value: string) =>
  value.replaceAll("_", " ").replace(/\b\w/gu, (character) => character.toUpperCase());
export const bandWord = (value: number) =>
  value <= 25 ? "low" : value <= 60 ? "medium" : value <= 80 ? "high" : "urgent";
export const moodWord = (mood: number) =>
  mood >= 40 ? "warm" : mood >= 10 ? "open" : mood > -25 ? "neutral" : mood > -60 ? "cooling" : "cold";

// The state's stored values. Each English is the humanized id, so English reads as it did.
const VALUES = {
  emotion: {
    content: ["ui.slurp.messages.overview.emotion.content", "Content"],
    warm: ["ui.slurp.messages.overview.emotion.warm", "Warm"],
    playful: ["ui.slurp.messages.overview.emotion.playful", "Playful"],
    excited: ["ui.slurp.messages.overview.emotion.excited", "Excited"],
    curious: ["ui.slurp.messages.overview.emotion.curious", "Curious"],
    proud: ["ui.slurp.messages.overview.emotion.proud", "Proud"],
    lonely: ["ui.slurp.messages.overview.emotion.lonely", "Lonely"],
    anxious: ["ui.slurp.messages.overview.emotion.anxious", "Anxious"],
    embarrassed: ["ui.slurp.messages.overview.emotion.embarrassed", "Embarrassed"],
    irritated: ["ui.slurp.messages.overview.emotion.irritated", "Irritated"],
    jealous: ["ui.slurp.messages.overview.emotion.jealous", "Jealous"],
    hurt: ["ui.slurp.messages.overview.emotion.hurt", "Hurt"],
    angry: ["ui.slurp.messages.overview.emotion.angry", "Angry"],
    withdrawn: ["ui.slurp.messages.overview.emotion.withdrawn", "Withdrawn"],
  },
  intent: {
    none: ["ui.slurp.messages.overview.intent.none", "None"],
    invite_attention: ["ui.slurp.messages.overview.intent.inviteAttention", "Invite Attention"],
    be_desired: ["ui.slurp.messages.overview.intent.beDesired", "Be Desired"],
    tease: ["ui.slurp.messages.overview.intent.tease", "Tease"],
    build_tension: ["ui.slurp.messages.overview.intent.buildTension", "Build Tension"],
    share: ["ui.slurp.messages.overview.intent.share", "Share"],
    sell_access: ["ui.slurp.messages.overview.intent.sellAccess", "Sell Access"],
    promote_content: ["ui.slurp.messages.overview.intent.promoteContent", "Promote Content"],
    request_custom: ["ui.slurp.messages.overview.intent.requestCustom", "Request Custom"],
    reward_loyalty: ["ui.slurp.messages.overview.intent.rewardLoyalty", "Reward Loyalty"],
    withdraw: ["ui.slurp.messages.overview.intent.withdraw", "Withdraw"],
  },
  modifier: {
    just_posted: ["ui.slurp.messages.overview.modifier.justPosted", "Just Posted"],
    post_landed: ["ui.slurp.messages.overview.modifier.postLanded", "Post Landed"],
    post_flopped: ["ui.slurp.messages.overview.modifier.postFlopped", "Post Flopped"],
    afterglow: ["ui.slurp.messages.overview.modifier.afterglow", "Afterglow"],
    overexposed: ["ui.slurp.messages.overview.modifier.overexposed", "Overexposed"],
    paid_well: ["ui.slurp.messages.overview.modifier.paidWell", "Paid Well"],
    goal_hit: ["ui.slurp.messages.overview.modifier.goalHit", "Goal Hit"],
    lapse_sting: ["ui.slurp.messages.overview.modifier.lapseSting", "Lapse Sting"],
    tipsy: ["ui.slurp.messages.overview.modifier.tipsy", "Tipsy"],
    tired: ["ui.slurp.messages.overview.modifier.tired", "Tired"],
    rattled: ["ui.slurp.messages.overview.modifier.rattled", "Rattled"],
  },
  posture: {
    open: ["ui.slurp.messages.overview.posture.open", "Open"],
    friendly: ["ui.slurp.messages.overview.posture.friendly", "Friendly"],
    playful: ["ui.slurp.messages.overview.posture.playful", "Playful"],
    teasing: ["ui.slurp.messages.overview.posture.teasing", "Teasing"],
    professional: ["ui.slurp.messages.overview.posture.professional", "Professional"],
    guarded: ["ui.slurp.messages.overview.posture.guarded", "Guarded"],
    distant: ["ui.slurp.messages.overview.posture.distant", "Distant"],
    defensive: ["ui.slurp.messages.overview.posture.defensive", "Defensive"],
    rejecting: ["ui.slurp.messages.overview.posture.rejecting", "Rejecting"],
  },
  adultLevel: {
    ordinary: ["ui.slurp.messages.overview.adultLevel.ordinary", "Ordinary"],
    suggestive: ["ui.slurp.messages.overview.adultLevel.suggestive", "Suggestive"],
    provocative: ["ui.slurp.messages.overview.adultLevel.provocative", "Provocative"],
    intimate: ["ui.slurp.messages.overview.adultLevel.intimate", "Intimate"],
    explicit: ["ui.slurp.messages.overview.adultLevel.explicit", "Explicit"],
  },
  tier: {
    stranger: ["ui.slurp.rapport.tier.stranger", "Stranger"],
    acquaintance: ["ui.slurp.rapport.tier.acquaintance", "Acquaintance"],
    regular: ["ui.slurp.rapport.tier.regular", "Regular"],
    favourite: ["ui.slurp.rapport.tier.favourite", "Favourite"],
    whale: ["ui.slurp.rapport.tier.whale", "Whale"],
  },
  audienceTone: {
    warm: ["ui.slurp.messages.overview.audienceTone.warm", "Warm"],
    mixed: ["ui.slurp.messages.overview.audienceTone.mixed", "Mixed"],
    unfiltered: ["ui.slurp.messages.overview.audienceTone.unfiltered", "Unfiltered"],
  },
  // "none" reads "Not now" (OVERVIEW_TEXT.notNow).
  pictures: {
    friendly: ["ui.slurp.messages.overview.pictures.friendly", "Friendly"],
    hostile: ["ui.slurp.messages.overview.pictures.hostile", "Hostile"],
  },
  // The panel's own reading of the mood figure (moodWord), not a stored value.
  mood: {
    warm: ["ui.slurp.messages.overview.mood.warm", "Warm"],
    open: ["ui.slurp.messages.overview.mood.open", "Open"],
    neutral: ["ui.slurp.messages.overview.mood.neutral", "Neutral"],
    cooling: ["ui.slurp.messages.overview.mood.cooling", "Cooling"],
    cold: ["ui.slurp.messages.overview.mood.cold", "Cold"],
  },
} as const satisfies Record<string, Record<string, Label>>;
export type SlpDetailValueKind = keyof typeof VALUES;

/** A state value's name. State is read back unchecked, so a value outside the table shows humanized, as recorded. */
export function slpDetailValue(t: SlpLocalize, kind: SlpDetailValueKind, value: string): string {
  const entry = (VALUES[kind] as Record<string, Label | undefined>)[value];
  return entry ? say(t, entry) : humanizeValue(value);
}

// "Where you stand with them · warm right now", one whole sentence per moodWord.
const STANDING: Record<string, Label> = {
  warm: ["ui.slurp.messages.overview.standing.warm", "Where you stand with them · warm right now"],
  open: ["ui.slurp.messages.overview.standing.open", "Where you stand with them · open right now"],
  neutral: ["ui.slurp.messages.overview.standing.neutral", "Where you stand with them · neutral right now"],
  cooling: ["ui.slurp.messages.overview.standing.cooling", "Where you stand with them · cooling right now"],
  cold: ["ui.slurp.messages.overview.standing.cold", "Where you stand with them · cold right now"],
};
export const slpStandingLine = (t: SlpLocalize, mood: number) => say(t, STANDING[moodWord(mood)]);

// The Creator section's summary, one whole phrase per bandWord.
const ENERGY: Record<string, Label> = {
  low: ["ui.slurp.messages.overview.energy.low", "{{emotion}} · low energy"],
  medium: ["ui.slurp.messages.overview.energy.medium", "{{emotion}} · medium energy"],
  high: ["ui.slurp.messages.overview.energy.high", "{{emotion}} · high energy"],
  urgent: ["ui.slurp.messages.overview.energy.urgent", "{{emotion}} · urgent energy"],
};
export const slpEnergyLine = (t: SlpLocalize, emotion: string, energy: number) =>
  say(t, ENERGY[bandWord(energy)], { emotion: slpDetailValue(t, "emotion", emotion) });

// The server's verdicts (escalation.blockedBy, pictures.blockedBy). An unknown one reads as no block, as before.
const ESCALATION_BLOCK: Record<string, Label> = {
  falling: [
    "ui.slurp.messages.overview.escalationBlock.falling",
    "Comfort or desire has dropped below this step, so it is easing back one.",
  ],
  respect: ["ui.slurp.messages.overview.escalationBlock.respect", "Not thinking well enough of this fan yet."],
  resentment: ["ui.slurp.messages.overview.escalationBlock.resentment", "Holding a grudge against this fan."],
  posture: ["ui.slurp.messages.overview.escalationBlock.posture", "Gone guarded with this fan."],
  comfort: ["ui.slurp.messages.overview.escalationBlock.comfort", "Not comfortable enough with this fan yet."],
  desire: ["ui.slurp.messages.overview.escalationBlock.desire", "Not wanting more from this conversation right now."],
};
export const slpEscalationBlock = (t: SlpLocalize, reason: string | null | undefined) =>
  reason && ESCALATION_BLOCK[reason] ? say(t, ESCALATION_BLOCK[reason]) : null;

const PICTURE_BLOCK: Record<string, Label> = {
  support: ["ui.slurp.messages.overview.pictureBlock.support", "Slurp Support's chat never gets pictures."],
  cooling_off: ["ui.slurp.messages.overview.pictureBlock.coolingOff", "Taking space from this conversation."],
  images_off: ["ui.slurp.messages.overview.pictureBlock.imagesOff", "This Creator's Images switch is off."],
  stance: ["ui.slurp.messages.overview.pictureBlock.stance", "Not warm enough toward this fan for a picture yet."],
  energy: ["ui.slurp.messages.overview.pictureBlock.energy", "Too tired for a picture right now."],
  posture: ["ui.slurp.messages.overview.pictureBlock.posture", "Guarded with this fan right now."],
  comfort: [
    "ui.slurp.messages.overview.pictureBlock.comfort",
    "Not comfortable enough with this fan for a spicy picture.",
  ],
  respect: [
    "ui.slurp.messages.overview.pictureBlock.respect",
    "Not thinking well enough of this fan for a spicy picture.",
  ],
};
export const slpPictureBlock = (t: SlpLocalize, reason: string | null | undefined) =>
  reason && PICTURE_BLOCK[reason] ? say(t, PICTURE_BLOCK[reason]) : undefined;

const ADULT_LEVEL_HINT: Record<string, Label> = {
  ordinary: [
    "ui.slurp.messages.overview.adultLevelHint.ordinary",
    "Ordinary conversation. Nothing adult is on the table here yet.",
  ],
  suggestive: [
    "ui.slurp.messages.overview.adultLevelHint.suggestive",
    "Flirting and innuendo. Hints, but not more than that.",
  ],
  provocative: ["ui.slurp.messages.overview.adultLevelHint.provocative", "Openly forward. Says it plainly."],
  intimate: ["ui.slurp.messages.overview.adultLevelHint.intimate", "Explicitly intimate, and personal about it."],
  explicit: ["ui.slurp.messages.overview.adultLevelHint.explicit", "No limit beyond the ones the Creator sets."],
};
export const slpAdultLevelHint = (t: SlpLocalize, level: string) =>
  ADULT_LEVEL_HINT[level] ? say(t, ADULT_LEVEL_HINT[level]) : undefined;

// Everything else the panel writes. Counted lines have `_one`/`_other` forms in en.json.
const OVERVIEW_TEXT = {
  title: ["ui.slurp.messages.overview.title", "Conversation overview"],
  advancedLine: ["ui.slurp.messages.overview.advancedLine", "Rapport {{score}}/100 · mood {{mood}}"],
  detailLevel: ["ui.slurp.messages.overview.detailLevel", "Detail level"],
  basic: ["ui.slurp.messages.overview.basic", "Basic"],
  advanced: ["ui.slurp.messages.overview.advanced", "Advanced"],
  creatorNow: ["ui.slurp.messages.overview.creatorNow", "Creator right now"],
  energyHint: ["ui.slurp.messages.overview.energyHint", "Effort available for replies and pictures."],
  arousalHint: ["ui.slurp.messages.overview.arousalHint", "Sexual attention. It is never permission on its own."],
  exposureHint: [
    "ui.slurp.messages.overview.exposureHint",
    "How far out on a limb the Creator is in public. It fades overnight.",
  ],
  trueNowCount: ["ui.slurp.messages.overview.trueNowCount", "True right now ({{number}})"],
  nothingToday: ["ui.slurp.messages.overview.nothingToday", "Nothing in particular today."],
  thisConversation: ["ui.slurp.messages.overview.thisConversation", "This conversation"],
  adultLevelRises: ["ui.slurp.messages.overview.adultLevelRises", "It rises one step at a time and never skips."],
  boundaries: ["ui.slurp.messages.overview.boundaries", "Boundaries and trust"],
  escalationBlocked: ["ui.slurp.messages.overview.escalationBlocked", "Escalation blocked"],
  escalationAllowed: ["ui.slurp.messages.overview.escalationAllowed", "Escalation allowed"],
  adultEscalationBlocked: ["ui.slurp.messages.overview.adultEscalationBlocked", "Adult escalation blocked"],
  adultEscalationAllowed: ["ui.slurp.messages.overview.adultEscalationAllowed", "Adult escalation allowed"],
  atTop: ["ui.slurp.messages.overview.atTop", "Already at the top step."],
  barCleared: [
    "ui.slurp.messages.overview.barCleared",
    "Comfort, respect and posture all clear the bar the Creator sets.",
  ],
  takingSpace: ["ui.slurp.messages.overview.takingSpace", "Taking space from this conversation"],
  noAnswerUntil: ["ui.slurp.messages.overview.noAnswerUntil", "No answer until the cool-off ends."],
  notCooling: ["ui.slurp.messages.overview.notCooling", "Not cooling off"],
  rapportBreakdown: ["ui.slurp.messages.overview.rapportBreakdown", "Rapport breakdown"],
  nothingMoved: ["ui.slurp.messages.overview.nothingMoved", "Nothing has moved the score yet."],
  context: ["ui.slurp.messages.overview.context", "Context"],
  available: ["ui.slurp.messages.overview.available", "Available"],
  away: ["ui.slurp.messages.overview.away", "Away"],
  nothingRecorded: ["ui.slurp.messages.overview.nothingRecorded", "Nothing recorded"],
  backInMinutes: ["ui.slurp.messages.overview.backInMinutes", "~{{minutes}}min"],
  backInHours: ["ui.slurp.messages.overview.backInHours", "~{{hours}}hr"],
  notNow: ["ui.slurp.messages.overview.notNow", "Not now"],
  ordinaryDay: ["ui.slurp.messages.overview.ordinaryDay", "An ordinary day"],
  exactValues: ["ui.slurp.messages.overview.exactValues", "Exact values"],
  everyFigure: ["ui.slurp.messages.overview.everyFigure", "Every figure, as text"],
  creatorUpdated: ["ui.slurp.messages.overview.creatorUpdated", "Creator state updated {{time}}."],
  threadUpdated: ["ui.slurp.messages.overview.threadUpdated", "Conversation state updated {{time}}."],
  rightNow: ["ui.slurp.messages.overview.rightNow", "Right now"],
  howItIsGoing: ["ui.slurp.messages.overview.howItIsGoing", "How this conversation is going"],
  giveThemTime: [
    "ui.slurp.messages.overview.giveThemTime",
    "Give them some time. They will pick it back up afterwards.",
  ],
  aroundNow: ["ui.slurp.messages.overview.aroundNow", "Around right now"],
  awayNow: ["ui.slurp.messages.overview.awayNow", "Away right now"],
  answerWhenBack: ["ui.slurp.messages.overview.answerWhenBack", "They will answer when they are back."],
  goingOnToday: ["ui.slurp.messages.overview.goingOnToday", "What is going on for them today"],
  betweenYouTwo: ["ui.slurp.messages.overview.betweenYouTwo", "Between you two"],
  howClose: ["ui.slurp.messages.overview.howClose", "How close you are"],
  trust: ["ui.slurp.messages.overview.trust", "Trust"],
  desire: ["ui.slurp.messages.overview.desire", "Desire"],
  comfort: ["ui.slurp.messages.overview.comfort", "Comfort"],
  stillHurt: ["ui.slurp.messages.overview.stillHurt", "Still hurt"],
  fadesWhenTalked: ["ui.slurp.messages.overview.fadesWhenTalked", "It fades when you talk it out."],
  nothingForSale: ["ui.slurp.messages.overview.nothingForSale", "Nothing is for sale between you"],
  picturesFree: [
    "ui.slurp.messages.overview.picturesFree",
    "Pictures to you are free, and as far as the page goes anywhere.",
  ],
  whatCanHappen: ["ui.slurp.messages.overview.whatCanHappen", "What can happen here"],
  howFar: ["ui.slurp.messages.overview.howFar", "How far this has got"],
  asFarForNow: ["ui.slurp.messages.overview.asFarForNow", "This is as far as it goes for now"],
  goneAsFar: ["ui.slurp.messages.overview.goneAsFar", "This has gone as far as it goes"],
  roomToGo: ["ui.slurp.messages.overview.roomToGo", "There is room for this to go further"],
  movesWhenThatDoes: [
    "ui.slurp.messages.overview.movesWhenThatDoes",
    "It moves when that does, and it never skips a step.",
  ],
  risesWhileWanted: [
    "ui.slurp.messages.overview.risesWhileWanted",
    "It rises a step at a time, and only while you are somebody the Creator wants and thinks well of.",
  ],
  notSendingPictures: ["ui.slurp.messages.overview.notSendingPictures", "Not sending pictures right now"],
  openToPictures: ["ui.slurp.messages.overview.openToPictures", "Open to sending pictures"],
  changesAsWarms: ["ui.slurp.messages.overview.changesAsWarms", "This changes as the conversation warms up."],
  sendsIfCalled: ["ui.slurp.messages.overview.sendsIfCalled", "Sends one if the conversation calls for it."],
  betweenYou: ["ui.slurp.messages.overview.betweenYou", "Between you"],
  // One coin rule: the amount and the glyph (SlpCoinText), never the word.
  coinsSpent: ["ui.slurp.messages.overview.coinsSpent", "{{amount}} <coin/> spent"],
  whereYouStand: ["ui.slurp.messages.relationshipTier", "Where you stand"],
  standHint: ["ui.slurp.messages.overview.standHint", "It moves with time, conversation and what you have spent."],
  spentWithThem: ["ui.slurp.messages.relationshipSpent", "Spent with them"],
  strikes: ["ui.slurp.messages.overview.strikes", "{{count}} strikes on this conversation"],
  twoStrikes: ["ui.slurp.messages.overview.twoStrikes", "Two inside a fortnight and they stop answering for good."],
} as const satisfies Record<string, Label>;
export type SlpOverviewText = keyof typeof OVERVIEW_TEXT;

export const slpOverviewText = (t: SlpLocalize, name: SlpOverviewText, values?: Record<string, unknown>) =>
  say(t, OVERVIEW_TEXT[name], values);

/** Every [key, English] the panel can show, for the regression's catalog check. */
export const SLP_OVERVIEW_LABELS: readonly Label[] = [
  ...Object.values(SLP_DETAIL_FIELDS),
  ...Object.values(VALUES).flatMap((table) => Object.values(table)),
  ...Object.values(STANDING),
  ...Object.values(ENERGY),
  ...Object.values(ESCALATION_BLOCK),
  ...Object.values(PICTURE_BLOCK),
  ...Object.values(ADULT_LEVEL_HINT),
  ...Object.values(OVERVIEW_TEXT),
];

export type SlpDetailFieldSpec = {
  value: string | number;
  min?: number;
  max?: number;
  options?: readonly string[];
  text?: boolean;
  /** A text field's limit; 500 when unset. */
  maxLength?: number;
  multiple?: boolean;
  step?: number;
  patch: (value: string | number) => SlpMessageDetailsPatch;
};

/** The editable fields by id, each with the patch a save sends. */
export function slpMessageDetailFields(relationship: SlurpFanRelationship): Record<string, SlpDetailFieldSpec> {
  const fields: Record<string, SlpDetailFieldSpec> = {};
  for (const [group, schema, ids] of [
    [
      "creatorState",
      slpCreatorDetailsSchema,
      {
        emotion: "Emotion",
        intent: "Intent",
        energy: "Energy",
        arousal: "Arousal",
        exposure: "Exposure",
        emotionIntensity: "Emotion intensity",
      },
    ],
    [
      "threadState",
      slpConversationDetailsSchema,
      {
        posture: "Posture",
        adultLevel: "Adult level",
        familiarity: "Familiarity",
        sexualComfort: "Sexual comfort",
        emotionalTrust: "Emotional trust",
        respect: "Respect",
        resentment: "Resentment",
        threadDesire: "Conversation desire",
      },
    ],
  ] as const) {
    for (const [key, id] of Object.entries(ids)) {
      const shape = (schema.shape as Record<string, z.ZodOptional<z.ZodTypeAny>>)[key];
      const inner = shape.unwrap();
      fields[id] = {
        value: (relationship[group] as Record<string, string | number>)[key],
        min: 0,
        max: 100,
        options: "options" in inner ? (inner.options as readonly string[]) : undefined,
        patch: (value) => ({ [group]: { [key]: value } }),
      };
    }
  }
  fields["Creator updated at"] = {
    value: relationship.creatorState.updatedAt,
    text: true,
    patch: (value) => ({ creatorState: { updatedAt: String(value) } }),
  };
  fields["Conversation updated at"] = {
    value: relationship.threadState.updatedAt,
    text: true,
    patch: (value) => ({ threadState: { updatedAt: String(value) } }),
  };
  fields["Cool-off until"] = {
    value: relationship.coolUntil ?? "",
    text: true,
    patch: (value) => ({ coolUntil: String(value) || null }),
  };
  fields.Mood = { value: relationship.mood, min: -100, max: 100, patch: (value) => ({ mood: Number(value) }) };
  fields.Rapport = {
    value: relationship.score,
    min: 0,
    max: 100,
    step: 0.1,
    patch: (value) => ({ score: Number(value) }),
  };
  fields.Tier = {
    value: relationship.tier,
    options: slpMessageDetailsSchema.shape.tier.unwrap().options,
    patch: (value) => ({ tier: value as SlpMessageDetailsPatch["tier"] }),
  };
  fields.Strikes = { value: relationship.strikes, min: 0, max: 100, patch: (value) => ({ strikes: Number(value) }) };
  fields.Spent = {
    value: relationship.spentCoins,
    min: 0,
    max: Math.min(1000000000, Math.max(10000, relationship.spentCoins * 2)),
    patch: (value) => ({ spentCoins: Number(value) }),
  };
  fields.Availability = {
    value: relationship.availability.online ? "available" : "away",
    options: ["available", "away"],
    patch: (value) => ({
      availability: { online: value === "available", ...(value === "available" ? { minutesUntilOnline: 0 } : {}) },
    }),
  };
  fields["Back in"] = {
    value: relationship.availability.minutesUntilOnline ?? 0,
    min: 0,
    max: 10080,
    patch: (value) => ({ availability: { minutesUntilOnline: Number(value), online: Number(value) === 0 } }),
  };
  fields.Activity = {
    value: relationship.availability.activity ?? "",
    text: true,
    patch: (value) => ({ availability: { activity: String(value) || null } }),
  };
  fields["Day vibe"] = {
    value: relationship.dayVibe ?? "",
    text: true,
    maxLength: 2000,
    patch: (value) => ({ dayVibe: String(value) || null }),
  };
  fields["Audience tone"] = {
    value: relationship.audienceTone,
    options: slpMessageDetailsSchema.shape.audienceTone.unwrap().options,
    patch: (value) => ({ audienceTone: value as SlpMessageDetailsPatch["audienceTone"] }),
  };
  fields.Pictures = {
    value: relationship.imageMode,
    options: slpMessageDetailsSchema.shape.imageMode.unwrap().options,
    patch: (value) => ({ imageMode: value as SlpMessageDetailsPatch["imageMode"] }),
  };
  fields["True right now"] = {
    value: relationship.creatorState.modifiers.map((modifier) => modifier.kind).join(","),
    multiple: true,
    options: slpCreatorDetailsSchema.shape.modifiers.unwrap().element.shape.kind.options,
    patch: (value) => ({
      creatorState: {
        modifiers: String(value)
          .split(",")
          .filter(Boolean)
          .slice(0, 4)
          .map((kind) => ({
            kind: kind as NonNullable<NonNullable<SlpMessageDetailsPatch["creatorState"]>["modifiers"]>[number]["kind"],
            until:
              relationship.creatorState.modifiers.find((entry) => entry.kind === kind)?.until ??
              new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            source: relationship.creatorState.modifiers.find((entry) => entry.kind === kind)?.source ?? "Details",
          })),
      },
    }),
  };
  for (const entry of relationship.contributions)
    fields[`contribution:${entry.key}`] = {
      value: entry.points,
      min: -100,
      max: 100,
      step: 0.1,
      patch: (value) => ({ contributionPoints: { [entry.key]: Number(value) } }),
    };
  return fields;
}
