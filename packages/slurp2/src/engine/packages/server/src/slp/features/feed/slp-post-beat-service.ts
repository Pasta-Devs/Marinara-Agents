import type { APIProvider } from "@marinara-engine/shared";
import type { DB } from "../../../db/connection.js";
import { logger } from "../../../lib/logger.js";
import { parseGameJsonish } from "../../../services/game/jsonish.js";
import { resolveStoredChatOptions } from "../../../services/generation/generation-parameters.js";
import { clampGenerationMaxOutputTokens } from "../../../services/generation/output-token-limits.js";
import {
  completeSlurpWithHost,
  createSlurpPostProvider,
  slpRequireBackgroundIdle,
} from "../../base/host/slp-generation-integrations.js";
import { requireModelAnswer } from "../../base/model/slp-model-answer.js";
import { slpSamplingOptions } from "../../base/prompting/slp-sampling-options.js";
import { listSlurpOpportunities, readSlurpBeatHistory } from "../../data/feed/slp-opportunity-storage.js";
import type { SlurpContentIntent } from "../../../../../shared/src/slp/slp-content-axes.js";
import {
  SLURP_ANCHOR_KINDS,
  selectSlurpBeat,
  slurpAnchorsWithout,
  slurpNudgeBeat,
  slurpSteeredBeat,
  type SlurpBeat,
  type SlurpCanonAnchors,
  type SlurpDayMoment,
} from "../../modules/feed/slp-post-beat.js";
import { slurpUsableSharedIdeas, type SlurpSharedIdea } from "../../modules/feed/slp-shared-preseed.js";
import { slurpLifeBeat, type SlurpLifeMomentRate } from "../../modules/feed/slp-life-moments.js";
import { readSlurpLifeSignals } from "../../data/feed/slp-life-signals.js";
import { planSlurpOccasionBeat } from "./slp-occasion-service.js";
import { selectSlurpPostJob } from "../../modules/feed/slp-post-jobs.js";
import { selectSlurpReference, slurpReferenceCandidates } from "../../modules/feed/slp-post-reference.js";
import { createSlurpStorage } from "../../data/slp-storage.js";
import { resolveCreatorCharacterCanon } from "../../data/creators/slp-source-resolve.js";
import { SLP_CANON_READING_SCALE } from "../../base/prompting/slp-prompt-safety.js";
import { createCharactersStorage } from "../../../lib/host-characters-storage.js";
import type { SlurpAccount } from "../../modules/records/slp-storage-model.js";
import { planSlurpBondBeat, planSlurpTieBeat } from "../projects/slp-projects-contract.js";
import { planSlurpDramaBeat } from "../world/slp-world-contract.js";
import { planSlurpTrendBeat } from "../discovery/slp-discovery-contract.js";
import type { loadSlurpStoryState } from "../storylines/slp-storylines-contract.js";
import { slurpConditionBeat } from "../../modules/storylines/slp-story-state.js";
import { readSlurpCanonAnchorState, slurpCanonAnchorsFor } from "../../data/creators/slp-canon-anchor-storage.js";
import {
  normalizeSlurpCanonAnchors,
  slurpBeatFactFromPost,
  slurpCanonAnchorsPrompt,
  slurpPageAboutText,
  SLURP_LIFE_DETAILS_DEFAULT,
} from "../../modules/feed/slp-post-brief.js";
import { protectCreatorGeneratedIdentity, type PublicIdentity } from "../../base/identity/slp-identity-protection.js";
import {
  createSlurpContinuityFact,
  hasSlurpContinuityFact,
  listSlurpContinuityFactsBySourcePrefix,
  listSlurpContinuityFor,
  moveSlurpContinuityStatus,
} from "../../data/continuity/slp-continuity-storage.js";
import { slurpContinuityIdentityOf } from "../../modules/continuity/slp-continuity-rules.js";
import {
  resolveSlurpCreatorScheduleBlocks,
  slurpTimelineMoment,
} from "../../modules/creators/slp-creator-schedule-context.js";
import type { SlpAccount, SlpCreatorManagedPost } from "../../../../../shared/src/slp/slp-social.types.js";
import type { SlpCreatorNudge, SlpCreatorSteering } from "../../../../../shared/src/slp/slp-creator-steering.js";
import { findSlpTextMentions } from "../../../../../shared/src/slp/slp-mentions.js";

