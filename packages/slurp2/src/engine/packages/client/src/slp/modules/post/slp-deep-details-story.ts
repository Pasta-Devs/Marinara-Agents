import type { SlpDeepDetailsRecord, SlpDeepDetailsResponse } from "../../../../../shared/src/slp/slp-deep-details.js";
import { readSlpPurpose, type SlpPurpose } from "../../../../../shared/src/slp/slp-post-purpose.js";
import { formatFullTime } from "../../base/ui/slp-date-time";
import type { SlpStepStatus } from "./SlpDeepDetailsParts";
import type { SlpFlowNode, SlpFlowRow } from "./slp-deep-details-flow";
import {
  costRow,
  pictureRow,
  sinceRow,
  spiceRow,
  steeringRow,
  togetherRow,
  voiceRow,
  writingRow,
} from "./slp-deep-details-story-rows";
import {
  clip,
  join,
  notRecorded,
  slpSay as say,
  slpWord as word,
  str,
  type SlpLabel,
  type SlpLocalize,
} from "./slp-deep-details-text";

export { slpDeepDetailsCost, slpEnhanceChanges } from "./slp-deep-details-story-rows";

/**
 * Deep details as a short story: what a post was for, what happened in it, who the Creator was
 * that day, the player's steering, the spice, who it was made with, the picture, the writing and the
 * cost. Plain in-world words from the stored record; nothing is re-read from today's settings. Pure,
 * so the phone summary and the tests read one model: the view hands in Slurp's `t`.
 */

export type SlpDeepChainStep = { label: string; text: string; state: "done" | "this" | "next" };

export type SlpDeepRowId =
  "why" | "happens" | "voice" | "steering" | "spice" | "together" | "picture" | "writing" | "cost" | "since";

export type SlpDeepRow = {
  id: SlpDeepRowId;
  title: string;
  /** One line of what happened. Null = nothing was recorded (the row does not open). */
  line: string | null;
  status?: SlpStepStatus;
  /** The purpose chain: tease → drop, poll → answer, a pack's moment. */
  chain?: SlpDeepChainStep[];
  /** Plain sentences. */
  sentences?: string[];
  /** Bulleted details, each with a muted note of what it is. */
  items?: { text: string; note: string | null }[];
  /** A line quoted as it was given (their voice, the brief for the moment). */
  quote?: { label: string; text: string } | null;
  /** What the enhance step changed in the picture prompt. */
  changes?: { added: string[]; dropped: string[] } | null;
  facts?: [string, string | null][];
  blocks?: { label: string; text: string }[];
};

/** What the post or Story was for, in plain words. Null on posts made before purposes existed. */
export function slpPurposeSentence(t: SlpLocalize, purpose: SlpPurpose | null, locale = "en"): string | null {
  if (!purpose) return null;
  const time = (value: string) => formatFullTime(value, locale) || value;
  switch (purpose.kind) {
    case "tease":
      return purpose.postId
        ? say(t, "ui.slurp.deepDetails.story.purpose.teaseUp", "Teased a locked drop, which is up now")
        : purpose.dropAt
          ? say(t, "ui.slurp.deepDetails.story.purpose.teaseDue", "Teases a locked drop due {{time}}", {
              time: time(purpose.dropAt),
            })
          : say(t, "ui.slurp.deepDetails.story.purpose.teaseLocked", "Teases what is behind the lock");
    case "drop":
      return purpose.teasePostId
        ? say(t, "ui.slurp.deepDetails.story.purpose.dropPromised", "The drop an earlier tease promised")
        : say(t, "ui.slurp.deepDetails.story.purpose.dropNew", "A new locked drop");
    case "behind_the_scenes":
      return say(t, "ui.slurp.deepDetails.story.purpose.behindTheScenes", "Behind the scenes of a shoot");
    case "promote":
      return purpose.subject === "brand"
        ? say(t, "ui.slurp.deepDetails.story.purpose.promoteBrand", "A paid partnership")
        : purpose.subject === "couple"
          ? say(t, "ui.slurp.deepDetails.story.purpose.promoteCouple", "A moment of their couple story")
          : say(t, "ui.slurp.deepDetails.story.purpose.promoteCollab", "Promotes a collab");
    case "storyline":
      return say(t, "ui.slurp.deepDetails.story.purpose.storyline", "A beat of their storyline");
    case "answer_fans":
      return say(t, "ui.slurp.deepDetails.story.purpose.answerFans", "Gives fans what they asked for");
    case "thanks":
      return say(t, "ui.slurp.deepDetails.story.purpose.thanks", "Thanks fans");
    case "daily_life":
      return say(t, "ui.slurp.deepDetails.story.purpose.dailyLife", "A moment from their day");
    case "poll_answer":
      return say(t, "ui.slurp.deepDetails.story.purpose.pollAnswer", "What fans picked in a Story poll: {{answer}}", {
        answer: purpose.answer ?? "?",
      });
    case "new_post":
      return say(t, "ui.slurp.deepDetails.story.purpose.newPost", "Story that points to a new post");
    case "countdown":
      return purpose.postId
        ? say(t, "ui.slurp.deepDetails.story.purpose.countdownUp", "Story that counted down to a drop, which is up now")
        : say(t, "ui.slurp.deepDetails.story.purpose.countdown", "Story that counts down to a drop");
    case "poll":
      return purpose.answeredAt
        ? say(t, "ui.slurp.deepDetails.story.purpose.pollAnswered", "Story poll, answered in a later post")
        : say(t, "ui.slurp.deepDetails.story.purpose.poll", "Story poll: fans pick the next post");
    case "day_in_life":
      return say(t, "ui.slurp.deepDetails.story.purpose.dayInLife", "Story {{part}} of their day", {
        part: purpose.part ?? 2,
      });
    case "comment_reaction":
      return purpose.comment?.handle
        ? say(
            t,
            "ui.slurp.deepDetails.story.purpose.commentReactionBy",
            "Story that answers a comment by @{{handle}}",
            {
              handle: purpose.comment.handle,
            },
          )
        : say(t, "ui.slurp.deepDetails.story.purpose.commentReaction", "Story that answers a comment");
  }
}

