// Otome Hearth: bible growth (#2689): what a story arc changed in the cast, written into their bibles
// A bible is written at setup, and until this nothing but the player's own edit ever changed one, so nobody grew. When
// an arc has ended and the player picks the next (S/story/chapters.ts startArc), ONE call on the Planning connection
// reads the world, the arc that ended, every love interest's bible, every friend's (#3229), the protagonist's when they
// have one, and the story memory, and answers for each of them whether the arc changed them and which bible fields it
// rewrote, each whole (S/prompts.ts bibleGrowthMessages). The Engine persona is never touched.
// The reply is checked as an edit is (growthChanges): the fields merged over the bible stored, then the editor routes'
// own schema and checks, and for a love interest what the state holds on to by id (his secrets' ids and stages, his
// bond reveals' ranks). #3227: `web` is merged tie by tie, so the ties a reply leaves out stay, and so is a friend's
// `onLis`, view by view. A friend's `arcana` always stays: their own tarot card is given once by it
// (S/story/friend-rewards.ts), so another would give a second. A change that does not pass gets generateJson's one
// repair turn, naming the character. The story never waits on a bible, though: a change that still does not pass after
// that turn leaves the character as they are, and so does one for a bible that does not pass its own checks as stored
// (an older story's), with no repair turn. A cast whose bibles do not fit the Planning connection at all is not asked
// about, since asking again changes nothing.
// What is saved, in this order: the record `${R}:growth:<arc>` (S/schemas/growth.ts) with every changed field as it was
// and as it is now, not yet applied; then each bible, through the editor routes' own write (S/setup/bible.ts saveBible,
// S/setup/friend-bible.ts saveFriendBible, S/setup/player-bible.ts savePlayerBible) onto the document as it stands
// then, and onto nothing for someone who is neither a love interest nor a friend any more; then the record as applied.
// So a tap that failed after the call (the arc's plan, a Cancel, a restart) never pays for the call twice: the next one
// finds the record and at most finishes applying it. A field goes onto a bible only while it still reads as the call
// read it, so one the player edited meanwhile keeps their words, and under the Heat the story has by then (dueFields).
// Nothing here paints: portraits stay as they are, and a changed alternate form's item keeps its picture and its
// spoiler.
// ponytail: a field can change or be added, never taken away, so an alternate form the arc ended stays in the bible.
// Taking one away removes its Wardrobe item and its painted picture, which nothing here may do unasked; the upgrade
// path is a removal the reply names and the record carries, once the arc is meant to do that.
// The player is told nothing: Your cast reads the units, so it shows the bibles as they are now.
import { isDeepStrictEqual } from "node:util";
import type { ForgeMemoryContext } from "@forge-kit/story-memory-fit.mjs";
import { z, type ZodError, type ZodType } from "zod";
import { isRecord } from "@helper-kit/readers";
import type { Bible } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen } from "../../../../../client/src/features/otome-forge/shared/content.js";
import type { ItemArtDeps } from "../art/outfits.js";
import { generateJson } from "../generation.js";
import { OtomeForgeError } from "../http.js";
import { growthId, runDocTarget, unitId, worldId } from "../ids.js";
import { GROWTH_PROTAGONIST, bibleGrowthMessages, type BibleGrowthInput } from "../prompts.js";
import { normalizeGrowth, type GrowthChange, type GrowthRecord } from "../schemas/growth.js";
import { PLAYER_BIBLE_KEYS, PlayerBibleSchema } from "../schemas/player.js";
import {
  BIBLE_KEYS,
  BibleSchema,
  FRIEND_BIBLE_KEYS,
  FriendBibleSchema,
  intimacyAfter,
  normalizeUnit,
} from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import { checkBible, saveBible } from "../setup/bible.js";
import { ageChangeProblem, saveFriendBible, withCast } from "../setup/friend-bible.js";
import { checkPlayerBible, savePlayerBible } from "../setup/player-bible.js";
import { BIBLE_GROWTH_TOKENS, type ArcDeps } from "./arc.js";

export type GrowthDeps = ArcDeps & ItemArtDeps;

type Fields = Record<string, unknown>;
export interface GrowthReply {
  characters: Fields[];
}

/** The reply's shape alone; who it names and what it rewrites are growthChanges's to check. */
const GrowthReplySchema: ZodType<GrowthReply> = z.object({ characters: z.array(z.record(z.string(), z.unknown())) });

const issuesOf = (error: ZodError) =>
  error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");

/** `id`'s entry: unchanged, or the top-level fields that differ between the bible stored and the one checked. */
function changeOf(id: string, was: object, now: object): GrowthChange {
  const current = was as Fields;
  const next = now as Fields;
  const keys = Object.keys(next).filter((key) => !isDeepStrictEqual(current[key], next[key]));
  if (!keys.length) return { id, changed: false };
  return {
    id,
    changed: true,
    before: Object.fromEntries(keys.map((key) => [key, current[key] ?? null])),
    after: Object.fromEntries(keys.map((key) => [key, next[key]])),
  };
}

