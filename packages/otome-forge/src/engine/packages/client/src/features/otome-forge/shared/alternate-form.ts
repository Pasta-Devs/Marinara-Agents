// ──────────────────────────────────────────────
// Otome Hearth: alternative forms (#2646): a love interest's disguise, transformation, or second form as a wardrobe item
// ──────────────────────────────────────────────
// Pure TypeScript shared by both bundles. An alternate form is a look item no Wish banner writes (SH/wish.ts Item),
// one per love interest, with the id `alt-form-<liId>`. Like Underwear, once painted it is always attached to scene
// wardrobes without taking random 4★ look slots; AI-generated forms start spoilered in the Wardrobe until they appear
// in a served story scene or the player reveals them manually.
import type { LiId } from "./api-types";

/** The `banner` an alternate form item carries: no banner wrote it. */
export const ALT_FORM_BANNER = "alternate-form";

/** Maximum character lengths for an alternate form's name and visual description. */
export const ALT_FORM_NAME_MAX = 120;
export const ALT_FORM_DESC_MAX = 600;

/** An alternate form item's id pattern, without anchors (SH/wish.ts ITEM_ID takes it in). */
export const ALT_FORM_ITEM_PATTERN = `alt-form-li-[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-z]{4}`;

const ALT_FORM_ITEM = new RegExp(`^alt-form-(li-[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-z]{4})$`);

/** `alt-form-<liId>`: the item id of `li`'s alternate form. */
export const altFormItemId = (li: LiId) => `alt-form-${li}`;

/** The love interest id an alternate form item id names, or null for any other item. */
export function parseAltFormItemId(id: unknown): LiId | null {
  if (typeof id !== "string") return null;
  const match = ALT_FORM_ITEM.exec(id);
  return match ? match[1]! : null;
}
