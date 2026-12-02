// ──────────────────────────────────────────────
// Otome Hearth: costumes (#2583): the Shop's four costumes and everyone's Underwear as wardrobe items
// ──────────────────────────────────────────────
// A costume is a look item no banner writes (SH/costumes.ts: its ids, price and wire shapes), one per costume and
// person: `costume-<costume>-<owner>`, the owner a love interest's id or `me`. Owning it is its id in
// `state.owned.items` (with `owned.at` and `owned.unseen`, as a pull adds them), nothing else.
// - costumeItem builds the item, saveCostume saves it (the first save wins, so an item with its look, art or story is
//   never replaced; a purchase, which saves it before the write that buys it, replaces one left unowned by a purchase
//   that never landed, while it has no look): a Shop costume is a 5★ look with a first-wear scene (his-look5 of its
//   love interest; her-look5 for the protagonist, whose `li` is the love interest who sees it first), Underwear a
//   plain 4★ look with none (his-look4; her-look4 with no `li`). Its banner is COSTUME_BANNER and, until its look is
//   written, its title the costume's English one.
// - ensureCostumeLook writes its look, once: one structured call (S/prompts.ts costumeMessages; label
//   `costume/<item id>`) in the run's foreground queue, which reads the item again first, so two requests share one
//   call; then one revision-checked write sets `look` and the title (the look's name) only while the item has none. A
//   look already there is returned with no call. The kink suit is written from its wearer's own tastes (tastesOf: a
//   bible's intimacy with at least one label) and only under NSFW Heat: without either it is a 409 `locked`. The call
//   may fail as any does (503 `no-connection`, 422 `declined`, 502 `bad-format`); nothing is saved then. A Shop
//   costume's look is written at purchase (S/routes/shop.ts), Underwear's on its first open (S/items/open.ts), which
//   also writes a bought one's whose call failed.
// - ensureUnderwear gives Underwear on a read of the run (GET /runs/:run): the protagonist's at once, a love
//   interest's once their affection level reaches UNDERWEAR_LEVEL. It saves each item, then adds every missing id in
//   one write of the state; the next read shows them. No model call, no paint, and it never throws.
// A costume is painted as any look is (S/art/outfits.ts), by its purchase or its first open.
import { z } from "zod";
import type { BibleIntimacy, LiId } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen } from "../../../../../client/src/features/otome-forge/shared/content.js";
import {
  COSTUME_BANNER,
  COSTUME_ME,
  COSTUME_TITLES,
  UNDERWEAR_LEVEL,
  costumeItemId,
  parseCostumeItemId,
  type CostumeId,
  type CostumeOwner,
} from "../../../../../client/src/features/otome-forge/shared/costumes.js";
import { levelOf } from "../../../../../client/src/features/otome-forge/shared/economy.js";
import type { Item, ItemLook } from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { updateIfChanged } from "../art/paint.js";
import { generateJson, readOrGenerate, type GenerationDeps } from "../generation.js";
import { OtomeForgeError } from "../http.js";
import { itemId, runDocTarget, stateId } from "../ids.js";
import { costumeMessages } from "../prompts.js";
import { normalizeState, readRun, type RunDocuments } from "../schemas/state.js";
import { ITEM_LIMITS, normalizeItem } from "../schemas/wish.js";
import type { OtomeStore } from "../store.js";

export interface CostumeDeps extends GenerationDeps {
  store: OtomeStore;
}

/** What the look's reply needs: a short name and one line of tags. */
const COSTUME_LOOK_TOKENS = 400;
const CostumeLookSchema = z.object({ name: z.string(), outfitLine: z.string() });

const notFound = (what: string) => new OtomeForgeError(404, `No such ${what}.`, "not-found");
const itemTarget = (runId: string, id: string) => runDocTarget("item", itemId(runId, id));
const tidy = (value: string, max: number) => value.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The item `owner`'s costume is (see the header). `seenBy`: for a Shop costume of the protagonist's own, the love
 * interest who sees them in it first.
 */
export function costumeItem(costume: CostumeId, owner: CostumeOwner, seenBy: LiId | undefined, at: string): Item {
  const mine = owner === COSTUME_ME;
  const bought = costume !== "underwear";
  return {
    id: costumeItemId(costume, owner),
    kind: `${mine ? "her" : "his"}-look${bought ? 5 : 4}`,
    banner: COSTUME_BANNER,
    li: mine ? (bought && seenBy) || null : owner,
    title: COSTUME_TITLES[costume],
    art: null,
    story: null,
    createdAt: at,
  };
}

/**
 * Saves a costume's item, unless it is saved already (the first save wins). `unowned`: nobody owns it yet (a purchase
 * is about to buy it), so one saved by a purchase that never landed is replaced while it has no look.
 */
export async function saveCostume(
  deps: Pick<CostumeDeps, "store">,
  runId: string,
  item: Item,
  { unowned = false }: { unowned?: boolean } = {},
): Promise<void> {
  await deps.store.mutateDoc(itemTarget(runId, item.id), normalizeItem, (current) =>
    current?.id === item.id && (current.look || !unowned) ? current : item,
  );
}