const EVERYDAY: SlpLabel = ["ui.slurp.deepDetails.story.intent.casual", "An everyday post"];

/** Older posts have no purpose: their intent, in the same plain words. */
const INTENT_WORDS: Record<string, SlpLabel> = {
  casual: EVERYDAY,
  teaser: ["ui.slurp.deepDetails.story.intent.teaser", "A free peek at what is behind the lock"],
  set: ["ui.slurp.deepDetails.story.intent.set", "A photo set"],
  behind_the_scenes: ["ui.slurp.deepDetails.story.intent.behindTheScenes", "Behind the scenes"],
  request: ["ui.slurp.deepDetails.story.intent.request", "Something fans asked for"],
  appreciation: ["ui.slurp.deepDetails.story.intent.appreciation", "A thank-you to fans"],
  callback: ["ui.slurp.deepDetails.story.intent.callback", "A callback to an earlier post"],
  business: ["ui.slurp.deepDetails.story.intent.business", "Business"],
};

type Beat = NonNullable<NonNullable<SlpDeepDetailsRecord["planner"]>["beat"]>;

/** A pack's dated moment is a life beat whose shared id starts with `occasion:`. */
const occasionOf = (beat: Beat | null | undefined) => (beat?.sharedId?.startsWith("occasion:") ? beat.anchor : null);

const occasionMoment = (t: SlpLocalize, occasion: string) =>
  say(t, "ui.slurp.deepDetails.story.why.occasionMoment", "A {{occasion}} moment", { occasion });

