// ──────────────────────────────────────────────
// Otome Hearth: alternative forms (#2646): syncing a love interest's alternate form item, painting it, and revealing it
// ──────────────────────────────────────────────
// An alternate form is stored as a `his-look4` item (`alt-form-<liId>`, banner ALT_FORM_BANNER) owned by the run.
// - AI-generated alternate forms (written in P3 bible generation or mid-story arrival) start `spoilered: true` so the
//   Wardrobe conceals their name, description, and art until the form first appears in a served story scene (or the
//   player clicks "Reveal spoiler"). They are NOT added to `state.owned.unseen` so no dot spoils the secret.
// - Player-authored alternate forms toggled on in the bible editor start revealed (`spoilered` omitted) and queue
//   painting immediately (respecting image connection, Ask before painting, and prompt review); changing the visual
//   description or `keepLikeness` triggers a background repaint. Toggling the alternate form off removes the item,
//   clears it from `unit.outfits` / `unit.wornOutfit`, and releases its gallery image.
import type {
  BibleAlternateForm,
  LiId,
  Paint,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  ALT_FORM_BANNER,
  altFormItemId,
  parseAltFormItemId,
} from "../../../../../client/src/features/otome-forge/shared/alternate-form.js";
import type { Item } from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { addOutfit, itemArtOwner, queueItemArt, requeueItemArt, type ItemArtDeps } from "../art/outfits.js";
import { paintIsLive, paintSettled, releaseReplacedImage, updateIfChanged } from "../art/paint.js";
import { itemId, runDocTarget, stateId, unitId } from "../ids.js";
import { normalizeState, type RunDocuments } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeItem } from "../schemas/wish.js";

const itemTarget = (runId: string, id: string) => runDocTarget("item", itemId(runId, id));

/** Builds a fresh alternate form wardrobe item for `li`. */
export function alternateFormItem(
  li: LiId,
  form: BibleAlternateForm,
  { at, spoilered }: { at: string; spoilered: boolean },
): Item {
  return {
    id: altFormItemId(li),
    kind: "his-look4",
    banner: ALT_FORM_BANNER,
    li,
    title: form.name,
    look: {
      name: form.name,
      outfitLine: form.visualDescription,
      keepLikeness: form.keepLikeness,
    },
    art: null,
    story: null,
    ...(spoilered ? { spoilered: true as const } : {}),
    createdAt: at,
  };
}

/**
 * Syncs `li`'s alternate form wardrobe item with `form` (present = create/update, absent = remove).
 * - `revealed`: true when the player authored/edited it in the bible (starts unspoilered); false for AI-generated forms.
 * - `paint`: true to queue painting (or repainting when `visualDescription`/`keepLikeness` changed) immediately.
 */