const secretsOf = (bible: Bible) => bible.secrets.map((secret) => `${secret.id} at ${secret.revealAt.stage}`).sort();
const bondRanksOf = (bible: Bible) => bible.bond?.map((entry) => entry.level).sort((a, b) => a - b) ?? null;

/**
 * What the reply changes: one entry for each character the call was given (the love interests in cast order, her
 * friends, then the protagonist), or the first rule it breaks (the repair turn's text). An entry for anyone else is
 * ignored. Someone with no entry, with `changed` false, or with no fields in `bible`, is unchanged, and so is someone
 * whose checked bible is the one they have, and a field given as null is one not given. With `lenient` (the reply to the
 * repair turn) nothing is refused: a change that does not pass leaves that character unchanged, and `skipped` hears why.
 * So does one for a bible that does not pass as stored.
 */
export function growthChanges(
  reply: GrowthReply,
  { world, units, friends = [], player }: Pick<BibleGrowthInput, "world" | "units" | "friends" | "player">,
  { lenient = false, skipped }: { lenient?: boolean; skipped?: (why: string) => void } = {},
): GrowthChange[] | string {
  const open = intimacyOpen(world.content);
  /** `id`'s entry, or why its change is refused. `check` is the bible as it would be saved, or what is wrong with it. */
  const entryOf = <T extends object>(
    id: string,
    who: string,
    current: T,
    keys: readonly string[],
    check: (bible: unknown) => T | string,
  ): GrowthChange | string => {
    const row = reply.characters.find((entry) => entry.id === id);
    // A field given as null is not a change: no bible field is ever null, and none can be taken away here (the header).
    const fields =
      row && row.changed !== false && isRecord(row.bible)
        ? Object.fromEntries(Object.entries(row.bible).filter(([, value]) => value !== null))
        : {};
    if (!Object.keys(fields).length) return { id, changed: false };
    const unknown = Object.keys(fields).find((key) => !keys.includes(key));
    const next =
      unknown === undefined ? check({ ...current, ...fields }) : `"${unknown}" is not a field of their bible`;
    if (typeof next !== "string") return changeOf(id, current, next);
    if (!lenient && typeof check(current) !== "string") return `${who}: ${next}`;
    skipped?.(`${who}: ${next}`);
    return { id, changed: false };
  };
  const changes: GrowthChange[] = [];
  for (const unit of units) {
    const current = unit.bible;
    if (!current) continue;
    const others = units.filter((other) => other.id !== unit.id);
    const entry = entryOf(unit.id, `${unit.name} (id ${unit.id})`, current, BIBLE_KEYS, (bible) => {
      // As POST /runs/:run/lis/:li/bible checks an edit: the schema, then checkBible with the others of the cast.
      const parsed = BibleSchema.safeParse(bible);
      if (!parsed.success) return issuesOf(parsed.error);
      const reviewed = checkBible(parsed.data, { others, intimacy: open });
      if (typeof reviewed === "string") return reviewed;
      // #3227: a change to one tie often comes alone, so the ties the reply left out stay.
      const checked = { ...reviewed, web: { ...current.web, ...reviewed.web } };
      // As an edit that carries no intimacy block (an SFW story's, or one with nothing left in it): his stays.
      const next = intimacyAfter(checked, current.intimacy);
      // The state holds on to these by id: the secrets she has learned and each route chapter's reveals (`revealed`,
      // S/state/stages.ts passGate), and the bond rank each reveal belongs to (S/story/bond.ts), which is only ever
      // written whole (S/bond.ts fillBondReveals). The mask tells she has learned follow the change (saveBible).
      if (!isDeepStrictEqual(secretsOf(next), secretsOf(current))) {
        return "secrets must keep the same ids, each with the same revealAt.stage; only their truth and tells may change";
      }
      if (!isDeepStrictEqual(bondRanksOf(next), bondRanksOf(current))) {
        return "bond must keep the same levels; only each truth may change";
      }
      return next;
    });
    if (typeof entry === "string") return entry;
    changes.push(entry);
  }
  for (const { unit } of friends) {
    const current = unit.friend;
    if (!current) continue;
    const entry = entryOf(unit.id, `${unit.name} (id ${unit.id})`, current, FRIEND_BIBLE_KEYS, (bible) => {
      // As POST /runs/:run/friends/:li/bible checks an edit, with their card kept whatever the reply says of it.
      const parsed = FriendBibleSchema.safeParse({ ...(bible as Fields), arcana: current.arcana });
      if (!parsed.success) return issuesOf(parsed.error);
      const problem = ageChangeProblem(current.age, parsed.data);
      if (problem) return problem;
      const checked = withCast(parsed.data, units);
      return { ...checked, onLis: { ...current.onLis, ...checked.onLis } };
    });
    if (typeof entry === "string") return entry;
    changes.push(entry);
  }
  if (player.bible) {
    const current = player.bible;
    const who = `${player.name || "The protagonist"} (id ${GROWTH_PROTAGONIST})`;
    const entry = entryOf(GROWTH_PROTAGONIST, who, current, PLAYER_BIBLE_KEYS, (bible) => {
      // As POST /runs/:run/player/bible/edit checks an edit.
      const parsed = PlayerBibleSchema.safeParse(bible);
      if (!parsed.success) return issuesOf(parsed.error);
      const checked = checkPlayerBible(parsed.data, { intimacy: open });
      if (typeof checked === "string") return checked;
      return intimacyAfter(checked, current.intimacy);
    });
    if (typeof entry === "string") return entry;
    changes.push(entry);
  }
  return changes;
}