function purposeChain(
  t: SlpLocalize,
  data: SlpDeepDetailsResponse,
  purpose: SlpPurpose | null,
  locale: string,
): SlpDeepChainStep[] {
  const related = (id: string | undefined) => (id ? clip(data.related?.[id]?.text, 70) : null);
  const time = (value: string) => formatFullTime(value, locale) || value;
  const story = data.post.metadata.noodlerPostType === "story";
  // A line about this one is written whole for a Story and for a post.
  const self = ([storyKey, storyText]: SlpLabel, [postKey, postText]: SlpLabel) =>
    story ? say(t, storyKey, storyText) : say(t, postKey, postText);
  const label = {
    tease: say(t, "ui.slurp.deepDetails.story.chain.label.tease", "Tease"),
    drop: say(t, "ui.slurp.deepDetails.story.chain.label.drop", "Drop"),
    poll: say(t, "ui.slurp.deepDetails.story.chain.label.poll", "Poll"),
    answer: say(t, "ui.slurp.deepDetails.story.chain.label.answer", "Answer"),
  };
  switch (purpose?.kind) {
    case "tease":
      return [
        {
          label: label.tease,
          text: self(
            ["ui.slurp.deepDetails.story.chain.teaseThisStory", "This Story, free for everyone"],
            ["ui.slurp.deepDetails.story.chain.teaseThisPost", "This post, free for everyone"],
          ),
          state: "this",
        },
        purpose.postId
          ? {
              label: label.drop,
              text:
                related(purpose.postId) ??
                say(t, "ui.slurp.deepDetails.story.chain.lockedDropUp", "The locked drop is up"),
              state: "done",
            }
          : {
              label: label.drop,
              text: purpose.dropAt
                ? purpose.held
                  ? say(
                      t,
                      "ui.slurp.deepDetails.story.chain.lockedDueHeld",
                      "Locked, due {{time}} (the slot is held)",
                      {
                        time: time(purpose.dropAt),
                      },
                    )
                  : say(t, "ui.slurp.deepDetails.story.chain.lockedDue", "Locked, due {{time}}", {
                      time: time(purpose.dropAt),
                    })
                : say(t, "ui.slurp.deepDetails.story.chain.lockedNext", "Locked, coming next"),
              state: "next",
            },
      ];
    case "drop":
      return [
        {
          label: label.tease,
          text:
            related(purpose.teasePostId) ??
            say(t, "ui.slurp.deepDetails.story.chain.earlierTease", "An earlier free post hinted at it"),
          state: "done",
        },
        {
          label: label.drop,
          text: self(
            ["ui.slurp.deepDetails.story.chain.dropThisStory", "This Story, behind the lock"],
            ["ui.slurp.deepDetails.story.chain.dropThisPost", "This post, behind the lock"],
          ),
          state: "this",
        },
      ];
    case "countdown":
      return [
        {
          label: say(t, "ui.slurp.deepDetails.story.chain.label.countdown", "Countdown"),
          text: self(
            ["ui.slurp.deepDetails.story.chain.thisStory", "This Story"],
            ["ui.slurp.deepDetails.story.chain.thisPost", "This post"],
          ),
          state: "this",
        },
        purpose.postId
          ? {
              label: label.drop,
              text: related(purpose.postId) ?? say(t, "ui.slurp.deepDetails.story.chain.dropUp", "The drop is up"),
              state: "done",
            }
          : {
              label: label.drop,
              text: purpose.dropAt
                ? say(t, "ui.slurp.deepDetails.story.chain.due", "Due {{time}}", { time: time(purpose.dropAt) })
                : say(t, "ui.slurp.deepDetails.story.chain.comingNext", "Coming next"),
              state: "next",
            },
      ];
    case "poll":
      return [
        {
          label: label.poll,
          text: self(
            ["ui.slurp.deepDetails.story.chain.pollThisStory", "This Story asks fans to pick"],
            ["ui.slurp.deepDetails.story.chain.pollThisPost", "This post asks fans to pick"],
          ),
          state: "this",
        },
        {
          label: label.answer,
          text: purpose.answeredAt
            ? say(t, "ui.slurp.deepDetails.story.chain.answered", "A later post did what fans picked")
            : say(t, "ui.slurp.deepDetails.story.chain.answerNext", "A later post does what fans pick"),
          state: purpose.answeredAt ? "done" : "next",
        },
      ];
    case "poll_answer":
      return [
        {
          label: label.poll,
          text: related(purpose.pollPostId) ?? say(t, "ui.slurp.deepDetails.story.chain.storyPoll", "A Story poll"),
          state: "done",
        },
        {
          label: say(t, "ui.slurp.deepDetails.story.chain.label.fansPicked", "Fans picked"),
          text: purpose.answer ?? notRecorded(t),
          state: "done",
        },
        {
          label: label.answer,
          text: self(
            ["ui.slurp.deepDetails.story.chain.thisStory", "This Story"],
            ["ui.slurp.deepDetails.story.chain.thisPost", "This post"],
          ),
          state: "this",
        },
      ];
    case "new_post":
      return [
        {
          label: say(t, "ui.slurp.deepDetails.story.chain.label.newPost", "New post"),
          text: related(purpose.postId) ?? say(t, "ui.slurp.deepDetails.story.chain.newestPost", "Their newest post"),
          state: "done",
        },
        {
          label: say(t, "ui.slurp.deepDetails.story.chain.label.story", "Story"),
          text: say(t, "ui.slurp.deepDetails.story.chain.pointsTo", "This Story points to it"),
          state: "this",
        },
      ];
    case "comment_reaction":
      return purpose.comment
        ? [
            {
              label: say(t, "ui.slurp.deepDetails.story.chain.label.comment", "Comment"),
              text: purpose.comment.handle
                ? say(t, "ui.slurp.deepDetails.story.chain.commentBy", "@{{handle}}: “{{text}}”", {
                    handle: purpose.comment.handle,
                    text: clip(purpose.comment.text, 80),
                  })
                : say(t, "ui.slurp.deepDetails.story.quoted", "“{{text}}”", { text: clip(purpose.comment.text, 80) }),
              state: "done",
            },
            {
              label: say(t, "ui.slurp.deepDetails.story.chain.label.reply", "Reply"),
              text: say(t, "ui.slurp.deepDetails.story.chain.answersIt", "This Story answers it"),
              state: "this",
            },
          ]
        : [];
    default:
      return [];
  }
}

