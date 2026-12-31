import type { DB } from "../../../db/connection.js";
import { parseRecord } from "@helper-kit/readers";
import { slurpWorldNowMs } from "../../../../../shared/src/slp/slp-world-clock.js";
import { creatorMediaExists, resolveCreatorMediaStorePath, unlinkCreatorMedia } from "../../base/media/slp-media.js";
import { selectUnusedSlurpImprovementRows } from "../../modules/creators/improvement/slp-improvement.js";
import {
  slpAccounts,
  slpAccountSubscriptions,
  slpActivityDigests,
  slpInteractions,
  slpPosts,
  slpPostMedia,
  slpPostDeepDetails,
  slpMessageDeepDetails,
  slpPostUnlocks,
  slpReports,
  slpRefreshRuns,
  slpCreatorCreatorReplyClaims,
  slpCreatorAutomaticAttempts,
  slpCreatorPreparedPosts,
  slpCreatorReserveState,
  slpCreatorFanActivityState,
  slurpPopulation,
  slurpAudienceTies,
  slurpEvents,
  slurpPendingText,
  slpCreatorFirstPostJobs,
  slurpMessageClaims,
  slurpMessages,
  slurpReplyBubbles,
  slurpThreads,
  slurpCommissions,
  slurpFollowUps,
  slurpPaymentCompensations,
  slurpShootSessions,
  slurpContentOpportunities,
  slurpContentCampaigns,
  slurpContentCampaignStages,
  slurpContinuityFacts,
  slurpContinuityEvents,
  slurpContinuityProposals,
  slurpContinuityLinks,
  slurpDemandTrends,
  slurpWorldClaims,
  slurpLiveShows,
  slurpImprovementJobs,
  slurpImprovementProposals,
} from "../../../db/schema/slurp.js";
import { SlpCreatorPostSortKey } from "../../modules/feed/slp-post-page.js";
import { slurpCreatorPostingIntervalMs } from "../../modules/feed/slp-posting-interval.js";

/** Newest candidates the image-retry poll inspects per pass. */
export const IMAGE_RETRY_SCAN_LIMIT = 200;

export const SLURP_SETTINGS_KEY = "slurp2.settings";

export const SLURP_CREATOR_STATE_KEY = "slurp2.creator.state";

export const SLP_REFRESH_SCHEDULE_KEY = "slurp2.refresh-schedule";

export const CREATOR_PRICES_KEY = "slurp2.creator-prices";

export const slurpViewerSettingsKey = (personaId: string) => `slurp2.viewer.${personaId}.settings`;

/**
 * Every table a Slurp backup carries, keyed by the archive's logical name rather than the physical
 * `slurp2_*` table name. The archive is deliberately named this way so a backup survives a table
 * rename — which is exactly what happened when the remaster moved off the `slurp_*` names.
 *
 * Order is parents first. Restore clears in reverse and writes forward, so a cascade never removes
 * a row the same restore just wrote.
 */
export const SLURP_BACKUP_TABLES = {
  accounts: slpAccounts,
  posts: slpPosts,
  postMedia: slpPostMedia,
  postDeepDetails: slpPostDeepDetails,
  subscriptions: slpAccountSubscriptions,
  unlocks: slpPostUnlocks,
  interactions: slpInteractions,
  reports: slpReports,
  replyClaims: slpCreatorCreatorReplyClaims,
  preparedPosts: slpCreatorPreparedPosts,
  attempts: slpCreatorAutomaticAttempts,
  reserveState: slpCreatorReserveState,
  fanState: slpCreatorFanActivityState,
  digests: slpActivityDigests,
  refreshRuns: slpRefreshRuns,
  firstPostJobs: slpCreatorFirstPostJobs,
  population: slurpPopulation,
  audienceTies: slurpAudienceTies,
  events: slurpEvents,
  threads: slurpThreads,
  messages: slurpMessages,
  messageDeepDetails: slpMessageDeepDetails,
  messageClaims: slurpMessageClaims,
  replyBubbles: slurpReplyBubbles,
  followUps: slurpFollowUps,
  commissions: slurpCommissions,
  paymentCompensations: slurpPaymentCompensations,
  pendingText: slurpPendingText,
  shootSessions: slurpShootSessions,
  contentOpportunities: slurpContentOpportunities,
  contentCampaigns: slurpContentCampaigns,
  contentCampaignStages: slurpContentCampaignStages,
  continuityFacts: slurpContinuityFacts,
  continuityEvents: slurpContinuityEvents,
  continuityProposals: slurpContinuityProposals,
  continuityLinks: slurpContinuityLinks,
  demandTrends: slurpDemandTrends,
  worldClaims: slurpWorldClaims,
  liveShows: slurpLiveShows,
  improvementJobs: slurpImprovementJobs,
  improvementProposals: slurpImprovementProposals,
} as const;

export type SlurpBackupTableName = keyof typeof SLURP_BACKUP_TABLES;

export const SLURP_BACKUP_TABLE_ORDER = Object.keys(SLURP_BACKUP_TABLES) as SlurpBackupTableName[];

/** Every owned setting key starts here. The export takes the whole namespace by prefix. */
export const SLURP_SETTINGS_NAMESPACE = "slurp2.";

export const SLP_CREATOR_RESERVE_STATE_ID = "noodler-reserve";

export const slurpSettingsUpdateQueue = { current: Promise.resolve() as Promise<unknown> };

export const ROLLING_DAY_MS = 24 * 60 * 60 * 1000;

