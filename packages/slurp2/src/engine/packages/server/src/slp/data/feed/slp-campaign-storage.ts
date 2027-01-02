import type { DB } from "../../../db/connection.js";
import { and, eq, inArray } from "../../../db/file-query.js";
import { slurpWorldNow } from "../../../../../shared/src/slp/slp-world-clock.js";
import { trySlpOperation } from "../../base/locking/slp-operation-lock.js";
import { slurpContentCampaigns, slurpContentCampaignStages } from "../../../db/schema/slurp.js";
import { newId } from "../../../utils/id-generator.js";
import {
  SLURP_CAMPAIGN_MAX_AGE_MS,
  SLURP_CAMPAIGN_TEMPLATE,
  slurpCampaignStageCanMove,
  type SlurpCampaignStageKind,
  type SlurpCampaignStageStatus,
  type SlurpCampaignStageView,
} from "../../modules/feed/slp-campaign.js";

export type SlurpCampaignStage = SlurpCampaignStageView & {
  creatorAccountId: string;
  opportunityId: string | null;
  postId: string | null;
  completedAt: string | null;
};

function mapStage(row: Record<string, unknown>): SlurpCampaignStage {
  const position = Number.parseInt(String(row.position ?? "0"), 10);
  return {
    id: String(row.id),
    campaignId: String(row.campaignId),
    creatorAccountId: String(row.creatorAccountId),
    kind: String(row.kind) as SlurpCampaignStageKind,
    position: Number.isFinite(position) ? position : 0,
    access: String(row.access ?? ""),
    status: String(row.status) as SlurpCampaignStageStatus,
    opportunityId: row.opportunityId ? String(row.opportunityId) : null,
    postId: row.postId ? String(row.postId) : null,
    dueAt: String(row.dueAt),
    completedAt: row.completedAt ? String(row.completedAt) : null,
  };
}

/**
 * Open a campaign around a set that is being planned now. The set is its first stage, already
 * claimed by the plan that is about to produce it.
 */
export async function openSlurpCampaign(
  db: DB,
  input: {
    creatorAccountId: string;
    opportunityId: string | null;
    at: Date;
    dueAt?: Date | null;
    /** A free tease opens its own campaign, tease first. */
    template?: typeof SLURP_CAMPAIGN_TEMPLATE;
  },
): Promise<string> {
  // The plan runs again on every poll until the slot fills; one slot opens one campaign.
  if (input.opportunityId) {
    const [existing] = await db
      .select({ campaignId: slurpContentCampaignStages.campaignId })
      .from(slurpContentCampaignStages)
      .where(eq(slurpContentCampaignStages.opportunityId, input.opportunityId))
      .limit(1);
    if (existing) return String(existing.campaignId);
  }
  const campaignId = newId();
  // Stages count from when the set goes up, not from when it was planned: a scheduled set planned
  // tonight for tomorrow must not have its teaser due before it exists.
  const at = (input.dueAt ?? input.at).getTime();
  await db.insert(slurpContentCampaigns).values({
    id: campaignId,
    creatorAccountId: input.creatorAccountId,
    status: "open",
    createdAt: input.at.toISOString(),
    expiresAt: new Date(at + SLURP_CAMPAIGN_MAX_AGE_MS).toISOString(),
  });
  for (const [position, stage] of (input.template ?? SLURP_CAMPAIGN_TEMPLATE).entries()) {
    await db.insert(slurpContentCampaignStages).values({
      id: newId(),
      campaignId,
      creatorAccountId: input.creatorAccountId,
      kind: stage.kind,
      position: String(position),
      access: stage.access,
      status: position === 0 ? "claimed" : "planned",
      opportunityId: position === 0 ? input.opportunityId : null,
      postId: null,
      dueAt: new Date(at + stage.delayMs).toISOString(),
      completedAt: null,
    });
  }
  return campaignId;
}

/**
 * Every stage of this Creator's open campaigns. Expired campaigns are deleted first, with their
 * stages, so a stage that never found a slot cannot run a week late.
 */
