// Otome Hearth: the checks a love interest's bible must pass
// BibleSchema (S/schemas/unit.ts) checks the shape; checkBible checks what needs the whole bible. It is generateJson's
// `normalize` for the bible step, so a failure there sends the one repair turn and then fails the step, and the bible
// editor route runs it on every edit. Love interests are always adults and never in a school role (#2735: a university student is fine).
// saveBible is the one write of a bible that is already there, with what follows it on the unit, in the state and in
// the Wardrobe: the editor route's, and the story's own change once an arc has ended (#2689, S/story/growth.ts).
import type { Bible, LiId, Pronouns, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { isBibleFileKey } from "../../../../../client/src/features/otome-forge/shared/bible-file.js";
import {
  MASK_TELLS_MIN,
  MIN_AGE,
  isSchoolRole,
  WOUND_STAGE,
} from "../../../../../client/src/features/otome-forge/shared/bible.js";
import type { ItemArtDeps } from "../art/outfits.js";
import { updateIfChanged } from "../art/paint.js";
import { conflict } from "../http.js";
import { runDocTarget, stateId, unitId } from "../ids.js";
import { syncAlternateFormItem } from "../items/alternate-form.js";
import { normalizeState, remapLearnedTells } from "../schemas/state.js";
import { normalizeAlternateForm, normalizeIntimacy, normalizeUnit, type BibleReply } from "../schemas/unit.js";

export interface BibleContext {
  /** The pronouns the player picked for him; the bible always carries these. */
  pronouns?: Pronouns;
  /**
   * The run's other love interests: web rows are kept only for these, keyed by id. A row keyed by name moves to that
   * id. #2925: a row keyed by a place in a Bibles file ("#2") moves only to the love interest taken from that place
   * (`key`), and is dropped when nobody was; it is never read as a name.
   */
  others?: ReadonlyArray<{ id: LiId; name: string; key?: string }>;
  /** False for a new bible in a story that may not have intimacy preferences (#1936): any the model wrote are dropped. */
  intimacy?: boolean;
  /** A model's reply: an empty `whenIntimate` is one not written (#3222). */
  reply?: boolean;
}

/** The bible made consistent with its love interest, or the reason it is refused (a string the model is shown). */
export function checkBible(
  bible: Bible | BibleReply,
  { pronouns, others, intimacy = true, reply = false }: BibleContext = {},
): Bible | string {
  if (!(bible.age >= MIN_AGE)) return `age must be ${MIN_AGE} or older; this love interest is an adult`;
  if (isSchoolRole(bible.role)) {
    return `role must be an adult role, never a school role; a student must be a university or college student (got "${bible.role.slice(0, 80)}")`;
  }
  // Counted as the editor saves them (trimmed, blank ones dropped); the schema already caps how many there are.
  const tells = bible.mask.tells.map((tell) => tell.trim()).filter(Boolean);
  if (tells.length < MASK_TELLS_MIN) return `mask.tells must hold at least ${MASK_TELLS_MIN} non-blank tells`;
  if (!bible.secrets.some((secret) => secret.revealAt.stage === WOUND_STAGE)) {
    return `at least one secret must have revealAt.stage ${WOUND_STAGE} (the Wound)`;
  }

  const ids = new Set<string>();
  const secrets = bible.secrets.map((secret, index) => {
    let id = secret.id.trim() || `secret-${index + 1}`;
    while (ids.has(id)) id = `${id}-${index + 1}`;
    ids.add(id);
    return { ...secret, id };
  });

  let web = bible.web;
  if (others) {
    const byName = new Map(others.map((other) => [other.name.trim().toLowerCase(), other.id]));
    const byKey = new Map(others.flatMap((other) => (other.key ? [[other.key, other.id] as const] : [])));
    const known = new Set(others.map((other) => other.id));
    web = {};
    for (const [key, row] of Object.entries(bible.web)) {
      const id = known.has(key) ? key : isBibleFileKey(key) ? byKey.get(key) : byName.get(key.trim().toLowerCase());
      if (id && !web[id]) web[id] = row;
    }
  }
  // #2646: alternateForm is optional; hasAlternateForm: false drops any stray block, hasAlternateForm: true requires one.
  const { intimacy: written, hasAlternateForm, alternateForm: rawAlt, ...rest } = bible as BibleReply;
  let alternateForm: Bible["alternateForm"];
  if (hasAlternateForm === true) {
    if (!rawAlt) return "hasAlternateForm is true, so alternateForm with name and visualDescription is required";
    const normalized = normalizeAlternateForm(rawAlt);
    if (typeof normalized === "string") return normalized;
    alternateForm = normalized;
  } else if (hasAlternateForm !== false && rawAlt) {
    const normalized = normalizeAlternateForm(rawAlt);
    if (typeof normalized === "string") return normalized;
    alternateForm = normalized;
  }
  // Intimacy is optional: kept trimmed where the story may have it, dropped where it may not, or when nothing is left.
  const kept = intimacy && written ? normalizeIntimacy(written, { reply }) : null;
  return {
    ...rest,
    ...(pronouns ? { pronouns } : {}),
    mask: { ...bible.mask, tells },
    secrets,
    web,
    ...(kept && typeof kept !== "string" ? { intimacy: kept } : {}),
    ...(alternateForm ? { alternateForm } : {}),
  };
}

/**
 * Saves the bible `write` makes of the one a love interest has, and what follows a bible wherever it changes: his
 * pronouns and look on the unit (the run view and scene cards read the pronouns there, and the next paint reads the
 * look; the Image appearance the player set is kept unless the bible's own changed), the mask tells the protagonist
 * has learned, and his alternate form's wardrobe item (#2646).
 * `edit` is the player's own edit (POST /runs/:run/lis/:li/bible): the bible is marked edited, and an alternate form the
 * edit enabled or changed is shown and painted. Without it the change is the story's own (#2689): nothing is painted,
 * and a form stays as hidden as it was (a new one hidden). `appearance` is the Image appearance that change was written
 * from: one the player has set since stays.
 * The unit as saved, or null when there is none; 409 `conflict` while it has no bible.
 */
export async function saveBible(
  deps: ItemArtDeps,
  runId: string,
  li: LiId,
  write: (current: Bible) => Bible,
  edit?: { debugMode: boolean; review: boolean },
  appearance?: string,
): Promise<Unit | null> {
  let tellsBefore: readonly string[] = [];
  let altBefore: Bible["alternateForm"];
  const unit = await deps.store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => {
    if (!current.bible) throw conflict("This bible is still being written.");
    const bible = write(current.bible);
    tellsBefore = current.bible.mask.tells;
    altBefore = current.bible.alternateForm;
    return {
      ...current,
      pronouns: bible.pronouns,
      identityLine:
        bible.look.identityLine === current.bible.look.identityLine ||
        (appearance !== undefined && current.identityLine !== appearance)
          ? current.identityLine
          : bible.look.identityLine,
      outfitLine: bible.look.outfitLine,
      bible,
      ...(edit ? { bibleEdited: true } : {}),
    };
  });
  if (!unit) return null;
  // The tells he has learned are indexes into `mask.tells`: follow them to where the change left those tells, so none
  // names a tell the protagonist did not read.
  // ponytail: the unit and the state are two writes, so a scene card built between them reads the old indexes
  // against the new tells; the upgrade path is to store each learned tell's text beside its index.
  const tellsAfter = unit.bible?.mask.tells;
  if (tellsAfter && tellsBefore.join("\n") !== tellsAfter.join("\n")) {
    await updateIfChanged(deps.store, runDocTarget("state", stateId(runId)), normalizeState, (state) => {
      const learned = state.lis[li]?.tellsLearned ?? [];
      const remapped = remapLearnedTells(learned, tellsBefore, tellsAfter);
      if (remapped.length === learned.length && remapped.every((index, at) => index === learned[at])) {
        return undefined;
      }
      return { ...state, lis: { ...state.lis, [li]: { ...state.lis[li]!, tellsLearned: remapped } } };
    });
  }
  // #2646: his alternate form's item follows the bible. An edit syncs it every time, and queues or repaints its sprite
  // when the edit enabled or changed it, which alone reveals a spoilered form; the story's own change syncs a form's
  // item every time too, so a save cut short between the two writes is finished by the next one (S/story/growth.ts
  // applies its record again), and never paints or reveals it.
  const altChanged = JSON.stringify(altBefore ?? null) !== JSON.stringify(unit.bible?.alternateForm ?? null);
  if (edit) {
    await syncAlternateFormItem(deps, runId, li, unit.bible?.alternateForm, {
      revealed: altChanged,
      paint: true,
      debugMode: edit.debugMode,
      review: edit.review,
    });
  } else if (altChanged || unit.bible?.alternateForm) {
    await syncAlternateFormItem(deps, runId, li, unit.bible?.alternateForm, { revealed: false, paint: false });
  }
  return unit;
}
