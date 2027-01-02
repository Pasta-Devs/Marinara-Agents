// Otome Hearth: what the cast's bibles and the story's records still miss (#3227)
// Before a main chapter is planned (S/story/chapters.ts planNextChapter), the Planning connection writes, each in a call
// of its own and only when something is missing:
//   - the ties (fillTies): each love interest's tie to another that their bible lacks (`web`), and each friend's view of
//     a love interest that theirs lacks (`onLis`): someone who joined later is in nobody's bible but their own until then;
//   - the family (readFamily), once per story begun before chapter summaries recorded them: the weddings and children of
//     the story so far, from its memory (`familyRead`). A chapter's own summary records every later one
//     (S/memory/memory.ts). It reads every love interest's dates and Messages too, which the ties must not: one's private
//     history would end up in another's bible.
// Only what is missing is written: a tie, a view, a wedding or a child that is there already stays. The chapter never
// waits on either twice: one that fails is logged, and what is still missing is asked for before the next chapter, as it
// is when the story's memory could not be read whole (StoryContext `unread`), since these are written once. It runs
// inside that plan's own task, so no arc's bible growth (S/story/growth.ts) writes the same bibles meanwhile, and a
// newcomer whose arc could not be planned is out of the cast by then.
import { z, type ZodType } from "zod";
import type { Bible, LiId, Unit } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { FRIEND_STANCES, type FriendBible } from "../../../../../client/src/features/otome-forge/shared/friends.js";
import { generateJson } from "../generation.js";
import { mainChapterKey, runDocTarget, stateId, unitId } from "../ids.js";
import { keepChild, keepFirst } from "../memory/firsts.js";
import { catchUpMessages, type CatchUpInput } from "../prompts.js";
import { text, validItems } from "../schemas/common.js";
import { normalizeState, type RunDocuments } from "../schemas/state.js";
import { normalizeUnit } from "../schemas/unit.js";
import type { OtomeStore } from "../store.js";
import { recallText, type RecallDeps, type StoryContext } from "./canon.js";

const CATCH_UP_TOKENS = 8000;

type Tie = { of: LiId; to: LiId } & Pick<Bible["web"][LiId], "history" | "stance" | "debt">;
type View = { of: LiId; on: LiId } & FriendBible["onLis"][LiId];
/** Something that happened with a love interest, and the number of the main chapter it happened in, 0 when unknown. */
type Happened = { li: LiId; line: string; chapter?: unknown };

const id = z.string().min(1).max(80);
const filled = (max?: number) => text(max).refine((value) => !!value.trim());
const TieSchema: ZodType<Tie> = z.object({ of: id, to: id, history: filled(), stance: filled(200), debt: text() });
const ViewSchema: ZodType<View> = z.object({ of: id, on: id, stance: z.enum(FRIEND_STANCES), why: filled() });
const WeddingSchema: ZodType<Happened> = z.object({ li: id, line: filled(), chapter: z.unknown() });
const ChildSchema: ZodType<Happened & { name: string }> = z.object({
  li: id,
  name: filled(),
  line: text(),
  chapter: z.unknown(),
});

interface CatchUpReply {
  ties?: unknown[];
  views?: unknown[];
  weddings?: unknown[];
  children?: unknown[];
}
/** The reply's shape alone; what each row must hold is read row by row, so a broken one never costs the others. */
const CatchUpReplySchema: ZodType<CatchUpReply> = z.object({
  ties: z.array(z.unknown()).optional(),
  views: z.array(z.unknown()).optional(),
  weddings: z.array(z.unknown()).optional(),
  children: z.array(z.unknown()).optional(),
});

