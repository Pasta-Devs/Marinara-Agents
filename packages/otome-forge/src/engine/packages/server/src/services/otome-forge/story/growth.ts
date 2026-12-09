// ──────────────────────────────────────────────
// Otome Hearth: bible growth (#2689): what a story arc changed in the cast, written into their bibles
// ──────────────────────────────────────────────
// A bible is written at setup, and until this nothing but the player's own edit ever changed one, so nobody grew. When
// an arc has ended and the player picks the next (S/story/chapters.ts startArc), ONE call on the Planning connection
// reads the world, the arc that ended, every love interest's bible, the protagonist's when they have one, and the story
// memory, and answers for each of them whether the arc changed them and which bible fields it rewrote, each whole
// (S/prompts.ts bibleGrowthMessages). Her friends are not asked about, and the Engine persona is never touched.
// The reply is checked as an edit is (growthChanges): the fields merged over the bible stored, then the editor routes'
// own schema and checks, and for a love interest what the state holds on to by id (his secrets' ids and stages, his
// bond reveals' ranks). A change that does not pass gets generateJson's one repair turn, naming the character. The story
// never waits on a bible, though: a change that still does not pass after that turn leaves the character as they are,
// and so does one for a bible that does not pass its own checks as stored (an older story's), with no repair turn. A
// cast whose bibles do not fit the Planning connection at all is not asked about, since asking again changes nothing.
// What is saved, in this order: the record `${R}:growth:<arc>` (S/schemas/growth.ts) with every changed field as it was
// and as it is now, not yet applied; then each bible, through the editor routes' own write (S/setup/bible.ts saveBible,
// S/setup/player-bible.ts savePlayerBible) onto the document as it stands then; then the record as applied. So a tap
// that failed after the call (the arc's plan, a Cancel, a restart) never pays for the call twice: the next one finds
// the record and at most finishes applying it. Nothing here paints: portraits stay as they are, and a changed alternate
// form's item keeps its picture and its spoiler.
// The player is told nothing: Your cast reads the units, so it shows the bibles as they are now.
import { isDeepStrictEqual } from "node:util";
import type { ForgeMemoryContext } from "@forge-kit/story-memory-fit.mjs";
import { z, type ZodError, type ZodType } from "zod";
import type { Bible } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen } from "../../../../../client/src/features/otome-forge/shared/content.js";
import type { ItemArtDeps } from "../art/outfits.js";
import { generateJson } from "../generation.js";
import { OtomeForgeError } from "../http.js";
import { growthId, runDocTarget } from "../ids.js";
import { GROWTH_PROTAGONIST, bibleGrowthMessages, type BibleGrowthInput } from "../prompts.js";
import { isRecord } from "../schemas/common.js";
import { normalizeGrowth, type GrowthChange, type GrowthRecord } from "../schemas/growth.js";
import { PLAYER_BIBLE_KEYS, PlayerBibleSchema } from "../schemas/player.js";
import { BIBLE_KEYS, BibleSchema } from "../schemas/unit.js";
import { checkBible, saveBible } from "../setup/bible.js";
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
 * What the reply changes: one entry for each character the call was given (the love interests in cast order, then the
 * protagonist), or the first rule it breaks (the repair turn's text). An entry for anyone else is ignored. Someone with
 * no entry, with `changed` false, or with no fields in `bible`, is unchanged, and so is someone whose checked bible is
 * the one they have. With `lenient` (the reply to the repair turn) nothing is refused: a change that does not pass
 * leaves that character unchanged, and `skipped` hears why. So does one for a bible that does not pass as stored.
 */
export function growthChanges(
  reply: GrowthReply,
  { world, units, player }: Pick<BibleGrowthInput, "world" | "units" | "player">,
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
    const fields = row && row.changed !== false && isRecord(row.bible) ? row.bible : {};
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
      const checked = checkBible(parsed.data, { others, intimacy: open });
      if (typeof checked === "string") return checked;
      // As an edit that carries no intimacy block (an SFW story's, or one with nothing left in it): his stays.
      const next = checked.intimacy || !current.intimacy ? checked : { ...checked, intimacy: current.intimacy };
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
  if (player.bible) {
    const current = player.bible;
    const who = `${player.name || "The protagonist"} (id ${GROWTH_PROTAGONIST})`;
    const entry = entryOf(GROWTH_PROTAGONIST, who, current, PLAYER_BIBLE_KEYS, (bible) => {
      // As POST /runs/:run/player/bible/edit checks an edit.
      const parsed = PlayerBibleSchema.safeParse(bible);
      if (!parsed.success) return issuesOf(parsed.error);
      const checked = checkPlayerBible(parsed.data, { intimacy: open });
      if (typeof checked === "string") return checked;
      return checked.intimacy || !current.intimacy ? checked : { ...checked, intimacy: current.intimacy };
    });
    if (typeof entry === "string") return entry;
    changes.push(entry);
  }
  return changes;
}

/**
 * What the arc that ended (`input.arc`) changed in the cast, written into their bibles once: the call, its record, the
 * bibles (see the header). True when a bible was written now, so the caller reads the run again. No call when the arc's
 * record is there already, or when nobody has a bible; an unapplied record is applied, and an applied one skipped.
 * `memory` is the context `input.memory` is the text of (recallText), so the generation core may fit it.
 */
export async function growBibles(
  deps: GrowthDeps,
  runId: string,
  input: BibleGrowthInput,
  { debugMode, signal, memory }: { debugMode: boolean; signal?: AbortSignal; memory?: ForgeMemoryContext },
): Promise<boolean> {
  const target = runDocTarget("growth", growthId(runId, input.arc.number));
  let record = await deps.store.readDoc(target.id, normalizeGrowth);
  if (record?.applied) return false;
  if (!record) {
    if (!input.units.some((unit) => unit.bible) && !input.player.bible) return false;
    const skipped = (why: string) =>
      deps.runtime.logger.warn("[otome-forge] bible growth, arc %d: left as they are: %s", input.arc.number, why);
    // A change that does not pass is refused once, for the repair turn; that turn's reply is taken as far as it goes.
    let refused = false;
    const reply = await generateJson(deps, {
      runId,
      job: "structured",
      label: `bible-growth/${input.arc.number}`,
      messages: bibleGrowthMessages(input),
      ...(memory ? { memory } : {}),
      schema: GrowthReplySchema,
      normalize: (value) => {
        const changes = growthChanges(value, input, { lenient: refused });
        refused = true;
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
      return false;
    }
    const written: GrowthRecord = {
      arc: input.arc.number,
      at: new Date().toISOString(),
      applied: false,
      characters: growthChanges(reply.value, input, { lenient: true, skipped }) as GrowthChange[],
    };
    record = (await deps.store.mutateDoc(target, normalizeGrowth, (current) => current ?? written)) ?? written;
  }
  // Each change goes onto the bible as it stands now, never the one the call read: an edit saved meanwhile keeps every
  // field the arc did not change.
  let grown = false;
  for (const { id, changed, after } of record.characters) {
    if (!changed || !after) continue;
    grown = true;
    if (id === GROWTH_PROTAGONIST) {
      await savePlayerBible(deps.store, runId, (current) => ({ ...current, ...after }), { edited: false });
    } else {
      await saveBible(deps, runId, id, (current) => ({ ...current, ...after }));
    }
  }
  await deps.store.updateDoc(target, normalizeGrowth, (current) => (current ? { ...current, applied: true } : current));
  return grown;
}