export async function syncAlternateFormItem(
  deps: ItemArtDeps,
  runId: string,
  li: LiId,
  form: BibleAlternateForm | undefined,
  {
    revealed,
    paint,
    debugMode = false,
    review = false,
  }: { revealed: boolean; paint: boolean; debugMode?: boolean; review?: boolean },
): Promise<Paint | null> {
  const id = altFormItemId(li);
  if (!form) {
    // Toggled OFF: remove the item doc first so any queued/active paintItem cannot save onto it, then clear unit
    // outfits/wornOutfit and owned state. If a paint is mid-finish (between save and addOutfit), schedule a post-settle
    // pass so any late-added outfit reference is also cleaned up once it finishes.
    const cleanUnitAndOwned = async () => {
      let outfitRef: string | undefined;
      await updateIfChanged(deps.store, runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => {
        const existing = current.outfits.find((outfit) => outfit.id === id);
        if (!existing && current.wornOutfit !== id) return undefined;
        outfitRef = existing?.ref;
        const { wornOutfit, ...rest } = current;
        return {
          ...rest,
          outfits: current.outfits.filter((outfit) => outfit.id !== id),
          ...(wornOutfit && wornOutfit !== id ? { wornOutfit } : {}),
        };
      });
      await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (state) => {
        if (!state.owned.items.includes(id) && !state.owned.unseen.includes(id) && !(id in state.owned.at)) {
          return undefined;
        }
        const { [id]: _removedAt, ...restAt } = state.owned.at;
        return {
          ...state,
          owned: {
            ...state.owned,
            items: state.owned.items.filter((entry) => entry !== id),
            unseen: state.owned.unseen.filter((entry) => entry !== id),
            at: restAt,
          },
        };
      });
      return outfitRef;
    };
    const removed = await deps.store.takeDoc(itemId(runId, id), normalizeItem);
    const outfitRef = await cleanUnitAndOwned();
    const refToRelease = removed?.art?.ref || outfitRef;
    if (refToRelease) {
      await releaseReplacedImage(deps, { ref: refToRelease }, {});
    }
    const owner = itemArtOwner(id);
    if (paintIsLive(runId, owner)) {
      void paintSettled(runId, owner).then(async () => {
        const current = await deps.store.readDoc(itemId(runId, id), normalizeItem);
        if (current?.id) return;
        const lateRef = await cleanUnitAndOwned();
        if (lateRef && lateRef !== refToRelease) {
          await releaseReplacedImage(deps, { ref: lateRef }, {});
        }
      });
    }
    return null;
  }

  const at = new Date().toISOString();
  let artChanged = false;
  const saved = await deps.store.mutateDoc(itemTarget(runId, id), normalizeItem, (current) => {
    if (!current?.id) {
      artChanged = true;
      return alternateFormItem(li, form, { at, spoilered: !revealed });
    }
    const prevLook = current.look;
    const prevKeep = prevLook?.keepLikeness !== false;
    artChanged = !prevLook || prevLook.outfitLine !== form.visualDescription || prevKeep !== form.keepLikeness;
    const nextSpoilered = !revealed && current.spoilered === true;
    const { spoilered: _oldSpoiler, ...base } = current;
    return {
      ...base,
      title: form.name,
      look: {
        name: form.name,
        outfitLine: form.visualDescription,
        keepLikeness: form.keepLikeness,
      },
      ...(nextSpoilered ? { spoilered: true as const } : {}),
    };
  });
  const item = saved ?? alternateFormItem(li, form, { at, spoilered: !revealed });

  // Ensure the run owns this item (without adding a spoilered form to `unseen` so no dot spoils the secret).
  await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (state) => {
    if (state.owned.items.includes(id)) return undefined;
    return {
      ...state,
      owned: {
        ...state.owned,
        items: [...state.owned.items, id],
        at: { ...state.owned.at, [id]: at },
      },
    };
  });

  // Keep unit.outfits metadata (name, outfitLine, keepLikeness) aligned if already painted.
  if (item.art?.url) {
    await addOutfit(deps, runId, item, { repoint: true });
  }

  if (!paint) return item.art;
  if (!item.art) return queueItemArt(deps, runId, item, { debugMode, review });
  if (artChanged || item.art.state === "waiting-consent") {
    return requeueItemArt(deps, runId, item, { debugMode, review });
  }
  return item.art;
}

/**
 * Queues initial painting for `li`'s alternate form if they have one and it has not been claimed yet (called right
 * after `li`'s base portrait settles during forge/arrival so `keepLikeness: true` has the portrait reference ready).
 */
export async function queueAlternateFormArt(
  deps: ItemArtDeps,
  runId: string,
  li: LiId,
  { debugMode = false, review = false }: { debugMode?: boolean; review?: boolean } = {},
): Promise<Paint | null> {
  const id = altFormItemId(li);
  const item = await deps.store.readDoc(itemId(runId, id), normalizeItem);
  if (!item?.id || !item.look || item.art) return item?.art ?? null;
  return queueItemArt(deps, runId, item, { debugMode, review });
}

/**
 * Clears `spoilered` on an alternate form item (when it first appears in a served story scene or when the player
 * clicks "Reveal spoiler" in the Wardrobe). Idempotent; returns true if the item changed.
 */
export async function revealAlternateForm(
  deps: Pick<ItemArtDeps, "store">,
  runId: string,
  id: string,
): Promise<boolean> {
  if (!parseAltFormItemId(id)) return false;
  const saved = await updateIfChanged(deps.store, itemTarget(runId, id), normalizeItem, (current) => {
    if (!current.id || !current.spoilered) return undefined;
    const { spoilered: _cleared, ...rest } = current;
    return rest;
  });
  return !!saved?.changed;
}

/**
 * Safety net on GET /runs/:run (like ensureUnderwear): ensures any cast unit with `bible.alternateForm` has its
 * `alt-form-<liId>` item created and owned (spoilered, without triggering paid paints). Never throws.
 */
export async function ensureAlternateForms(
  deps: ItemArtDeps,
  runId: string,
  run: Pick<RunDocuments, "units" | "state">,
): Promise<void> {
  try {
    const missing = run.units.filter(
      (unit) => unit.bible?.alternateForm && !run.state.owned.items.includes(altFormItemId(unit.id)),
    );
    if (!missing.length) return;
    for (const unit of missing) {
      await syncAlternateFormItem(deps, runId, unit.id, unit.bible!.alternateForm, {
        revealed: false,
        paint: false,
      });
    }
  } catch (error) {
    deps.runtime.logger.warn(
      "[otome-forge] Alternate forms were not synced: %s",
      error instanceof Error ? error.message : String(error),
    );
  }
}
