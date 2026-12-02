// ──────────────────────────────────────────────
// Otome Hearth: costumes (#2583): the Shop's four costumes and everyone's Underwear, their ids, price and wire shapes
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles. A costume is a look item no banner writes (SH/wish.ts Item), one per costume
// and person, with the id `costume-<costume>-<owner>`: the owner is a love interest's id, or `me` for the protagonist.
// - The Shop sells the maid costume, the latex bunny suit, the swimsuit and, under NSFW Heat only, the kink suit
//   (costumesFor), each for COSTUME_COST, to one person at a time: a 5★ look (his-look5, or her-look5 with the love
//   interest who sees it first as its `li`), so it has a first-wear scene. One is sold out once everyone has it, and on
//   sale again when a new love interest joins.
// - Underwear is never sold: the protagonist's is given at once and a love interest's at affection UNDERWEAR_LEVEL
//   (S/items/costume.ts), as a plain look with no scene (her-look4, his-look4).
// A model call writes each costume's look for its wearer (S/prompts.ts costumeMessages; the kink suit from their tastes):
// a bought one's at purchase, Underwear's on its first open. Until then the item has no `look` and carries its English
// title here; the client names a costume through its own ui.otomeForge.costumes.* keys.
import type { LiId } from "./api-types";
import { intimacyOpen, type ContentSettings } from "./content";

export const COSTUME_IDS = ["maid", "bunny", "swimsuit", "kink", "underwear"] as const;
export type CostumeId = (typeof COSTUME_IDS)[number];

/** The costumes the Shop sells, in shelf order. */
export const SHOP_COSTUME_IDS = ["maid", "bunny", "swimsuit", "kink"] as const;
export type ShopCostumeId = (typeof SHOP_COSTUME_IDS)[number];

/** Starlight per costume, for one person (the maintainer's, 2026-12-02). */
export const COSTUME_COST = 1000;

/** The affection level at which a love interest's Underwear is given. */
export const UNDERWEAR_LEVEL = 5;

/** Whose costume it is: a love interest's id, or the protagonist. */
export const COSTUME_ME = "me";
export type CostumeOwner = typeof COSTUME_ME | LiId;

export function isCostumeId(value: unknown): value is CostumeId {
  return typeof value === "string" && (COSTUME_IDS as readonly string[]).includes(value);
}

export function isShopCostumeId(value: unknown): value is ShopCostumeId {
  return typeof value === "string" && (SHOP_COSTUME_IDS as readonly string[]).includes(value);
}

/**
 * The costumes offered under these content settings, in shelf order: the kink suit only under NSFW Heat (intimacyOpen),
 * which the server enforces too. One bought earlier stays owned when Heat is lowered.
 */
export function costumesFor(content: Pick<ContentSettings, "heat">): ShopCostumeId[] {
  return SHOP_COSTUME_IDS.filter((costume) => costume !== "kink" || intimacyOpen(content));
}

/** A costume item's id pattern, without anchors (SH/wish.ts ITEM_ID takes it in). The owner is `me` or a love interest's id. */
export const COSTUME_ITEM_PATTERN = `costume-(?:${COSTUME_IDS.join("|")})-(?:${COSTUME_ME}|li-[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-z]{4})`;

const COSTUME_ITEM = new RegExp(`^costume-(${COSTUME_IDS.join("|")})-(.+)$`);
const COSTUME_ITEM_ID = new RegExp(`^${COSTUME_ITEM_PATTERN}$`);

/** `costume-<costume>-<owner>`: the item id of `owner`'s costume. */
export const costumeItemId = (costume: CostumeId, owner: CostumeOwner) => `costume-${costume}-${owner}`;

/** The costume and its owner an item id names, or null for any other item. */
export function parseCostumeItemId(id: unknown): { costume: CostumeId; owner: CostumeOwner } | null {
  if (typeof id !== "string" || !COSTUME_ITEM_ID.test(id)) return null;
  const match = COSTUME_ITEM.exec(id);
  return match ? { costume: match[1] as CostumeId, owner: match[2]! } : null;
}

/** The `banner` a costume item carries: no banner wrote it. */
export const COSTUME_BANNER = "shop";

/**
 * Each costume's English title, which its item carries until its look is written (the look's own name replaces it).
 * Model-facing once it reaches a prompt, never localized.
 */
export const COSTUME_TITLES: Readonly<Record<CostumeId, string>> = {
  maid: "Maid costume",
  bunny: "Latex bunny suit",
  swimsuit: "Swimsuit",
  kink: "Kink suit",
  underwear: "Underwear",
};

/** Each costume as its look prompt names it (S/prompts.ts costumeMessages). English; the kink suit has its own prompt. */
export const COSTUME_PROMPT_NAMES: Readonly<Record<Exclude<CostumeId, "kink">, string>> = {
  maid: "a maid costume",
  bunny: "a latex bunny suit",
  swimsuit: "a swimsuit",
  underwear: "a set of underwear",
};

// ── Wire shapes ──

/** One person a costume can be bought for. */
export interface ShopCostumePerson {
  owner: CostumeOwner;
  /** A love interest's name; "" for the protagonist (the client says "You"). */
  name: string;
  /** A love interest's accent colour. */
  accent?: string;
  /** They have it already. */
  owned: boolean;
  /** The kink suit only: their tastes are not written yet, so it cannot be bought for them. */
  locked?: true;
}

/** A costume on the Shop's shelf. */
export interface ShopCostumeView {
  id: ShopCostumeId;
  price: number;
  /** The protagonist first, then the love interests in cast order. */
  people: ShopCostumePerson[];
  /** Everyone has it: nothing to buy until a new love interest joins. */
  soldOut: boolean;
}

/**
 * POST /runs/:run/shop/costumes: who the costume is for, and, for the protagonist's own, the love interest who sees them
 * in it first (their first-wear scene).
 */
export interface CostumeBuyBody {
  costume: ShopCostumeId;
  owner: CostumeOwner;
  seenBy?: LiId;
  requestId?: string;
}
