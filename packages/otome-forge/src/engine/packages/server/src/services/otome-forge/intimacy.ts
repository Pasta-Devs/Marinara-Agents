// Otome Hearth: love interests' intimacy preferences (#1936)
// An NSFW-only part of a love interest's bible: what they are into and what draws them. It sets no limits of its own:
// the player's content settings (Heat, Darkness, Lines & Veils and the consent toggles) decide what a scene may hold.
//   - only a story with NSFW Heat (Fade or Explicit, behind the 18+ confirmation: intimacyOpen) writes or reads it;
//     an SFW story never asks for it, and its prompts never carry it;
//   - a new bible is written with it (S/prompts.ts bibleMessages); an older bible gains its tastes only through the
//     Cast's explicit "Add intimacy preferences" (POST /runs/:run/lis/:li/intimacy), which writes this block alone and
//     keeps every other field, the story and its progress as they are;
//   - #3222: how each of them is when intimate (`whenIntimate`), the protagonist too, is part of the block. A story
//     whose bibles do not say it yet gains it by itself, in one call, before its next scene is written
//     (fillWhenIntimate); one the player emptied stays empty;
//   - scenes, dates and banner stories see it beside the love interest's scene card, to bring in when a scene turns
//     intimate and it fits, not in every scene (#1936).
import { z, type ZodType } from "zod";
import type { BibleIntimacy, Unit } from "../../../../client/src/features/otome-forge/shared/api-types.js";
import { intimacyOpen } from "../../../../client/src/features/otome-forge/shared/content.js";
import { generateJson, readOrGenerate, type GenerationDeps } from "./generation.js";
import { runNotFound, liNotFound, conflict } from "./http.js";
import { playerId, runDocTarget, unitId } from "./ids.js";
import { normalizePlayer } from "./schemas/player.js";
import { readRun, type RunDocuments } from "./schemas/state.js";
import { WHEN_INTIMATE_MAX, hasTastes, normalizeIntimacy, normalizeUnit } from "./schemas/unit.js";
import { castOf } from "./setup/cast.js";
import type { OtomeStore } from "./store.js";
import { GROWTH_PROTAGONIST, intimacyMessages, whenIntimateMessages } from "./prompts.js";

const IntimacyReplySchema: ZodType<{ intimacy: BibleIntimacy }> = z.object({
  intimacy: z.object({
    preferences: z.array(z.string()),
    attractions: z.array(z.string()),
    whenIntimate: z.string().max(WHEN_INTIMATE_MAX).optional(),
  }),
});

export interface IntimacyDeps extends GenerationDeps {
  runtime: GenerationDeps["runtime"] & Parameters<typeof castOf>[0];
  store: OtomeStore;
}

/**
 * Writes a love interest's missing tastes (1 call on the Planning connection) and keeps the rest of the bible. A block
 * that lists them already is returned as it is, with no call. 409 `conflict` for an SFW story or a bible not written yet.
 */
