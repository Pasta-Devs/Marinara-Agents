// Otome Hearth: a friend's bible (`unit.friend`, #2458): its checks, and its one write
// Written as they join (S/story/friends.ts addFriend), edited by the player in Your cast (S/routes/friends.ts), and
// changed by the story when an arc ends (S/story/growth.ts). FriendBibleSchema (S/schemas/unit.ts) checks the shape.
import type { LiId, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  friendAgeFits,
  isChildAge,
  type FriendBible,
} from "../../../../../client/src/features/otome-forge/shared/friends.js";
import { notFound } from "../http.js";
import { runDocTarget, unitId } from "../ids.js";
import { normalizeUnit } from "../schemas/unit.js";
import type { OtomeStore } from "../store.js";

/**
 * #3150: why `bible` cannot be this person's ("" when it can): not the age the player gave, an adult made of someone the
 * story drew as a child, or a child with the Lovers.
 */
export function friendAgeProblem(
  bible: Pick<FriendBible, "age" | "arcana">,
  { age, child = false }: { age?: number; child?: boolean } = {},
): string {
  if (age !== undefined && bible.age !== age) return `age must be ${age}`;
  if (!isChildAge(bible.age))
    return child ? "they are a child in this story: age must be their true age, under 18" : "";
  return bible.arcana === "lovers" ? "arcana cannot be lovers for someone under 18: choose another card" : "";
}

/** Keeps only the love interests the bible may speak of: their stance is keyed by id. */
export function withCast(bible: FriendBible, lis: ReadonlyArray<Pick<Unit, "id">>): FriendBible {
  const ids = new Set(lis.map((li) => li.id));
  return { ...bible, onLis: Object.fromEntries(Object.entries(bible.onLis).filter(([id]) => ids.has(id))) };
}

/** #3150: why a bible whose age is `from` cannot take `bible`'s ("" when it can): a child stays one, and so does an adult. */
export const ageChangeProblem = (from: number, bible: Pick<FriendBible, "age">): string =>
  friendAgeFits(from, bible.age)
    ? ""
    : isChildAge(from)
      ? "A child friend's age stays under 18."
      : "This friend's age stays 18 or older.";

/**
 * Saves the bible `write` makes of the one a friend has. Their look lives on the unit too (the next paint reads it
 * there): a line the change touched steers it, and one left as it was keeps what the unit has (a look she met them in,
 * an appearance edited in Your cast). `appearance` is the unit's identity line that the story's own change was written
 * from: one the player has set since stays. The unit as saved; 404 when there is no such friend.
 */
export async function saveFriendBible(
  store: Pick<OtomeStore, "updateDoc">,
  runId: string,
  id: LiId,
  write: (current: FriendBible) => FriendBible,
  appearance?: string,
): Promise<Unit> {
  const unit = await store.updateDoc(runDocTarget("unit", unitId(runId, id)), normalizeUnit, (current) => {
    if (!current.friend) throw notFound("friend");
    const friend = write(current.friend);
    const { identityLine, outfitLine } = current.friend.look;
    return {
      ...current,
      friend,
      identityLine:
        friend.look.identityLine === identityLine || (appearance !== undefined && current.identityLine !== appearance)
          ? current.identityLine
          : friend.look.identityLine,
      outfitLine: friend.look.outfitLine === outfitLine ? current.outfitLine : friend.look.outfitLine,
    };
  });
  if (!unit?.friend) throw notFound("friend");
  return unit;
}