function whyRow(t: SlpLocalize, data: SlpDeepDetailsResponse, locale: string): SlpDeepRow {
  const details = data.details;
  const plan = details?.plan;
  const meta = data.post.metadata;
  const purpose = readSlpPurpose(meta);
  const intent = plan?.intent ?? str(meta.contentIntent);
  const beat = details?.planner?.beat;
  const occasion = occasionOf(beat);
  const chain = purposeChain(t, data, purpose, locale);
  if (occasion) {
    chain.unshift({
      label: say(t, "ui.slurp.deepDetails.story.chain.label.occasion", "Occasion"),
      text: occasionMoment(t, occasion),
      state: "done",
    });
  }
  if (plan?.project) {
    chain.unshift({
      label: say(t, "ui.slurp.deepDetails.story.chain.label.storyline", "Storyline"),
      text: join([
        plan.project.title,
        plan.project.chapter &&
          say(t, "ui.slurp.deepDetails.story.why.chapter", "chapter “{{chapter}}”", { chapter: plan.project.chapter }),
      ]),
      state: "done",
    });
  }
  const sentences = [
    details?.direction
      ? say(t, "ui.slurp.deepDetails.story.why.asked", "You asked for it: “{{direction}}”", {
          direction: clip(details.direction, 160),
        })
      : null,
    data.plan?.topic
      ? say(t, "ui.slurp.deepDetails.story.why.promise", "It keeps a promise to a fan: {{topic}}.", {
          topic: data.plan.topic,
        })
      : null,
    plan?.demandTopic
      ? say(t, "ui.slurp.deepDetails.story.why.demand", "Subscribers kept asking for {{topic}}.", {
          topic: plan.demandTopic,
        })
      : null,
    plan?.teaser && purpose?.kind !== "tease"
      ? say(t, "ui.slurp.deepDetails.story.why.teaser", "A free peek at what subscribers get.")
      : null,
    plan?.reusedFromPostId || str(meta.reusedFromPostId)
      ? say(t, "ui.slurp.deepDetails.story.why.reused", "It reuses a picture from an earlier post.")
      : null,
  ].filter((value): value is string => Boolean(value));
  const line =
    slpPurposeSentence(t, purpose, locale) ??
    (occasion ? occasionMoment(t, occasion) : null) ??
    (intent ? word(t, INTENT_WORDS[intent], intent) : null);
  return {
    id: "why",
    title: say(t, "ui.slurp.deepDetails.story.why.title", "Why it went up"),
    line: line ?? (details ? say(t, ...EVERYDAY) : null),
    chain: chain.length > 1 || occasion || plan?.project ? chain : undefined,
    sentences,
    facts: [
      [
        say(t, "ui.slurp.deepDetails.story.why.whoSeesIt", "Who sees it"),
        data.post.access === "locked"
          ? say(t, "ui.slurp.deepDetails.story.why.subscribersAndUnlocks", "Subscribers and unlocks")
          : say(t, "ui.slurp.deepDetails.story.why.everyone", "Everyone"),
      ],
      [
        say(t, "ui.slurp.deepDetails.row.planned", "Planned"),
        data.plan ? formatFullTime(data.plan.plannedAt, locale) || null : null,
      ],
      [say(t, "ui.slurp.deepDetails.row.postNumber", "Post number"), details ? String(details.sequence + 1) : null],
    ],
  };
}