type SlurpBeatConnection = Parameters<typeof createSlurpPostProvider>[0]["connection"] & { model: string };

/** What the beats planner needs from the post run. Absent in classic mode. */
export type SlurpBeatContext = {
  canonText: string;
  /**
   * The card as the cached reading sees it: `canonText` with wider field limits
   * (`SLP_CANON_READING_SCALE`). The anchors are read from it and keyed by it, so a change past a
   * post's cut still refreshes them. Falls back to `canonText`.
   */
  readingText?: string;
  connection: SlurpBeatConnection;
  fallbackConnection: Parameters<typeof createSlurpPostProvider>[0]["fallbackConnection"];
  /** The post run is automatic (background admission): its readings yield to the player's own work. */
  background?: boolean;
  /** Level 1, when the shared-ideas setting is on: the Creator's tags and the Slurp-wide event toggle. */
  shared?: { tags: readonly string[]; worldEvents: boolean } | null;
  /** This post continues an active arc: its chapter is the beat. See `slurpArcBeat`. */
  arc?: SlurpBeat | null;
  /** Where the day stands at publication; its block weighs the beat's place and work. */
  day?: SlurpDayMoment | null;
  /** The player's steering: focus and pushed topics take some posts, avoided topics none. */
  steering?: SlpCreatorSteering | null;
  /** The player's next idea for this Creator. It is this post's beat, ahead of the arc. */
  nudge?: SlpCreatorNudge | null;
  /** Standing conditions (docs/STORYLINES.md, "State"): their deck takes a share of ordinary slots. */
  story?: Awaited<ReturnType<typeof loadSlurpStoryState>> | null;
  /** Day-to-day life moments: the account (for what really happened) and its tags (for what fits). */
  life?: {
    account: Pick<SlpAccount, "id" | "createdAt">;
    tags: readonly string[];
    /** The player's "Daily life" setting. */
    rate?: SlurpLifeMomentRate;
  } | null;
};

/** Beat facts kept active at once; older ones expire so real notes are not crowded out. */
const SLURP_ACTIVE_BEAT_FACTS = 3;

/**
 * One small JSON call for the beats planner (anchors, world tick, niche patterns). Not a slot of its
 * own: it runs beside the post that noticed the cache was stale, and nothing waits on it.
 */