export const BUDGET_TIME_WRITE_STEP_MS = 10 * 60 * 1000;

export async function planUnusedSlurpData(db: DB) {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const worldNow = slurpWorldNowMs();
  const [currentPrepared, currentAttempts, currentRuns, improvementJobs, improvementProposals] = await Promise.all([
    db.select().from(slpCreatorPreparedPosts),
    db.select().from(slpCreatorAutomaticAttempts),
    db.select().from(slpRefreshRuns),
    db.select().from(slurpImprovementJobs),
    db.select().from(slurpImprovementProposals),
  ]);
  return {
    ...selectUnusedSlurpImprovementRows(improvementJobs, improvementProposals, cutoff),
    preparedIds: currentPrepared.filter((row) => slpPreparedRowExpired(row, worldNow)).map((row) => row.id),
    attemptIds: currentAttempts.filter((row) => Date.parse(row.claimedAt) < cutoff).map((row) => row.id),
    runIds: currentRuns
      .filter((row) => ["completed", "failed", "abandoned"].includes(row.status) && Date.parse(row.updatedAt) < cutoff)
      .map((row) => row.id),
  };
}

/**
 * How long a slot stays publishable after its time.
 *
 * The reserve poll runs every minute, so a slot past this means the server was down or paused.
 * Publishing it now would backdate it, and a long outage would release the whole missed run at
 * once, so an elapsed slot is retired instead.
 *
 * One posting interval, not the fixed hour this used to be. The hour was written when the pace was
 * a few posts a day and it never learned about the setting: at 24 posts a day the grace equalled
 * the spacing, so a slot had a single interval to survive any hiccup, while at 4 posts a day a
 * slot missed by 61 minutes was destroyed even though the next one was five hours out. Bunching is
 * not what this guards — `publishDueNoodlerPreparedPosts` separately refuses to publish within one
 * interval of the creator's last post — so the grace can track the pace it belongs to.
 */
export const elapsedPreparedSlotMs = (postsPerDay: number) => slurpCreatorPostingIntervalMs(postsPerDay);

/** How long published/discarded prepared rows are kept for crash recovery before pruning. */
export const TERMINAL_PREPARED_POST_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;

/** Finished, untouched for the retention time and past its slot, in world time. An unreadable date keeps the row. */
export function slpPreparedRowExpired(
  row: { state: unknown; updatedAt: unknown; publishAt: unknown },
  worldNowMs: number,
): boolean {
  return (
    (row.state === "published" || row.state === "discarded") &&
    Date.parse(String(row.updatedAt)) < worldNowMs - TERMINAL_PREPARED_POST_RETENTION_MS &&
    Date.parse(String(row.publishAt)) < worldNowMs
  );
}

const preparedMediaPath = (payload: unknown): string =>
  String(parseRecord(parseRecord(payload).metadata).noodlerMediaPath ?? "");

/** All a discarded row still has to say: which picture may be left to remove. */
export function slpDiscardedPayload(payload: unknown): string {
  const noodlerMediaPath = preparedMediaPath(payload);
  return noodlerMediaPath ? JSON.stringify({ metadata: { noodlerMediaPath } }) : "{}";
}

/** Every picture path a post, attachment, message, commission or prepared row names. */
export async function listSlpReferencedMediaPaths(
  db: Pick<DB, "select">,
  skipPreparedIds: ReadonlySet<string> = new Set(),
): Promise<unknown[]> {
  return [
    ...(await db.select().from(slpPosts)).map((post) => parseRecord(post.metadata).noodlerMediaPath),
    ...(await db.select().from(slpPostMedia)).map((item) => item.mediaPath),
    ...(await db.select().from(slurpMessages)).map((message) => parseRecord(message.metadata).noodlerMediaPath),
    ...(await db.select().from(slurpCommissions)).map((commission) => commission.mediaPath),
    ...(await db.select().from(slpCreatorPreparedPosts))
      .filter((row) => !skipPreparedIds.has(row.id))
      .map((row) => preparedMediaPath(row.payload)),
  ];
}

/**
 * Before finished rows are pruned: removes the pictures only discarded ones among them still name.
 * Returns the ids safe to delete; a row whose file could not be removed stays for the next pass.
 */
export async function removeSlpPrunedPreparedMedia(db: DB, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return ids;
  const doomed = new Set(ids);
  const named = (await db.select().from(slpCreatorPreparedPosts)).filter(
    (row) => doomed.has(row.id) && row.state === "discarded" && preparedMediaPath(row.payload),
  );
  if (named.length === 0) return ids;
  // Compared as store paths, because the delete resolves them too: older rows may use "\\".
  const used = new Set(
    (await listSlpReferencedMediaPaths(db, doomed)).map((path) => resolveCreatorMediaStorePath(String(path ?? ""))),
  );
  const stuck = new Set<string>();
  for (const row of named) {
    const path = preparedMediaPath(row.payload);
    const file = resolveCreatorMediaStorePath(path);
    // Outside Slurp's folder, shared, or already gone: nothing to remove. The existence check comes before the
    // unlink, which lists the whole folder.
    if (!file || used.has(file) || !(await creatorMediaExists(file).catch(() => true))) continue;
    if (!(await unlinkCreatorMedia(file))) stuck.add(row.id);
  }
  return ids.filter((id) => !stuck.has(id));
}

export type SlpCreatorPostPageCursor = SlpCreatorPostSortKey;