/**
 * The tastes a kink suit is written from: `owner`'s own (a love interest's bible, or the protagonist's), or null while
 * none are written.
 */
export function tastesOf(run: Pick<RunDocuments, "units" | "player">, owner: CostumeOwner): BibleIntimacy | null {
  const bible = owner === COSTUME_ME ? run.player.bible : run.units.find((unit) => unit.id === owner)?.bible;
  const intimacy = bible?.intimacy;
  return intimacy && (intimacy.preferences.length || intimacy.attractions.length) ? intimacy : null;
}

/** Who wears `owner`'s costume, as its look call reads them: the protagonist, or a love interest of the cast. */
function wearerOf(run: Pick<RunDocuments, "units" | "player">, owner: CostumeOwner) {
  if (owner === COSTUME_ME) {
    const { name, pronouns, look } = run.player;
    const outfitLine = look.outfitLine || run.player.bible?.look.outfitLine || "";
    return { name, pronouns, presentation: look.presentation, outfitLine };
  }
  const unit = run.units.find((candidate) => candidate.id === owner);
  if (!unit) throw notFound("love interest");
  return {
    name: unit.name,
    pronouns: unit.pronouns,
    presentation: unit.bible?.look.presentation ?? "person",
    outfitLine: unit.outfitLine || unit.bible?.look.outfitLine || "",
  };
}

/** The costume item `id` with its look, written now if it has none (see the header). */
export async function ensureCostumeLook(
  deps: CostumeDeps,
  runId: string,
  id: string,
  { debugMode, signal }: { debugMode: boolean; signal?: AbortSignal },
): Promise<Item> {
  const parsed = parseCostumeItemId(id);
  if (!parsed) throw notFound("costume");
  const { costume, owner } = parsed;
  const stored = () => deps.store.readDoc(itemId(runId, id), normalizeItem);
  const read = async () => {
    const item = await stored();
    return item?.id === id && item.look ? item : null;
  };
  return readOrGenerate(runId, read, async () => {
    signal?.throwIfAborted();
    const [run, item] = await Promise.all([readRun(deps.store, runId), stored()]);
    if (!run) throw notFound("Otome Hearth story");
    if (item?.id !== id) throw notFound("costume");
    const tastes = costume === "kink" ? tastesOf(run, owner) : null;
    if (costume === "kink" && (!intimacyOpen(run.world.content) || !tastes)) {
      throw new OtomeForgeError(409, "A kink suit is made from tastes written under NSFW Heat.", "locked");
    }
    const { value } = await generateJson(deps, {
      runId,
      job: "structured",
      label: `costume/${id}`,
      messages: costumeMessages({ costume, world: run.world, wearer: wearerOf(run, owner), tastes }),
      schema: CostumeLookSchema,
      normalize: (reply) => {
        const look: ItemLook = {
          name: tidy(reply.name, ITEM_LIMITS.title),
          outfitLine: tidy(reply.outfitLine, ITEM_LIMITS.line),
        };
        return !look.name ? "name is empty" : !look.outfitLine ? "outfitLine is empty" : look;
      },
      maxTokens: COSTUME_LOOK_TOKENS,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const saved = await updateIfChanged(deps.store, itemTarget(runId, id), normalizeItem, (current) =>
      current.id === id && !current.look ? { ...current, look: value, title: value.name } : undefined,
    );
    if (!saved?.value.look) throw notFound("costume");
    return saved.value;
  });
}

/** Gives the Underwear that is owed and not owned yet (see the header). Never throws. */
export async function ensureUnderwear(
  deps: Pick<CostumeDeps, "store" | "runtime">,
  runId: string,
  run: Pick<RunDocuments, "units" | "state">,
): Promise<void> {
  try {
    const owners: CostumeOwner[] = [
      COSTUME_ME,
      ...run.units
        .filter((unit) => unit.bible && levelOf(run.state.lis[unit.id]?.points ?? 0) >= UNDERWEAR_LEVEL)
        .map((unit) => unit.id),
    ];
    const due = owners.filter((owner) => !run.state.owned.items.includes(costumeItemId("underwear", owner)));
    if (!due.length) return;
    const at = new Date().toISOString();
    for (const owner of due) await saveCostume(deps, runId, costumeItem("underwear", owner, undefined, at));
    const ids = due.map((owner) => costumeItemId("underwear", owner));
    await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (state) => {
      const missing = ids.filter((id) => !state.owned.items.includes(id));
      if (!missing.length) return undefined;
      return {
        ...state,
        owned: {
          ...state.owned,
          items: [...state.owned.items, ...missing],
          at: { ...state.owned.at, ...Object.fromEntries(missing.map((id) => [id, at])) },
          unseen: [...state.owned.unseen, ...missing],
        },
      };
    });
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] Underwear was not given: %s",
      error instanceof Error ? error.message : String(error),
    );
  }
}