/** The identity line of the look among a change's fields, if the look is one of them. */
const identityOf = (fields: Fields = {}) => (fields.look as { identityLine?: string } | undefined)?.identityLine;

/** A stored value as its JSON reads, so one that has been through the record compares with one that has not. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null));

/**
 * What of a recorded change goes onto the bible as it stands now. A field goes on only while it still reads as the
 * call read it (`before`): one the player has edited since keeps their words, and one written already (a record being
 * applied again) is left alone. Where the story is SFW by now (`open` false), the intimacy block stays as stored.
 */
export function dueFields(current: object, { before = {}, after = {} }: GrowthChange, open: boolean): Fields {
  return Object.fromEntries(
    Object.entries(after).filter(
      ([key]) => (open || key !== "intimacy") && isDeepStrictEqual(plain((current as Fields)[key]), plain(before[key])),
    ),
  );
}

/**
 * What the arc that ended (`input.arc`) changed in the cast, written into their bibles once: the call, its record, the
 * bibles (see the header). The caller reads the run again afterwards. No call when the arc's record is there already,
 * or when nobody has a bible; an unapplied record is applied, and an applied one skipped.
 * `memory` is the context `input.memory` is the text of (recallText), so the generation core may fit it.
 */
export async function growBibles(
  deps: GrowthDeps,
  runId: string,
  input: BibleGrowthInput,
  { debugMode, signal, memory }: { debugMode: boolean; signal?: AbortSignal; memory?: ForgeMemoryContext },
): Promise<void> {
  const target = runDocTarget("growth", growthId(runId, input.arc.number));
  let record = await deps.store.readDoc(target.id, normalizeGrowth);
  if (record?.applied) return;
  if (!record) {
    if (!input.units.some((unit) => unit.bible) && !input.friends?.length && !input.player.bible) return;
    const skipped = (why: string) =>
      deps.runtime.logger.warn("[otome-forge] bible growth, arc %d: left as they are: %s", input.arc.number, why);
    // A change that does not pass is refused on the first reply, for the repair turn; that turn's own reply is taken as
    // far as it goes, whatever the first one failed on (a reply that was not JSON never reaches `normalize`).
    const reply = await generateJson(deps, {
      runId,
      job: "structured",
      label: `bible-growth/${input.arc.number}`,
      messages: bibleGrowthMessages(input),
      ...(memory ? { memory } : {}),
      schema: GrowthReplySchema,
      normalize: (value, repair) => {
        const changes = growthChanges(value, input, { lenient: repair });
        return typeof changes === "string" ? changes : value;
      },
      maxTokens: BIBLE_GROWTH_TOKENS,
      debugMode,
      lane: "foreground",
      signal,
    }).catch((error: unknown) => {
      // Bibles too long for the connection's window fail the same way on every tap, so the story goes on without.
      if (error instanceof OtomeForgeError && error.code === "capacity") return null;
      throw error;
    });
    signal?.throwIfAborted();
    if (!reply) {
      skipped("the cast's bibles do not fit the Planning connection");
      return;
    }
    const written: GrowthRecord = {
      arc: input.arc.number,
      at: new Date().toISOString(),
      applied: false,
      characters: (growthChanges(reply.value, input, { lenient: true, skipped }) as GrowthChange[]).map((change) => {
        const unit = [...input.units, ...(input.friends ?? []).map((friend) => friend.unit)].find(
          ({ id }) => id === change.id,
        );
        return unit && identityOf(change.before) !== identityOf(change.after)
          ? { ...change, appearance: unit.identityLine }
          : change;
      }),
    };
    record = (await deps.store.mutateDoc(target, normalizeGrowth, (current) => current ?? written)) ?? written;
  }
  // Each change goes onto the bible as it stands now, never the one the call read, and under the Heat the story has
  // now: the player may have edited a bible or lowered the Heat while the call ran, or since a tap that got no further
  // than the record (dueFields).
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld);
  const open = !!world && intimacyOpen(world.content);
  for (const change of record.characters) {
    if (!change.changed || !change.after) continue;
    const write = <T extends object>(current: T): T => ({ ...current, ...dueFields(current, change, open) });
    if (change.id === GROWTH_PROTAGONIST) {
      await savePlayerBible(deps.store, runId, write, { edited: false });
      continue;
    }
    // Who they are by now decides how; someone who is neither a friend nor a love interest any more is skipped.
    const unit = await deps.store.readDoc(unitId(runId, change.id), normalizeUnit);
    if (unit?.friend) await saveFriendBible(deps.store, runId, change.id, write, change.appearance);
    else if (unit?.bible) await saveBible(deps, runId, change.id, write, undefined, change.appearance);
  }
  await deps.store.updateDoc(target, normalizeGrowth, (current) => (current ? { ...current, applied: true } : current));
}