export async function completeSlurpBeatJson(
  context: Pick<SlurpBeatContext, "connection" | "fallbackConnection" | "background">,
  prompt: { system: string; user: string },
  label: string,
  /** Extractions stay close to the card; idea generation needs more range. */
  temperature = 0.2,
  /** Reasoning headroom, as the continuity extraction uses. */
  maxTokens = 2048,
): Promise<unknown> {
  const { connection } = context;
  // An automatic post's reading runs only while background work may use the connection (no chat streaming, none
  // for 30 s), and books nothing: holding the one background slot would refuse the post it runs beside, and a
  // foreground booking kept every other automatic job (Noodle's too) waiting for 30 s. A player's post books it as
  // their own foreground work.
  if (context.background) slpRequireBackgroundIdle(connection.id);
  const provider = createSlurpPostProvider({
    connection,
    fallbackConnection: context.fallbackConnection,
    admissionMode: context.background ? { kind: "none" } : { kind: "foreground" },
  });
  const response = await completeSlurpWithHost(
    provider,
    [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    {
      model: connection.model,
      ...slpSamplingOptions(
        resolveStoredChatOptions(connection.defaultParameters, connection.provider, connection.model),
        { temperature, topP: 0.9 },
      ),
      maxTokens: clampGenerationMaxOutputTokens({
        provider: connection.provider as APIProvider,
        model: connection.model,
        maxTokens,
        maxTokensOverride: connection.maxTokensOverride,
      }),
      stream: false,
    },
  );
  return parseGameJsonish(requireModelAnswer(response.content ?? "", label));
}

const readingText = (context: Pick<SlurpBeatContext, "canonText" | "readingText">) =>
  context.readingText ?? context.canonText;

/** Output tokens to allow for one more entry in each of the seven lists. */
const TOKENS_PER_LIST_ENTRY = 150;

/**
 * This Creator's canon anchors, or null when the card was never read (this post is then planned
 * the classic way). A missing or stale entry starts one background reading: one model call, never
 * awaited.
 */
export async function slurpBeatAnchorsFor(
  db: DB,
  accountId: string,
  context: SlurpBeatContext,
): Promise<SlurpCanonAnchors | null> {
  const { lifeDetailsMax } = await createSlurpStorage(db).getSettings();
  return slurpCanonAnchorsFor(
    db,
    accountId,
    readingText(context),
    async () =>
      normalizeSlurpCanonAnchors(
        await completeSlurpBeatJson(
          context,
          slurpCanonAnchorsPrompt(readingText(context), lifeDetailsMax),
          "canon anchors",
          undefined,
          // Longer lists need a longer answer, or it is cut off and the whole reading is lost.
          2048 + (lifeDetailsMax - SLURP_LIFE_DETAILS_DEFAULT) * TOKENS_PER_LIST_ENTRY,
        ),
        lifeDetailsMax,
      ),
    lifeDetailsMax,
  );
}

/**
 * The beat for an ordinary slot, or null (classic planning). Any failure here is a warning and a
 * classic post, never a failed one.
 */
export async function planSlurpBeat(
  db: DB,
  input: {
    accountId: string;
    sequence: number;
    context: SlurpBeatContext;
    intents: readonly SlurpContentIntent[];
    at: Date;
    /** The slot's own time (a held collab drop goes to its hour). */
    dueAt?: Date | null;
    /** Level 1 ideas before the daily cap. See `slurpSharedIdeasFor`. */
    shared?: { world: SlurpSharedIdea[]; niche: Record<string, SlurpSharedIdea[]>; topics: string[] } | null;
    /** A prompt preview: plans nothing for real. */
    previewOnly?: boolean;
  },
): Promise<SlurpBeat | null> {
  try {
    const stored = await slurpBeatAnchorsFor(db, input.accountId, input.context);
    // Essentials alone are for the brief; a beat needs a person, place, or thing to be about.
    const read = stored && SLURP_ANCHOR_KINDS.some((kind) => stored[kind].length > 0) ? stored : null;
    if (input.context.nudge) return slurpNudgeBeat(input.context.nudge, read, input.intents);
    // A collab they host or a brand deal they took is a commitment; a rivalry post now and then.
    const tie = await planSlurpTieBeat(db, {
      creatorId: input.accountId,
      creatorText: input.context.canonText,
      sequence: input.sequence,
      intents: input.intents,
      at: input.at,
      dueAt: input.dueAt,
      previewOnly: input.previewOnly,
    });
    if (tie) return tie;
    // A drama's post line (docs/DRAMA.md): due ones ride the next ordinary slot, like a tie.
    const drama = await planSlurpDramaBeat(db, {
      creatorId: input.accountId,
      at: input.at,
      previewOnly: input.previewOnly,
    });
    if (drama) return drama;
    // A trend going round Slurp that this Creator joins (docs/TRENDS.md): their own take, never a copy.
    const trend = await planSlurpTrendBeat(db, {
      creatorId: input.accountId,
      creatorText: input.context.canonText,
      tags: input.context.life?.tags ?? input.context.shared?.tags ?? [],
      sequence: input.sequence,
      intents: input.intents,
      avoid: input.context.steering?.avoid ?? [],
      at: input.at,
      previewOnly: input.previewOnly,
    });
    if (trend) return trend;
    const history = await readSlurpBeatHistory(db, input.accountId, input.at);
    // An ordinary post gets a job; a drama, trend, occasion, tie or the player's idea has its own content.
    const withJob = (beat: SlurpBeat): SlurpBeat => {
      const placeFree = !beat.place && !input.context.day?.current;
      const job = selectSlurpPostJob(input.accountId, input.sequence, read?.niches, history, {
        heatMax: read?.heat.max,
        placeFree,
        avoid: input.context.steering?.avoid,
      });
      if (!job) return beat;
      return { ...beat, job: job.id, ...(job.place && placeFree ? { place: job.place } : {}) };
    };
    // A pack occasion running now (SlurpCon, a holiday, their birthday week): only one that fits them.
    const occasion = await planSlurpOccasionBeat(db, {
      accountId: input.accountId,
      sequence: input.sequence,
      creatorText: [input.context.canonText, ...(input.context.life?.tags ?? [])].join("\n"),
      avoid: input.context.steering?.avoid ?? [],
      history,
      intents: input.intents,
      at: input.at,
    });
    if (occasion) return occasion;
    // A small moment of what is true right now (a bump, a new flat), at the condition's share.
    const condition = input.context.story
      ? slurpConditionBeat({
          creatorAccountId: input.accountId,
          sequence: input.sequence,
          state: input.context.story.state,
          history,
          intents: input.intents,
          partner: input.context.story.partner,
          avoid: input.context.steering?.avoid,
        })
      : null;
    if (condition) return withJob(condition);
    const steered = slurpSteeredBeat(input.accountId, input.sequence, input.context.steering, read, input.intents);
    if (steered) return steered;
    // Drama bonds: now and then a friend, roommate or coworker is in the post.
    const bond = await planSlurpBondBeat(db, { creatorId: input.accountId, sequence: input.sequence });
    if (bond) return bond;
    if (!read) return null;
    const anchors = slurpAnchorsWithout(read, input.context.steering?.avoid ?? []);
    // A day-to-day life moment takes some ordinary slots: only one that fits this Creator.
    if (input.context.life) {
      const { signals, usedLife } = await readSlurpLifeSignals(db, input.context.life.account, input.at);
      const life = slurpLifeBeat(
        input.accountId,
        input.sequence,
        {
          text: [input.context.canonText, ...input.context.life.tags].join("\n"),
          anchors,
          avoid: input.context.steering?.avoid ?? [],
        },
        signals,
        history,
        usedLife,
        input.intents,
        // The schedule (or the card's routine) gives the main beat; a life moment fills around it.
        input.context.day?.current ?? null,
        input.context.life.rate,
      );
      if (life) return withJob(life);
    }
    const shared = input.shared
      ? slurpUsableSharedIdeas({ ...input.shared, usedToday: history.sharedToday ?? {} })
      : [];
    const beat = selectSlurpBeat(
      input.accountId,
      input.sequence,
      anchors,
      history,
      input.intents,
      shared,
      input.context.day?.current ?? null,
    );
    if (!beat) return null;
    const reference = selectSlurpReference(
      input.accountId,
      input.sequence,
      await readReferenceCandidates(db, input.accountId, input.at),
      history.recentReferences ?? [],
    );
    return withJob(reference ? { ...beat, reference } : beat);
  } catch (error) {
    logger.warn(error, "[slurp] Beat planning failed; this post uses the classic planner");
    return null;
  }
}

/**
 * Write a fact for each recent published beat post that has none yet. Run before planning, so the
 * next post knows what the last ones were about without quoting them. Published posts are the only
 * rows in the post table, so this can never record a post that did not go out. Best effort.
 */
export async function recordSlurpBeatFacts(
  db: DB,
  account: Parameters<typeof slurpContinuityIdentityOf>[0],
  posts: readonly SlpCreatorManagedPost[],
  at: Date,
): Promise<void> {
  const identity = slurpContinuityIdentityOf(account);
  if (!identity) return;
  try {
    for (const post of posts) {
      const fact = slurpBeatFactFromPost(post);
      if (!fact || fact.expiresAt.getTime() <= at.getTime()) continue;
      if (await hasSlurpContinuityFact(db, account.id, { factType: "circumstance", text: fact.text })) continue;
      await createSlurpContinuityFact(
        db,
        {
          ...identity,
          factType: "circumstance",
          subject: fact.subject,
          text: fact.text,
          audienceScope: fact.audienceScope,
          realityScope: "slurp",
          source: "slurp_post",
          sourceHash: fact.key,
          contribution: "system",
          expiresAt: fact.expiresAt,
        },
        at,
      );
    }
    // Only the newest few stay active. The memory block and DM replies keep the newest facts, so a
    // week of beat posts used to push the Creator's limits and saved notes out of both.
    const beatFacts = await listSlurpContinuityFactsBySourcePrefix(db, account.id, "beat:");
    // Ordered by the post they came from (expiry is post time + a week), not by when they were written.
    const active = beatFacts
      .filter((entry) => entry.status === "active")
      .sort((left, right) => String(right.expiresAt).localeCompare(String(left.expiresAt)));
    for (const fact of active.slice(SLURP_ACTIVE_BEAT_FACTS)) {
      await moveSlurpContinuityStatus(db, "fact", fact.id, "expired", at);
    }
  } catch (error) {
    logger.warn(error, "[slurp] Could not record facts from published beat posts");
  }
}

/**
 * Where the Creator's day stands when the post goes out: from their Conversation Schedule, or from
 * the routine the anchor extraction read out of the card. Null when neither exists; the brief then
 * says nothing about the day rather than inventing one.
 */
export async function resolveSlurpBeatDay(
  db: DB,
  input: {
    accountId: string;
    canonText: string;
    source: Parameters<typeof resolveSlurpCreatorScheduleBlocks>[1] | null;
    characters: Parameters<typeof resolveSlurpCreatorScheduleBlocks>[0];
    at: Date;
  },
): Promise<SlurpDayMoment | null> {
  try {
    const scheduled = input.source
      ? await resolveSlurpCreatorScheduleBlocks(input.characters, input.source, input.at)
      : null;
    if (scheduled) return slurpTimelineMoment(scheduled.blocks, scheduled.localNow, scheduled);
    const read = await readSlurpCanonAnchorState(db, input.accountId, input.canonText);
    // A stale routine is still their day until the card is read again.
    const routine = read.anchors?.routine;
    return routine?.length ? slurpTimelineMoment(routine, input.at) : null;
  } catch (error) {
    logger.warn(error, "[slurp] Could not place the post in the Creator's day");
    return null;
  }
}

/**
 * The bio and stage voice, identity-protected like the post prompt's, as what this page is about.
 * The beat planner and the canon-anchor routes both read it, so they key the cached reading alike.
 */
export function slurpAccountPageAbout(
  account: Pick<SlpAccount, "bio" | "settings">,
  mode: Parameters<typeof resolveCreatorCharacterCanon>[2],
  publicIdentity: PublicIdentity | null,
): string {
  // A concealed Creator whose source is gone has no identity to redact with: say nothing rather than leak.
  const protect = (value: string | undefined) =>
    mode !== "open" && !publicIdentity ? "" : (protectCreatorGeneratedIdentity(value, mode, publicIdentity) ?? "");
  return slurpPageAboutText(protect(account.bio), protect(account.settings.privacy.stagePersonality));
}

/**
 * Before a post is planned: the card as the cached reading sees it (more of each field than the
 * prompt carries), the last posts as facts, and where the day stands at publication.
 *
 * The one background reading of a new or changed card starts here, whatever the planner: it is
 * never waited on, and a prompt preview starts none.
 */
export async function prepareSlurpBeatRun(
  db: DB,
  input: {
    account: Parameters<typeof slurpContinuityIdentityOf>[0] & Pick<SlpAccount, "id" | "bio" | "settings">;
    canonText: string;
    source: (Parameters<typeof resolveSlurpCreatorScheduleBlocks>[1] & Pick<SlpAccount, "kind" | "entityId">) | null;
    disclosureMode: Parameters<typeof resolveCreatorCharacterCanon>[2];
    publicIdentity: PublicIdentity | null;
    /** The "Post ideas come from" setting is The Creator's life. */
    beats: boolean;
    /** A prompt preview: writes nothing and starts no reading. */
    preview: boolean;
    model: Pick<SlurpBeatContext, "connection" | "fallbackConnection" | "background">;
    recentPosts: readonly SlpCreatorManagedPost[];
    at: Date;
    publishAt?: Date | null;
  },
): Promise<{ readingText: string; planText: string; day: SlurpDayMoment | null }> {
  const card = await resolveCreatorCharacterCanon(
    db,
    input.source,
    input.disclosureMode,
    SLP_CANON_READING_SCALE,
    // Empty starts no reading: the post's shorter text would replace a good reading with a worse one.
  ).catch(() => "");
  const page = slurpAccountPageAbout(input.account, input.disclosureMode, input.publicIdentity);
  const readingText = card && page ? card + page : card;
  const planText = input.canonText + page;
  // Started here for every post, not only where a beat is planned: a directed post, an arc chapter
  // or a "Model's choice" post plans no beat, and the brief still needs what must always hold.
  if (!input.preview)
    void slurpBeatAnchorsFor(db, input.account.id, { canonText: planText, readingText, ...input.model }).catch(
      () => null,
    );
  if (!input.beats) return { readingText, planText, day: null };
  // Beats mode keeps the last posts as facts, not quotes, so they are written before planning.
  if (!input.preview) await recordSlurpBeatFacts(db, input.account, input.recentPosts, input.at);
  const day = await resolveSlurpBeatDay(db, {
    accountId: input.account.id,
    canonText: readingText,
    source: input.source,
    characters: createCharactersStorage(db),
    at: input.publishAt ?? input.at,
  });
  return { readingText, planText, day };
}

/** Everything this Creator could refer back to. A failed read means no callback, never no post. */
async function readReferenceCandidates(db: DB, accountId: string, at: Date) {
  try {
    const [posts, continuity, plans] = await Promise.all([
      createSlurpStorage(db).listNoodlerPostsByAccount(accountId, 30),
      listSlurpContinuityFor(db, accountId, "public_post", { at }),
      listSlurpOpportunities(db, accountId, 40),
    ]);
    const titles = new Map(posts.map((post) => [post.id, post.title]));
    const comments = await createSlurpStorage(db)
      .listNoodlerInteractions(posts.map((post) => post.id))
      .catch(() => []);
    // A fan's own top-level question; the newest ten are plenty to draw one from.
    const questions = comments
      .filter(
        (entry) =>
          entry.type === "reply" &&
          !entry.parentInteractionId &&
          entry.actorAccountId !== accountId &&
          entry.actorSnapshot?.handle &&
          entry.content?.trim().endsWith("?"),
      )
      .reverse()
      .map((entry) => ({
        id: entry.id,
        handle: entry.actorSnapshot!.handle,
        question: entry.content!.trim().slice(0, 200),
        postTitle: titles.get(entry.postId) ?? null,
        createdAt: entry.createdAt,
      }));
    return slurpReferenceCandidates({
      questions,
      posts,
      chatMoments: continuity.facts.filter((fact) => fact.source === "chat"),
      keptPromises: plans
        .filter((plan) => plan.workflow === "completed" && plan.topic)
        .map((plan) => ({ id: plan.id, topic: plan.topic ?? "", completedAt: plan.completedAt })),
      at,
    });
  } catch (error) {
    logger.warn(error, "[slurp] Could not read callback references");
    return [];
  }
}

/** How much of another Creator's card the post writer reads: who they are, not their whole story. */
const CAST_CANON_MAX = 700;

/**
 * Who else is in this post (a collab partner, a couple, a drama cast), beyond their name: their stage
 * look and a short "who they are", each under their own identity protection. A collab used to reach
 * the model as a bare name, so it had no idea who the partner was.
 */
export async function resolveSlurpBeatCastContext(db: DB, castIds: readonly string[] | undefined): Promise<string> {
  if (!castIds?.length) return "";
  const noodle = createSlurpStorage(db);
  const people = await Promise.all(
    castIds.map(async (id) => {
      const account = await noodle.getNoodlerAccountById(id).catch(() => null);
      if (!account) return null;
      const source = await noodle.resolveAccountSource(account as SlurpAccount).catch(() => null);
      const canon = await resolveCreatorCharacterCanon(
        db,
        source,
        account.settings.privacy.identityDisclosure ?? "open",
      ).catch(() => "");
      const look = account.settings.stage?.appearance?.trim();
      return [
        `## ${account.displayName} (@${account.handle})`,
        ...(look ? [`Looks: ${look}`] : []),
        ...(account.bio?.trim() ? [`Bio: ${account.bio.trim()}`] : []),
        ...(canon ? [`Who they are: ${canon.slice(0, CAST_CANON_MAX)}`] : []),
      ].join("\n");
    }),
  );
  return people.filter(Boolean).join("\n\n");
}

/** Creators a post tags by @handle (the player's idea or the written post). They join its cast, so the writer
 * knows them and the picture draws them instead of a second copy of her. */
/** `personas: false` for a caption: "thanks @you" there does not put the player in the picture. */
export async function resolveSlurpMentionedCast(db: DB, selfId: string, text: string, personas = true) {
  const handles = new Set(findSlpTextMentions(text).map((mention) => mention.handle));
  if (!handles.size) return { ids: [] as string[], names: [] as string[] };
  const accounts = (await createSlurpStorage(db).listNoodlerAccounts()).filter(
    (account) =>
      account.id !== selfId &&
      handles.has(account.handle.toLowerCase()) &&
      (personas || account.sourceKind !== "persona"),
  );
  return { ids: accounts.map((account) => account.id), names: accounts.map((account) => account.displayName) };
}