export async function listOpenSlurpCampaignStages(
  db: DB,
  creatorAccountId: string,
  at: Date,
): Promise<SlurpCampaignStage[]> {
  const campaigns = await db
    .select()
    .from(slurpContentCampaigns)
    .where(and(eq(slurpContentCampaigns.creatorAccountId, creatorAccountId), eq(slurpContentCampaigns.status, "open")));
  const open: string[] = [];
  for (const campaign of campaigns) {
    // An expiry that does not parse compares false both ways: the campaign is kept, but not offered.
    const expiresAt = Date.parse(String(campaign.expiresAt));
    if (expiresAt > at.getTime()) open.push(String(campaign.id));
    else if (expiresAt <= at.getTime()) await closeSlurpCampaign(db, String(campaign.id), "cancelled", at);
  }
  const stages: SlurpCampaignStage[] = [];
  for (const campaignId of open) {
    const rows = await db
      .select()
      .from(slurpContentCampaignStages)
      .where(eq(slurpContentCampaignStages.campaignId, campaignId));
    stages.push(...rows.map((row) => mapStage(row as Record<string, unknown>)));
  }
  return stages;
}

/** Move one stage, refusing any move the rules do not allow. Returns whether it moved. */
export async function moveSlurpCampaignStage(
  db: DB,
  stage: Pick<SlurpCampaignStage, "id" | "status">,
  to: SlurpCampaignStageStatus,
  input: { at: Date; opportunityId?: string | null; postId?: string | null },
): Promise<boolean> {
  if (!slurpCampaignStageCanMove(stage.status, to)) return false;
  await db
    .update(slurpContentCampaignStages)
    .set({
      status: to,
      ...(input.opportunityId !== undefined ? { opportunityId: input.opportunityId } : {}),
      ...(input.postId ? { postId: input.postId } : {}),
      ...(to === "completed" || to === "skipped" || to === "cancelled" ? { completedAt: input.at.toISOString() } : {}),
    })
    .where(eq(slurpContentCampaignStages.id, stage.id));
  return true;
}

/**
 * Close the stage a finished plan was running, and the campaign once nothing in it is left open.
 * Called wherever a plan completes, so every path that produces a post also advances its stage.
 */
export async function completeSlurpCampaignStageFor(
  db: DB,
  opportunityId: string,
  input: { at: Date; postId?: string | null },
): Promise<void> {
  const rows = await db
    .select()
    .from(slurpContentCampaignStages)
    .where(eq(slurpContentCampaignStages.opportunityId, opportunityId));
  for (const row of rows) {
    const stage = mapStage(row as Record<string, unknown>);
    await moveSlurpCampaignStage(db, stage, "completed", { at: input.at, postId: input.postId ?? null });
    const siblings = await db
      .select()
      .from(slurpContentCampaignStages)
      .where(eq(slurpContentCampaignStages.campaignId, stage.campaignId));
    const unfinished = siblings
      .map((sibling) => mapStage(sibling as Record<string, unknown>))
      .some((sibling) => sibling.status === "planned" || sibling.status === "claimed");
    if (!unfinished) await closeSlurpCampaign(db, stage.campaignId, null, input.at);
  }
}

/** Nothing reads a closed campaign, so closing one removes it and its stages. */
async function closeSlurpCampaign(
  db: DB,
  campaignId: string,
  _cancelStages: "cancelled" | null,
  _at: Date,
): Promise<void> {
  await deleteSlurpCampaigns(db, [campaignId]);
}

async function deleteSlurpCampaigns(db: DB, campaignIds: string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(slurpContentCampaignStages).where(inArray(slurpContentCampaignStages.campaignId, campaignIds));
    await tx.delete(slurpContentCampaigns).where(inArray(slurpContentCampaigns.id, campaignIds));
  });
}

/** Rows left from before closing deleted them, and campaigns that expired with nothing planning their Creator. */
export async function sweepSlurpCampaigns(db: DB, limit = 200): Promise<number> {
  // An expiry that does not parse compares false, so that campaign stays unless it is closed.
  const findDead = async () =>
    (await db.select().from(slurpContentCampaigns))
      .filter(
        (campaign) =>
          campaign.status === "closed" || Date.parse(String(campaign.expiresAt)) <= slurpWorldNow().getTime(),
      )
      .slice(0, limit)
      .map((campaign) => String(campaign.id));
  // Look before locking, so an idle pass never makes other work wait.
  if ((await findDead()).length === 0) return 0;
  // Busy during a backup, restore, time skip or reset; the next poll tries again.
  const locked = await trySlpOperation("slurp-campaign-sweep", async () => {
    const ids = await findDead();
    if (ids.length > 0) await deleteSlurpCampaigns(db, ids);
    return ids.length;
  });
  return locked.acquired ? locked.value : 0;
}
