import type { DB } from "../../../db/connection.js";
import { eq } from "../../../db/file-query.js";
import { slpAccounts, slpInteractions, slpPosts, slurpMessages } from "../../../db/schema/slurp.js";
import { logger } from "../../../lib/logger.js";
import { createAppSettingsStorage } from "../../../services/storage/app-settings.storage.js";
import { now } from "../../../utils/id-generator.js";
import type { SlpAccount } from "../../../../../shared/src/slp/slp-social.types.js";
import {
  planSlurpPublicHandles,
  slurpIsOpenPersonaPage,
  slurpOncePerPerson,
  slurpOpenPersonaPages,
} from "../../modules/creators/slp-persona-identity.js";
import {
  normalizeBool,
  normalizeHandle,
  parseAuthorSnapshot,
  type AccountRow,
  type SlurpAccount,
} from "../../modules/records/slp-storage-model.js";
import { mapAccount, snapshotForAccount } from "../host/slp-storage-mappers.js";
import { SLURP_CREATOR_TIES_KEY } from "../projects/slp-creator-ties-storage.js";
import { SLP_DRAMA_STATE_KEY } from "../world/slp-drama-storage.js";
import { createSlurpStorage } from "../slp-storage.js";
import { parseRecord } from "@helper-kit/readers";

const slurpAccountRows = (db: DB): Promise<AccountRow[]> =>
  db.select().from(slpAccounts).where(eq(slpAccounts.platform, "slurp"));

/**
 * The handles a new account may not have. `persona` names whose fan account or open page it is: the other half of that
 * person does not count, so both can be @them.
 */
export async function slurpTakenHandles(db: DB, persona?: { id: string; as: "fan" | "page" }): Promise<Set<string>> {
  const isOtherHalf = (row: AccountRow) =>
    row.kind === "persona" &&
    row.entityId === persona?.id &&
    (persona.as === "page" ? normalizeBool(row.invited) : slurpIsOpenPersonaPage(mapAccount(row)));
  return new Set(
    (await slurpAccountRows(db))
      .filter((row) => !isOtherHalf(row))
      .map((row) => normalizeHandle(row.handle, row.entityId)),
  );
}

/**
 * Give every account the handle it should have (`planSlurpPublicHandles`). What names the old handle follows: the
 * author line of that account's comments, and "@old" in posts, comments and messages once nobody holds it.
 */
export async function reconcileSlurpPublicHandles(db: DB): Promise<void> {
  await db.transaction(async (tx) => {
    const rows = await slurpAccountRows(tx);
    const pages = slurpOpenPersonaPages(rows.filter((row) => row.kind === "persona").map(mapAccount));
    const plan = planSlurpPublicHandles(rows, pages);
    if (!plan.size) return;
    const held = new Set(rows.map((row) => plan.get(row.id) ?? row.handle));
    const renamed = new Map<string, string>();
    for (const row of rows) {
      const handle = plan.get(row.id);
      if (!handle) continue;
      await tx.update(slpAccounts).set({ handle, updatedAt: now() }).where(eq(slpAccounts.id, row.id));
      if (!held.has(row.handle)) renamed.set(row.handle.toLowerCase(), handle);
    }
    const follow = (text: string) =>
      text.replace(/@([a-z0-9_]+)/giu, (mention, handle: string) => {
        const next = renamed.get(handle.toLowerCase());
        return next ? `@${next}` : mention;
      });
    for (const row of await tx.select().from(slpInteractions)) {
      const handle = plan.get(row.actorAccountId);
      const content = row.content && follow(row.content);
      if (!handle && content === row.content) continue;
      const actorSnapshot = handle ? JSON.stringify({ ...parseRecord(row.actorSnapshot), handle }) : row.actorSnapshot;
      await tx.update(slpInteractions).set({ content, actorSnapshot }).where(eq(slpInteractions.id, row.id));
    }
    if (!renamed.size) return;
    for (const table of [slpPosts, slurpMessages]) {
      for (const row of await tx.select().from(table)) {
        const content = follow(row.content);
        if (content !== row.content) await tx.update(table).set({ content }).where(eq(table.id, row.id));
      }
    }
  });
}