export async function fillIntimacy(
  deps: IntimacyDeps,
  runId: string,
  li: string,
  { debugMode, signal }: { debugMode: boolean; signal?: AbortSignal },
): Promise<BibleIntimacy> {
  const read = async () => {
    const written = (await deps.store.readDoc(unitId(runId, li), normalizeUnit))?.bible?.intimacy;
    return written && hasTastes(written) ? written : null;
  };
  return readOrGenerate(runId, read, async () => {
    signal?.throwIfAborted();
    const run = await readRun(deps.store, runId);
    if (!run) throw runNotFound();
    if (!intimacyOpen(run.world.content)) {
      throw conflict("Intimacy preferences are for adult NSFW stories only.");
    }
    const unit = run.units.find((candidate) => candidate.id === li);
    if (!unit) throw liNotFound();
    if (!unit.bible) throw conflict(`${unit.name}'s bible is not written yet.`);
    const [cast] = await castOf(deps.runtime, [unit]);
    const { value } = await generateJson(deps, {
      runId,
      job: "structured",
      label: `bible-intimacy/${li}`,
      messages: intimacyMessages({ world: run.world, player: run.player, cast: cast! }),
      schema: IntimacyReplySchema,
      normalize: (reply) => {
        const intimacy = normalizeIntimacy(reply.intimacy, { reply: true });
        if (typeof intimacy === "string") return intimacy;
        return hasTastes(intimacy) ? { intimacy } : "intimacy needs at least one preference or attraction";
      },
      maxTokens: 1500,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const intimacy = value.intimacy;
    // Only what is missing is written: an edit or another fill that landed meanwhile wins, and nothing else changes.
    const saved = await deps.store.updateDoc(runDocTarget("unit", unitId(runId, li)), normalizeUnit, (current) => {
      if (!current.bible || hasTastes(current.bible.intimacy)) return current;
      const whenIntimate = current.bible.intimacy?.whenIntimate ?? intimacy.whenIntimate;
      return {
        ...current,
        bible: { ...current.bible, intimacy: { ...intimacy, ...(whenIntimate === undefined ? {} : { whenIntimate }) } },
      };
    });
    if (!saved) throw liNotFound();
    return saved.bible?.intimacy ?? intimacy;
  });
}

/** The reply's shape alone; who it must name is fillWhenIntimate's to check. */
const WhenIntimateReplySchema: ZodType<{ characters: Array<{ id: string; whenIntimate: string }> }> = z.object({
  characters: z.array(z.object({ id: z.string(), whenIntimate: z.string() })),
});

/** The chapter each story last asked in: a call that failed is not made again before every scene of it. */
const askedIn = new Map<string, string>();

const unsaid = (bible: { intimacy?: BibleIntimacy } | null | undefined) =>
  !!bible && bible.intimacy?.whenIntimate === undefined;

/** The bible with how they are when intimate, unless it says so by now (an edit, another fill). */
const withWhenIntimate = <T extends { intimacy?: BibleIntimacy }>(bible: T, whenIntimate: string): T =>
  unsaid(bible) ? { ...bible, intimacy: { preferences: [], attractions: [], ...bible.intimacy, whenIntimate } } : bible;

/**
 * #3222: an NSFW story whose bibles do not say how someone is when intimate gains it before its next scene is written:
 * one call on the Planning connection for everyone it is missing for, the protagonist too. It runs inside the scene's
 * own write, and the scene never waits on it twice: a call that fails is logged, and asked again in the next chapter.
 * True when a bible changed, so the caller reads the story again.
 */
export async function fillWhenIntimate(
  deps: GenerationDeps & { store: OtomeStore },
  runId: string,
  run: Pick<RunDocuments, "world" | "units" | "player">,
  chapter: string,
  { debugMode, signal }: { debugMode: boolean; signal?: AbortSignal },
): Promise<boolean> {
  if (!intimacyOpen(run.world.content) || askedIn.get(runId) === chapter) return false;
  const units = run.units.filter((unit: Unit) => unsaid(unit.bible));
  const player = unsaid(run.player.bible) ? run.player : undefined;
  const people = [
    ...units.map(({ id, name }) => ({ id, name })),
    ...(player ? [{ id: GROWTH_PROTAGONIST, name: player.name || "The protagonist" }] : []),
  ];
  if (!people.length) return false;
  askedIn.set(runId, chapter);
  let changed = false;
  try {
    const { value } = await generateJson(deps, {
      runId,
      job: "structured",
      label: "when-intimate",
      messages: whenIntimateMessages({ world: run.world, units, ...(player ? { player } : {}) }),
      schema: WhenIntimateReplySchema,
      normalize: (reply, repair) => {
        const characters = people.flatMap(({ id }) => {
          const whenIntimate = reply.characters.find((entry) => entry.id === id)?.whenIntimate.trim();
          return whenIntimate && whenIntimate.length <= WHEN_INTIMATE_MAX ? [{ id, whenIntimate }] : [];
        });
        const missing = people.filter(({ id }) => !characters.some((entry) => entry.id === id));
        // The repair turn's reply is taken as far as it goes: whoever it leaves out is asked for in the next chapter.
        if (!missing.length || (repair && characters.length)) return { characters };
        return `characters needs an entry with a whenIntimate of at most ${WHEN_INTIMATE_MAX} characters for ${missing.map(({ id, name }) => `${name} (id ${id})`).join(", ")}`;
      },
      maxTokens: 4000,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    for (const { id, whenIntimate } of value.characters) {
      if (id === GROWTH_PROTAGONIST) {
        await deps.store.updateDoc(runDocTarget("player", playerId(runId)), normalizePlayer, (current) =>
          current.bible ? { ...current, bible: withWhenIntimate(current.bible, whenIntimate) } : current,
        );
      } else {
        await deps.store.updateDoc(runDocTarget("unit", unitId(runId, id)), normalizeUnit, (current) =>
          current.bible ? { ...current, bible: withWhenIntimate(current.bible, whenIntimate) } : current,
        );
      }
      changed = true;
    }
    return true;
  } catch (error) {
    if (signal?.aborted) {
      askedIn.delete(runId);
      throw error;
    }
    deps.runtime.logger.warn(
      "[otome-forge] how the cast are when intimate could not be written, so the scene goes on without: %s",
      error instanceof Error ? error.message : String(error),
    );
    return changed;
  }
}