const BEAT_SOURCE: Record<string, SlpLabel> = {
  steer: ["ui.slurp.deepDetails.story.beatSource.steer", "From what you steer them towards"],
  arc: ["ui.slurp.deepDetails.story.beatSource.arc", "A chapter of their storyline"],
  life: ["ui.slurp.deepDetails.story.beatSource.life", "A day-to-day moment of their life"],
  collab: ["ui.slurp.deepDetails.story.beatSource.collab", "From a collab"],
  sponsor: ["ui.slurp.deepDetails.story.beatSource.sponsor", "From a brand deal"],
  rival: ["ui.slurp.deepDetails.story.beatSource.rival", "From a rivalry"],
  couple: ["ui.slurp.deepDetails.story.beatSource.couple", "From their love life"],
  people: ["ui.slurp.deepDetails.story.beatSource.people", "From someone in their life"],
  places: ["ui.slurp.deepDetails.story.beatSource.places", "From a place they often are"],
  work: ["ui.slurp.deepDetails.story.beatSource.work", "From their work"],
  objects: ["ui.slurp.deepDetails.story.beatSource.objects", "From something of theirs"],
  habits: ["ui.slurp.deepDetails.story.beatSource.habits", "From one of their habits"],
  runningJokes: ["ui.slurp.deepDetails.story.beatSource.runningJokes", "From a running joke of theirs"],
};

function beatSource(t: SlpLocalize, beat: Beat): string {
  if (beat.nudgeId) return say(t, "ui.slurp.deepDetails.story.beatSource.idea", "Your idea for them");
  if (beat.sharedId?.startsWith("poll:")) {
    return say(t, "ui.slurp.deepDetails.story.beatSource.poll", "What fans picked in a Story poll");
  }
  const occasion = occasionOf(beat);
  if (occasion) return say(t, "ui.slurp.deepDetails.story.beatSource.occasion", "Part of {{occasion}}", { occasion });
  return (
    word(t, BEAT_SOURCE[beat.anchorKind], null) ??
    say(t, "ui.slurp.deepDetails.story.beatSource.card", "From their card")
  );
}

function happensRow(t: SlpLocalize, data: SlpDeepDetailsResponse): SlpDeepRow {
  const details = data.details;
  const beat = details?.planner?.beat ?? null;
  const angle = details?.angle;
  const claim = details?.planner?.claimCheck;
  const scene = join([angle?.place, angle?.moment, angle?.company]);
  const sentences = [
    beat ? say(t, "ui.slurp.deepDetails.story.happens.source", "{{source}}.", { source: beatSource(t, beat) }) : null,
    beat?.reference
      ? say(t, "ui.slurp.deepDetails.story.happens.callback", "It can call back to this: {{reference}}", {
          reference: clip(beat.reference.text, 140),
        })
      : null,
    claim && claim.revised
      ? claim.ok
        ? say(
            t,
            "ui.slurp.deepDetails.story.happens.claimFixed",
            "The first draft got a fact about their life wrong, so it was fixed once.",
          )
        : say(
            t,
            "ui.slurp.deepDetails.story.happens.claimStillWrong",
            "The draft still got a fact about their life wrong after one fix.",
          )
      : claim && !claim.ok
        ? say(t, "ui.slurp.deepDetails.story.happens.claimWrong", "The draft got a fact about their life wrong.")
        : null,
  ].filter((value): value is string => Boolean(value));
  return {
    id: "happens",
    title: say(t, "ui.slurp.deepDetails.story.happens.title", "What happens"),
    line: beat
      ? (clip(beat.anchor, 80) ?? beatSource(t, beat))
      : scene || (details ? say(t, "ui.slurp.deepDetails.story.happens.leftToMoment", "Left to the moment") : null),
    status: claim && !claim.ok ? "rejected" : undefined,
    quote: beat
      ? { label: say(t, "ui.slurp.deepDetails.story.happens.planned", "The moment Slurp planned"), text: beat.line }
      : null,
    sentences,
    facts: [
      [say(t, "ui.slurp.deepDetails.story.happens.where", "Where"), angle?.place ?? null],
      [say(t, "ui.slurp.deepDetails.story.happens.when", "When"), angle?.moment ?? null],
      [
        say(t, "ui.slurp.deepDetails.story.happens.whoIsThere", "Who is there"),
        angle?.company ?? (beat?.cast.length ? beat.cast.join(", ") : null),
      ],
      [
        say(t, "ui.slurp.deepDetails.story.happens.whatWasOff", "What was off"),
        claim && !claim.ok ? claim.problems.join("; ") || null : null,
      ],
    ],
  };
}