/**
 * Comments, likes, votes and Story views whose fan account is gone belong to that persona's fan account of today. A
 * fan account that comes back has a new id, so without this its persona could no longer edit, delete or undo them.
 */
export async function relinkSlurpPersonaActivity(db: DB): Promise<void> {
  await db.transaction(async (tx) => {
    const accounts = await slurpAccountRows(tx);
    const fans = new Map(
      accounts.filter((row) => row.kind === "persona" && normalizeBool(row.invited)).map((row) => [row.entityId, row]),
    );
    if (!fans.size) return;
    const known = new Set(accounts.map((row) => row.id));
    const rows = await tx.select().from(slpInteractions);
    const lost = rows.filter((row) => !known.has(row.actorAccountId));
    if (!lost.length) return;
    // A page only ever acts under its own posts. One that is gone is not its persona's fan account, and stays unnamed.
    const authors = new Set((await tx.select().from(slpPosts)).map((post) => post.authorAccountId));
    const owners = new Map<string, AccountRow>();
    for (const row of lost) {
      const actor = parseAuthorSnapshot(row.actorSnapshot);
      const fan = actor?.kind === "persona" && !authors.has(row.actorAccountId) ? fans.get(actor.entityId) : undefined;
      if (fan) owners.set(row.actorAccountId, fan);
    }
    // One like, vote or view per post: the account that came back may have repeated it.
    const once = (row: (typeof rows)[number], actorId: string) =>
      [row.postId, row.type, row.parentInteractionId, actorId].join(" ");
    const taken = new Set(rows.filter((row) => row.type !== "reply").map((row) => once(row, row.actorAccountId)));
    for (const row of lost) {
      const fan = owners.get(row.actorAccountId);
      if (!fan) continue;
      if (taken.has(once(row, fan.id))) {
        await tx.delete(slpInteractions).where(eq(slpInteractions.id, row.id));
        continue;
      }
      if (row.type !== "reply") taken.add(once(row, fan.id));
      await tx
        .update(slpInteractions)
        .set({ actorAccountId: fan.id, actorSnapshot: JSON.stringify(snapshotForAccount(mapAccount(fan))) })
        .where(eq(slpInteractions.id, row.id));
    }
  });
}

const relinked = new WeakSet<object>();

/** `relinkSlurpPersonaActivity` once per opened database, for what an older version left behind. Never throws; the next
 *  storage tries a failed one again. */
export async function relinkSlurpPersonaActivityOnce(db: DB): Promise<void> {
  if (relinked.has(db._fileStore)) return;
  relinked.add(db._fileStore);
  await relinkSlurpPersonaActivity(db).catch((error: unknown) => {
    relinked.delete(db._fileStore);
    logger.warn(error, "[slurp] Could not give old comments back to their persona");
  });
}

/** The persona as everybody else on Slurp knows it: by its Creator page's name while that page is open. */
export async function slurpPersonaInPublic<T extends Pick<SlpAccount, "id" | "displayName" | "handle">>(
  db: DB,
  personaId: string,
  viewer: T,
): Promise<T> {
  const page: SlurpAccount | null = await createSlurpStorage(db).getSlurpAccountForEntity("persona", personaId);
  return page && slurpIsOpenPersonaPage(page)
    ? { ...viewer, displayName: page.displayName, handle: page.handle }
    : viewer;
}

/**
 * The accounts a list of Creators, a plan or a cast picks from, one per person (`slurpOncePerPerson`). A fan account
 * that a couple, a collab or a drama already names stays, so nothing that is running loses its people.
 */
export async function listSlurpCreatorsToPick(db: DB): Promise<SlurpAccount[]> {
  const settings = createAppSettingsStorage(db);
  const [accounts, ...stories] = await Promise.all([
    createSlurpStorage(db).listNoodlerAccounts(),
    settings.get(SLURP_CREATOR_TIES_KEY),
    settings.get(SLP_DRAMA_STATE_KEY),
  ]);
  return slurpOncePerPerson(accounts, (id) => stories.some((story) => story?.includes(id)));
}