/** The ties and views the cast's bibles lack; a love interest or friend without a bible has none to add to. */
export function missingTies(run: Pick<RunDocuments, "units" | "friends" | "state">) {
  const units = Object.keys(run.state.lis).flatMap((li) => run.units.filter((unit) => unit.id === li && unit.bible));
  const friends = (run.friends ?? []).filter((unit) => unit.friend);
  return {
    units,
    ties: units.flatMap((of) =>
      units.filter((to) => to.id !== of.id && !of.bible!.web[to.id]).map((to) => ({ of, to })),
    ),
    views: friends.flatMap((of) => units.filter((on) => !of.friend!.onLis[on.id]).map((on) => ({ of, on }))),
  };
}

type CatchUpDeps = RecallDeps & Parameters<typeof generateJson>[0] & { store: OtomeStore };
interface CatchUpOptions {
  debugMode: boolean;
  signal?: AbortSignal;
}

/**
 * Writes what is missing (see the header) before the next main chapter is planned. True when something was written, so
 * the caller reads the story again.
 */
export async function catchUp(
  deps: CatchUpDeps,
  runId: string,
  run: RunDocuments,
  options: CatchUpOptions,
): Promise<boolean> {
  let wrote = false;
  for (const step of [fillTies, readFamily]) {
    try {
      if (await step(deps, runId, run, options)) wrote = true;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      deps.runtime.logger.warn(
        "[otome-forge] what the cast's bibles miss could not be written, so the chapter goes on without: %s",
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  return wrote;
}

/** One call for `input`, whose repair turn adds to the first reply: what both leave out is asked for next time. */
async function ask(
  deps: CatchUpDeps,
  runId: string,
  run: RunDocuments,
  input: Omit<CatchUpInput, "world" | "player" | "memory">,
  memory: StoryContext,
  missing: (reply: CatchUpReply) => string[],
  { debugMode, signal }: CatchUpOptions,
): Promise<CatchUpReply> {
  let first: CatchUpReply = {};
  const both = (reply: CatchUpReply): CatchUpReply =>
    Object.fromEntries(
      (["ties", "views", "weddings", "children"] as const).flatMap((part) =>
        first[part] || reply[part] ? [[part, [...(first[part] ?? []), ...(reply[part] ?? [])]]] : [],
      ),
    );
  const { value } = await generateJson(deps, {
    runId,
    job: "structured",
    label: "catch-up",
    messages: catchUpMessages({ world: run.world, player: run.player, ...input, memory: memory.text }),
    memory,
    schema: CatchUpReplySchema,
    normalize: (reply, repair) => {
      if (repair) return both(reply);
      const left = missing(reply);
      if (!left.length) return reply;
      first = reply;
      return `these are missing: ${left.join("; ")}`;
    },
    maxTokens: CATCH_UP_TOKENS,
    debugMode,
    lane: "foreground",
    signal,
  });
  signal?.throwIfAborted();
  return value;
}

/** The ties and friends' views the bibles lack (see the header). */
async function fillTies(deps: CatchUpDeps, runId: string, run: RunDocuments, options: CatchUpOptions) {
  const { units, ties, views } = missingTies(run);
  if (!ties.length && !views.length) return false;
  const memory = await recallText(deps, runId, {
    job: "structured",
    cast: [],
    continues: "main",
    query: { plan: run.player.goal ?? "", speakers: units.map((unit) => unit.name) },
    ...options,
  });
  if (memory.unread) return false;
  const tiesOf = (reply: CatchUpReply) =>
    validItems(TieSchema, reply.ties).filter((row) => ties.some(({ of, to }) => of.id === row.of && to.id === row.to));
  const viewsOf = (reply: CatchUpReply) =>
    validItems(ViewSchema, reply.views).filter((row) =>
      views.some(({ of, on }) => of.id === row.of && on.id === row.on),
    );
  const named = (unit: Unit) => `${unit.name} (id ${unit.id})`;
  const friends = [...new Set(views.map(({ of }) => of))];
  const value = await ask(
    deps,
    runId,
    run,
    { units, friends, ties, views, family: false },
    memory,
    (reply) => {
      const [gotTies, gotViews] = [tiesOf(reply), viewsOf(reply)];
      return [
        ...ties
          .filter(({ of, to }) => !gotTies.some((row) => row.of === of.id && row.to === to.id))
          .map(({ of, to }) => `the tie of ${named(of)} to ${named(to)}, with a history and a stance of at most 200`),
        ...views
          .filter(({ of, on }) => !gotViews.some((row) => row.of === of.id && row.on === on.id))
          .map(({ of, on }) => `the view of ${named(of)} on ${named(on)}, with one of the four stances and a why`),
      ];
    },
    options,
  );
  const newTies = tiesOf(value);
  for (const of of new Set(newTies.map((row) => row.of))) {
    await deps.store.updateDoc(runDocTarget("unit", unitId(runId, of)), normalizeUnit, (current) => {
      if (!current.bible) return current;
      const web = Object.fromEntries(
        newTies.filter((row) => row.of === of).map(({ to, history, stance, debt }) => [to, { history, stance, debt }]),
      );
      return { ...current, bible: { ...current.bible, web: { ...web, ...current.bible.web } } };
    });
  }
  const newViews = viewsOf(value);
  for (const of of new Set(newViews.map((row) => row.of))) {
    await deps.store.updateDoc(runDocTarget("unit", unitId(runId, of)), normalizeUnit, (current) => {
      if (!current.friend) return current;
      const onLis = Object.fromEntries(
        newViews.filter((row) => row.of === of).map(({ on, stance, why }) => [on, { stance, why }]),
      );
      return { ...current, friend: { ...current.friend, onLis: { ...onLis, ...current.friend.onLis } } };
    });
  }
  return newTies.length > 0 || newViews.length > 0;
}

/** The weddings and children of a story begun before its summaries recorded them (see the header). */
async function readFamily(deps: CatchUpDeps, runId: string, run: RunDocuments, options: CatchUpOptions) {
  const { units } = missingTies(run);
  if (run.state.familyRead || !units.length || !Object.values(run.state.chapters).some((entry) => entry.completed)) {
    return false;
  }
  // ponytail: of the dates and Messages only as many as the memory size holds, the newest and the Messages closest to
  // the query, so a wedding on a very old date that nothing later mentions is missed. The upgrade path is asking about
  // the older ones in calls of their own.
  const memory = await recallText(deps, runId, {
    job: "structured",
    cast: units.map((unit) => unit.id),
    continues: "main",
    query: {
      plan: "A wedding, a marriage, a husband or a wife. A child of theirs, born or adopted.",
      speakers: [run.player.name, ...units.map((unit) => unit.name)],
    },
    ...options,
  });
  if (memory.unread) return false;
  const value = await ask(
    deps,
    runId,
    run,
    { units, friends: [], ties: [], views: [], family: true },
    memory,
    (reply) => [
      ...(reply.weddings ? [] : ["weddings, [] when there is none"]),
      ...(reply.children ? [] : ["children, [] when there is none"]),
    ],
    options,
  );
  const nameOf = (li: LiId) => units.find((unit) => unit.id === li)?.name ?? "";
  const weddings = validItems(WeddingSchema, value.weddings).filter((row) => nameOf(row.li));
  const children = validItems(ChildSchema, value.children).filter((row) => nameOf(row.li));
  let wrote = false;
  await deps.store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => {
    // Dated by the chapter it happened in; with none named it is kept without a date, never under a wrong one.
    const at = ({ chapter }: Happened) =>
      (typeof chapter === "number" && state.chapters[mainChapterKey(chapter)]?.completed) || null;
    const who = (li: LiId) => ({ id: li, name: nameOf(li) });
    let next = state;
    for (const row of weddings) next = keepFirst(next, who(row.li), "wedding", row.line, at(row));
    for (const row of children) next = keepChild(next, who(row.li), row, at(row));
    // Read for good only once both were answered.
    if (value.weddings && value.children) next = { ...next, familyRead: true };
    wrote = next !== state;
    return next;
  });
  return wrote;
}