/** The summary rows, in reading order. Rows that do not apply to this post are left out. */
export function buildSlpDeepDetailsStory(t: SlpLocalize, data: SlpDeepDetailsResponse, locale = "en"): SlpDeepRow[] {
  const name = data.creator.displayName.trim().split(/\s+/u)[0] || data.creator.displayName;
  return [
    whyRow(t, data, locale),
    happensRow(t, data),
    voiceRow(t, data, name),
    steeringRow(t, data),
    spiceRow(t, data, name),
    togetherRow(t, data, name),
    pictureRow(t, data, locale),
    writingRow(t, data, locale),
    costRow(t, data),
    sinceRow(t, data, locale),
  ].filter((row): row is SlpDeepRow => Boolean(row));
}

/** Where each story row joins the chart: its column, the steps it feeds, and why it matters. */
const fact = (label: string, value: string | null | undefined): SlpFlowRow => ({
  label,
  value: value ?? null,
  note: null,
});

/** A row whose long text opens on demand, like the chart's own rows. */
const row = (label: string, text: string): SlpFlowRow => {
  const value = clip(text, 120);
  return { label, value, text: text.trim() !== value ? text.trim() : null, note: null };
};

export const SLP_STORY_NODES: Partial<
  Record<SlpDeepRowId, { column: number; feeds: [string, SlpLabel][]; why: SlpLabel }>
> = {
  why: {
    column: 0,
    feeds: [["plan", ["ui.slurp.deepDetails.story.edge.purpose", "purpose"]]],
    why: [
      "ui.slurp.deepDetails.story.node.why",
      "Every post has one job, and some lead to the next: a tease to its drop, a poll to its answer.",
    ],
  },
  together: {
    column: 0,
    feeds: [["plan", ["ui.slurp.deepDetails.story.edge.madeWith", "made with"]]],
    why: [
      "ui.slurp.deepDetails.story.node.together",
      "Collabs, brand deals, rivalries and couples change who is in the post and who gets paid.",
    ],
  },
  steering: {
    column: 1,
    feeds: [
      ["angle", ["ui.slurp.deepDetails.story.edge.yourIdea", "your idea"]],
      ["writing-prompt", ["ui.slurp.deepDetails.story.edge.yourSteering", "your steering"]],
    ],
    why: [
      "ui.slurp.deepDetails.story.node.steering",
      "You pick what happens. The Creator decides how, in their own way.",
    ],
  },
  voice: {
    column: 2,
    feeds: [["writing-prompt", ["ui.slurp.deepDetails.story.edge.whoTheyAre", "who they are"]]],
    why: [
      "ui.slurp.deepDetails.story.node.voice",
      "A few true details and a line of their own keep one Creator from sounding like every other.",
    ],
  },
  spice: {
    column: 2,
    feeds: [
      ["writing-prompt", ["ui.slurp.deepDetails.story.edge.spice", "spice"]],
      ["brief", ["ui.slurp.deepDetails.story.edge.pictureLevel", "picture level"]],
    ],
    why: [
      "ui.slurp.deepDetails.story.node.spice",
      "How far the post goes, never past the Creator's level or the Slurp-wide limit.",
    ],
  },
};

export function slpStoryNode(t: SlpLocalize, story: SlpDeepRow): SlpFlowNode | null {
  const place = SLP_STORY_NODES[story.id];
  if (!place) return null;
  const outputs: SlpFlowRow[] = [
    ...(story.chain ?? []).map((step) =>
      fact(
        step.state === "next"
          ? say(t, "ui.slurp.deepDetails.story.node.stillToCome", "{{label}} (still to come)", { label: step.label })
          : step.label,
        step.text,
      ),
    ),
    ...(story.quote ? [row(story.quote.label, story.quote.text)] : []),
    ...(story.items ?? []).map((item) =>
      fact(
        item.note
          ? item.note.charAt(0).toLocaleUpperCase() + item.note.slice(1)
          : say(t, "ui.slurp.deepDetails.story.node.detail", "Detail"),
        item.text,
      ),
    ),
    ...(story.facts ?? []).map(([label, value]) => fact(label, value)),
  ];
  // One label per card: the flowchart keys rows by label.
  const seen = new Map<string, number>();
  for (const output of outputs) {
    const count = (seen.get(output.label) ?? 0) + 1;
    seen.set(output.label, count);
    if (count > 1) output.label = `${output.label} ${count}`;
  }
  return {
    id: `story-${story.id}`,
    kind: "input",
    lane: "text",
    title: story.title,
    status: story.status ?? "done",
    model: null,
    inputs: [],
    outputs: [fact(say(t, "ui.slurp.deepDetails.story.node.inShort", "In short"), story.line), ...outputs],
    what: story.sentences?.join(" ") || (story.line ?? ""),
    why: say(t, ...place.why),
    details: [],
    column: place.column,
  };
}
