// Otome Hearth: an item's own chapter `story-<itemId>`: a Memory's Character Story, a Moment, or
// a look's first-wear beat
// Written on the item's first open (S/items/open.ts), against the canon of that day, and then read like any chapter:
// the beat engine writes each node with P6 and its Character Story framing (P22; P23 for a single node), the
// reader plays it, and each beat read to its end pays its Starlight (S/state/rewards.ts: a story chapter pays only for
// its beats). It has no gate and moves no stage.
// - memory5: P21 plans 3–5 nodes and the voiced line the Memory's card plays (one structured call).
// - moment4: one node from the Moment's premise, with no planning call.
// - his-look5: one node, the first time he wears the look, with no planning call.
// - her-look5: the same for the protagonist's 5★ look, with the love interest whose look it is a couple set with (the
//   item's `li`, the wearer of the his-look5 it names), who sees it first.
// - #2583, a costume bought in the Shop (S/items/costume.ts): a his-look5 or a her-look5 as above, written on the
//   purchase once its look is; the protagonist's own is seen first by the love interest picked for it (its `li`), and
//   is no couple set.
// - #2128, a figurine bought in the Shop: one node, `story-figurine-<li>` (SH/shop.ts figurineSceneKey), written on
//   the purchase with no planning call and no banner item behind it: the love interest finds out about the figurine.
// - #2153, a birthday celebrated from Remind Me: one node, `story-birthday-<li>-<year>` (SH/birthdays.ts), built the
//   same way (S/home/birthday.ts): his birthday, how late it is, and the Shop gift given, if any.
// - #2542, time spent with him at her home: one node, `story-home-<li>-<n>` (SH/hearth.ts homeSceneKey), built the
//   same way (S/hearth/hearth.ts startVisit): what she asked for (Relax, Talk, Get close) and the room as it is
//   decorated.
// Every node holds only its love interest: the chapter is his own (kind "story", `li`), so its canon reaches only his
// own prompts and scenes he is in (S/story/canon.ts), like a route chapter. Writing it is idempotent: planning runs
// in the run's foreground queue, which reads the chapter again first, so two opens plan once, and the item's `story`
// (and `voicedLine`, which the chapter keeps) are filled from the chapter that was saved, by any later open too.
// #2615: P21 chooses the earlier chapters closest in meaning (long-term recall, S/story/canon.ts), by the item's title
// and premise, him, and how the previous chapter ended, among those every scene of it may know (shared, or his own),
// and saves them (`recalled`) for its scenes. A Moment or a first-wear scene, written with no planning call, chooses
// them in its first scene (S/story/beats.ts); a figurine, birthday, clear-the-air or home scene chooses none. #2676:
// once P21 names its places, one the story has been to chooses them again, and that
// list is saved when it differs (S/story/canon.ts recallAtPlaces).
import type {
  Chapter,
  ChapterNode,
  LiId,
  RunState,
  Unit,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import {
  birthdaySceneKey,
  playerBirthdaySceneKey,
} from "../../../../../client/src/features/otome-forge/shared/birthdays.js";
import { sexHandoff } from "../../../../../client/src/features/otome-forge/shared/content.js";
import { clearAirSceneKey } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import { homeSceneKey, type HearthMood } from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import {
  GIFT_PROMPT_NAMES,
  figurineSceneKey,
  type GiftId,
} from "../../../../../client/src/features/otome-forge/shared/shop.js";
import { NOTICED_WORDS_MAX } from "../../../../../client/src/features/otome-forge/shared/wardrobe.js";
import type { Item } from "../../../../../client/src/features/otome-forge/shared/wish.js";
import { updateIfChanged } from "../art/paint.js";
import { generateJson, readOrGenerate } from "../generation.js";
import { notFound } from "../http.js";
import { chapterId, itemId, itemStoryKey, runDocTarget } from "../ids.js";
import { readRun } from "../schemas/state.js";
import { normalizeChapter } from "../schemas/story.js";
import { normalizeItem } from "../schemas/wish.js";
import { recallAtPlaces, recallText, type RecallTextOptions } from "../story/canon.js";
import {
  clean,
  planBoundaries,
  planLedger,
  planNodes,
  planTags,
  promisedSceneProblem,
  type ChapterDeps,
  type PlannedChapter,
} from "../story/chapters.js";
import { clearAirText, storyPlanMessages } from "../prompts.js";
import {
  STORY_NODES_MAX,
  STORY_NODES_MIN,
  STORY_PLAN_TOKENS,
  StoryPlanSchema,
  checkLine,
  type StoryPlanReply,
} from "./replies.js";

/** The item kinds whose first open writes a chapter. */
export const STORY_KINDS: ReadonlySet<Item["kind"]> = new Set(["memory5", "moment4", "his-look5", "her-look5"]);

export interface StoryPlanContext {
  units: ReadonlyArray<Pick<Unit, "id" | "name">>;
  state: RunState;
  world: Parameters<typeof planTags>[1];
  li: LiId;
  key: string;
  /** #2728: whether the player selected a separate writer for these scenes at plan time (sexHandoff). */
  sex?: boolean;
  /** Present only for a Memory promising an explicit scene under the current Heat. */
  premiseLimits?: readonly string[];
}

/**
 * A side story's nodes and tags (a Memory's Character Story, or an extra story: S/items/prestige.ts), or the first rule
 * they break: 3–5 nodes of beats or moments, every one holding him alone (another love interest named in a node is
 * left out), no key image (a Memory has its own) and nothing resolved in passing, and tags without a Line. Both
 * kinds of narration marks follow planNodes.
 */
export function sideStoryNodes(
  reply: Pick<StoryPlanReply, "nodes" | "tags">,
  context: Pick<StoryPlanContext, "units" | "state" | "world" | "li" | "sex">,
): { nodes: ChapterNode[]; tags: string[] } | string {
  const { li } = context;
  if (reply.nodes.length < STORY_NODES_MIN || reply.nodes.length > STORY_NODES_MAX) {
    return `the story needs ${STORY_NODES_MIN} to ${STORY_NODES_MAX} nodes, not ${reply.nodes.length}`;
  }
  if (reply.nodes.some((node) => node.kind === "confrontation")) return "a Character Story has no confrontation node";
  if (reply.nodes.some((node) => node.kind === "closer")) return "a Character Story has no closer node";
  const nodes: ChapterNode[] = planNodes(reply, context).map(({ i, kind, moment, guide, place, sex, intimate }) => ({
    i,
    kind,
    ...(moment ? { moment } : {}),
    guide,
    cast: [li],
    ...(place ? { place } : {}),
    ...(sex ? { sex } : {}),
    ...(intimate ? { intimate } : {}),
  }));
  if (nodes.some((node) => !node.guide)) return "every node needs a guide";
  const tags = planTags(reply, context.world);
  return typeof tags === "string" ? tags : { nodes, tags };
}

/**
 * P21's reply as a Character Story, or the first rule it breaks: the side story's nodes and tags (sideStoryNodes), the
 * ledger's rows about him alone, and a voiced line of at most 20 words.
 */
export function normalizeStoryPlan(
  reply: StoryPlanReply,
  context: StoryPlanContext,
): (Omit<PlannedChapter, "foil"> & { voicedLine: string }) | string {
  const { li } = context;
  const side = sideStoryNodes(reply, context);
  if (typeof side === "string") return side;
  const { nodes, tags } = side;
  if (context.premiseLimits) {
    const problem = promisedSceneProblem(
      nodes.some((node) => node.sex || node.intimate),
      reply.limited,
      context.premiseLimits,
    );
    if (problem) return problem;
    // The Memory has its own cover. A handoff to another writer must not request another image.
    for (const node of nodes) if (node.sex) node.cg = false;
  }
  // Number 0: a side story is never a main chapter, so no misunderstanding falls due in it.
  const ledger = planLedger(reply, { ...context, number: 0 }, new Set([li]), {
    main: false,
    idPrefix: `c-${context.key}`,
    knows: [li],
  });
  if (typeof ledger === "string") return ledger;
  const line = checkLine(reply.voicedLine, NOTICED_WORDS_MAX);
  if (typeof line === "string") return `voicedLine: ${line}`;
  // Only his rows are kept: a ledger row of a `story-` chapter is read as private to the love interest it names
  // (S/prompts.ts knownTo), so a row about anyone else would carry his private story into their plans.
  const own = {
    relationship: ledger.relationship.filter((row) => row.li === li),
    conflict: ledger.conflict.filter((row) => row.li === li),
    offscreen: [],
  };
  return {
    title: clean(reply.title, 200),
    tags,
    summary: clean(reply.summary, 1200),
    nodes,
    ledger: own,
    voicedLine: line.text,
  };
}

/** One node holding him alone, for an item with no planning call. */
const singleNode = (li: LiId, guide: string): ChapterNode[] => [{ i: 0, kind: "beat", guide, cast: [li] }];

/**
 * The one-node chapter a Moment or a first-wear beat is, built from the item with no model call. `coupleLook`: for a
 * her-look5, the name of his look it is a couple set with (none when that look cannot be read).
 */
export function singleStoryChapter(
  item: Item,
  unit: Pick<Unit, "id" | "name">,
  at: string,
  world: Parameters<typeof sexHandoff>[0],
  coupleLook?: string,
): Chapter | null {
  const { name } = unit;
  const premise = item.premise?.trim() || item.title;
  // In this scene her look replaces whatever she wears now. He keeps his: the reader pins no look for a her-look5
  // (S/routes/art.ts), and his half of the set may not be won.
  const couple = coupleLook
    ? ` It is a couple set with ${name}'s look "${coupleLook}"; ${name} wears what "How ${name} looks now" says.`
    : "";
  const guide =
    item.kind === "moment4"
      ? `A MOMENT between ${name} and the protagonist: ${premise} One complete scene, with its own small turn.`
      : item.kind === "his-look5" && item.look
        ? `${name} wears a new look for the first time: "${item.look.name}" (${item.look.outfitLine}). The protagonist sees ${name} in it: one short scene of how ${name} carries it, why ${name} wore it now, and what it changes between them for a moment.`
        : item.kind === "her-look5" && item.look
          ? `The protagonist wears a new look for the first time, in place of what they wear now: "${item.look.name}" (${item.look.outfitLine}).${couple} ${name} sees the protagonist in it: one short scene of how the protagonist came to have it, how the protagonist carries it, and what it changes between them for a moment.`
          : "";
  if (!guide) return null;
  const nodes = singleNode(unit.id, guide);
  if (item.kind === "moment4" && item.sex === true && world.content.heat === "explicit") {
    if (sexHandoff(world)) {
      nodes[0]!.sex = true;
      nodes[0]!.cg = false;
    } else nodes[0]!.intimate = true;
  }
  return {
    key: itemStoryKey(item.id),
    kind: "story",
    li: unit.id,
    lead: unit.id,
    title: item.title,
    tags: [],
    summary: item.kind === "moment4" ? (item.premise?.trim() ?? "") : "",
    nodes,
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "",
  };
}

/**
 * #2128: the one-node scene a figurine bought in the Shop unlocks, built with no model call: funny and cute, the love
 * interest finding out the protagonist bought a figurine of them. Its title is English, as its guide is: the story's own,
 * for prompts and memory. The player reads it in their language (C/screens/reader/ReaderControls.tsx chapterTitle).
 */
export function figurineStoryChapter(unit: Pick<Unit, "id" | "name">, at: string): Chapter {
  const { name } = unit;
  const guide = `A FIGURINE SCENE between ${name} and the protagonist: ${name} finds out the protagonist bought a small collectible figurine of ${name} (a chibi ${name} on a round display base, in ${name}'s own look) and reacts in character. Make it funny and cute: how ${name} takes being made into a figurine, what ${name} thinks of the likeness, and where it ends up at home. One complete scene, with its own small turn.`;
  return {
    key: figurineSceneKey(unit.id),
    kind: "story",
    li: unit.id,
    lead: unit.id,
    title: `${name} in Miniature`,
    tags: [],
    summary: "",
    nodes: singleNode(unit.id, guide),
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "",
  };
}

/** Saves a love interest's figurine scene, unless it is saved already (the first save wins); returns its key. */
export async function ensureFigurineStory(
  deps: Pick<ChapterDeps, "store">,
  runId: string,
  unit: Pick<Unit, "id" | "name">,
): Promise<string> {
  const chapter = figurineStoryChapter(unit, new Date().toISOString());
  await deps.store.mutateDoc(
    runDocTarget("chapter", chapterId(runId, chapter.key)),
    normalizeChapter,
    (current) => current ?? chapter,
  );
  return chapter.key;
}

/**
 * #2153: the one-node scene a birthday celebrated from Remind Me opens, built with no model call: his birthday (or how
 * many days ago it was), and its special moment, the gift given (or none). Its title is English, as its guide is, and
 * the player reads it in their language (C/screens/reader/ReaderControls.tsx chapterTitle). `gift` stays on the
 * chapter, so its affection is paid when the scene is read to its end (S/state/rewards.ts).
 */
export function birthdayStoryChapter(
  unit: Pick<Unit, "id" | "name">,
  { year, daysLate, gift }: { year: number; daysLate: number; gift?: GiftId },
  at: string,
): Chapter {
  const { name } = unit;
  const day = daysLate
    ? `${name}'s birthday was ${daysLate} ${daysLate === 1 ? "day" : "days"} ago, and the protagonist celebrates it late; ${name} takes that as ${name} would.`
    : `today is ${name}'s birthday.`;
  const given = gift
    ? `THE GIFT: the protagonist gives ${name} ${GIFT_PROMPT_NAMES[gift]}. Write it as the scene's special moment: ${name}'s reaction in their own voice and a real exchange of dialogue between them.${gift === "aphrodisiac" ? " It is an aphrodisiac, and it works: desire builds between them from here, as far as the content contract allows." : ""}`
    : `The protagonist brings no gift; remembering the day is the gift, and ${name} reacts to that in character.`;
  const guide = `A BIRTHDAY SCENE between ${name} and the protagonist: ${day} The protagonist marks the day with ${name}: how ${name} feels about birthdays, in character, and what the day becomes between them. ${given} One complete scene, with its own small turn.`;
  return birthdayChapter(unit.id, birthdaySceneKey(unit.id, year), `${name}'s Birthday`, guide, at, gift);
}

/** The chosen lead celebrates the protagonist. The guide needs neither a date nor an age. */
export function playerBirthdayStoryChapter(unit: Pick<Unit, "id" | "name">, year: number, at: string): Chapter {
  const { name } = unit;
  const guide = `Today is the protagonist's birthday. Write one complete scene in which ${name} wishes the protagonist a happy birthday in their own voice. Show a small surprise ${name} has planned around something specific they know about the protagonist or a moment the two of them shared. Let the protagonist respond and give the two of them time together. Stay true to how close they are now. Leave the date and age unstated.`;
  return birthdayChapter(unit.id, playerBirthdaySceneKey(year), "Your Birthday", guide, at);
}

function birthdayChapter(li: LiId, key: string, title: string, guide: string, at: string, gift?: GiftId): Chapter {
  return {
    key,
    kind: "story",
    li,
    lead: li,
    title,
    tags: [],
    summary: "",
    nodes: singleNode(li, guide),
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "",
    ...(gift ? { gift } : {}),
  };
}

/** #2542: what a home scene is, by what she asked for (SH/hearth.ts HEARTH_MOODS). */
const HOME_SCENES: Record<HearthMood, (name: string) => string> = {
  relax: (name) =>
    `AT HOME between ${name} and the protagonist: ${name} is at the protagonist's home, and they spend an unhurried while there together, doing whatever the two of them would. One complete scene, with its own small turn.`,
  talk: (name) =>
    `AT HOME between ${name} and the protagonist: ${name} is at the protagonist's home, and they talk: something on one of their minds comes up and is said. One complete scene, with its own small turn.`,
  close: (name) =>
    `AT HOME between ${name} and the protagonist: ${name} is at the protagonist's home, and they get close: an intimate scene between them, as far as the content contract allows. One complete scene, with its own small turn.`,
};

/**
 * #2542: the one-node scene spending time with him at her home opens (S/hearth/hearth.ts startVisit), built with no
 * model call: what she asked for, and the room from what is placed (`home`: the wallpaper's name and each furniture
 * piece's). Its title is English, as its guide is, and the player reads it in their language
 * (C/screens/reader/ReaderControls.tsx chapterTitle). `home.mood` stays on the chapter, which the client names it by.
 */
export function homeStoryChapter(
  unit: Pick<Unit, "id" | "name">,
  mood: HearthMood,
  n: number,
  home: { wallpaper: string; furniture: readonly string[] },
  at: string,
): Chapter {
  const { name } = unit;
  const room = [home.wallpaper, home.furniture.join(", ")].filter(Boolean).join("; ");
  const guide = `${HOME_SCENES[mood](name)} THE HOME: ${room}.`;
  return {
    key: homeSceneKey(unit.id, n),
    kind: "story",
    li: unit.id,
    lead: unit.id,
    title: `At Home with ${name}`,
    tags: [],
    summary: "",
    nodes: singleNode(unit.id, guide),
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "",
    home: { mood },
  };
}

/**
 * #2303: the one-node scene accepting his invitation to clear the air opens (S/phone/upset.ts), built with no model
 * call: they meet somewhere he chooses, as the evening he asked her out on. Its title is English, as its guide is, and
 * the player reads it in their language (C/screens/reader/ReaderControls.tsx chapterTitle).
 */
export function clearAirStoryChapter(unit: Pick<Unit, "id" | "name">, n: number, at: string): Chapter {
  const { name } = unit;
  const guide = `CLEARING THE AIR between ${name} and the protagonist: ${clearAirText(name)} They meet somewhere ${name} chooses, somewhere that says something true about ${name}. What hurt is said plainly, and what ${name} does about it is ${name}'s own; how it lands is up to the protagonist. One complete scene, with its own small turn.`;
  return {
    key: clearAirSceneKey(unit.id, n),
    kind: "story",
    li: unit.id,
    lead: unit.id,
    title: `Clearing the Air with ${name}`,
    tags: [],
    summary: "",
    nodes: singleNode(unit.id, guide),
    ledger: { relationship: [], conflict: [], offscreen: [] },
    plannedAt: at,
    connectionId: "",
  };
}

/** The his-look5 of `li` a her-look5 is a couple set with, or null when it is not stored as one. */
async function readPair(deps: ChapterDeps, runId: string, id: string, li: LiId): Promise<Item | null> {
  const pair = await deps.store.readDoc(itemId(runId, id), normalizeItem);
  return pair?.kind === "his-look5" && pair.li === li ? pair : null;
}

/** Saves the chapter (one another request saved first wins), then names it on the item with its voiced line. */
async function saveStory(deps: ChapterDeps, runId: string, item: string, chapter: Chapter): Promise<Chapter> {
  const saved =
    (await deps.store.mutateDoc(
      runDocTarget("chapter", chapterId(runId, chapter.key)),
      normalizeChapter,
      (current) => current ?? chapter,
    )) ?? chapter;
  await linkStory(deps, runId, item, saved.key, saved.voicedLine);
  return saved;
}

/** The item names its chapter, and a voiced line, once each: a later call changes nothing it already holds. */
async function linkStory(deps: ChapterDeps, runId: string, item: string, key: string, voicedLine?: string) {
  await updateIfChanged(deps.store, runDocTarget("item", itemId(runId, item)), normalizeItem, (current) => {
    const story = current.story ?? { key };
    const line = current.voicedLine ?? voicedLine;
    if (current.story && current.voicedLine === line) return undefined;
    return { ...current, story, ...(line ? { voicedLine: line } : {}) };
  });
}

/**
 * The item's own chapter, written now if it has none: P21 for a Memory, one node for a Moment or a first-wear beat.
 * Null for an item with no story (a Snapshot, a 4★ look, an item with no love interest). May fail as any
 * plan does (503 `no-connection`, 422 `declined`, 502 `bad-format`); nothing is saved then, and the next open tries
 * again.
 */
export async function ensureItemStory(
  deps: ChapterDeps,
  runId: string,
  item: Item,
  { debugMode, signal }: { debugMode: boolean; signal?: AbortSignal },
): Promise<Chapter | null> {
  if (!STORY_KINDS.has(item.kind) || !item.li) return null;
  const li = item.li;
  const key = itemStoryKey(item.id);
  const read = () => deps.store.readDoc(chapterId(runId, key), normalizeChapter);
  const stored = await read();
  if (stored) {
    // An open that saved the chapter but stopped before the item was linked: this one links it, line and all.
    await linkStory(deps, runId, item.id, key, stored.voicedLine);
    return stored;
  }
  const run = await readRun(deps.store, runId);
  if (!run) throw notFound("Otome Hearth story");
  const unit = run.units.find((candidate) => candidate.id === li && candidate.bible);
  if (!unit) throw notFound("love interest");
  if (item.kind !== "memory5") {
    // A her-look5's scene names his look it is a couple set with (SH/wish.ts `coupleWith`), when it can be read.
    const pair = item.kind === "her-look5" && item.coupleWith ? await readPair(deps, runId, item.coupleWith, li) : null;
    const chapter = singleStoryChapter(item, unit, new Date().toISOString(), run.world, pair?.look?.name);
    return chapter ? saveStory(deps, runId, item.id, chapter) : null;
  }
  return readOrGenerate(runId, read, async () => {
    signal?.throwIfAborted();
    // Read again in the queue: the state the story is written against is the one of this moment.
    const now = (await readRun(deps.store, runId)) ?? run;
    const recallOptions: RecallTextOptions = {
      job: "narration",
      cast: [li],
      // #2643: continues his own character chapters (his previous Character Story or route/repair chapter in full,
      // his own last Character Story if different, and his earlier character chapters prioritized in recall).
      continues: { story: li },
      lastStory: true,
      query: { plan: item.premise ?? item.title, speakers: [unit.name] },
      // #2615, long-term recall (S/story/canon.ts): the earlier chapters this story is about, among those every scene of
      // it may know (shared, or his own), saved below for its scenes.
      recallFor: { li },
      chooseBy: [item.title, item.premise ?? "", unit.name],
      signal,
      debugMode,
    };
    const memory = await recallText(deps, runId, recallOptions);
    const context: StoryPlanContext = {
      units: now.units,
      state: now.state,
      world: now.world,
      li,
      key,
      sex: sexHandoff(now.world),
      ...(item.sex === true && now.world.content.heat === "explicit"
        ? { premiseLimits: planBoundaries(now.world, now.player, [unit], memory.text) }
        : {}),
    };
    const { value, connectionId } = await generateJson(deps, {
      runId,
      job: "narration",
      label: `story-plan/${key}`,
      messages: storyPlanMessages({
        world: now.world,
        player: now.player,
        unit,
        state: now.state,
        item,
        memory: memory.text,
      }),
      memory,
      schema: StoryPlanSchema,
      normalize: (reply) => {
        const plan = normalizeStoryPlan(reply, context);
        return typeof plan === "string" ? plan : reply;
      },
      maxTokens: STORY_PLAN_TOKENS,
      debugMode,
      lane: "foreground",
      signal,
    });
    signal?.throwIfAborted();
    const plan = normalizeStoryPlan(value, context) as Exclude<ReturnType<typeof normalizeStoryPlan>, string>;
    // #2676: its scenes recall by its places too (S/story/canon.ts recallAtPlaces).
    const placed = await recallAtPlaces(
      deps,
      runId,
      recallOptions,
      memory,
      plan.nodes.map((node) => node.place),
    );
    return saveStory(deps, runId, item.id, {
      key,
      kind: "story",
      li,
      lead: li,
      ...plan,
      // The banner's title is the one the player already knows.
      title: item.title || plan.title,
      plannedAt: new Date().toISOString(),
      connectionId,
      ...(placed.recalled ? { recalled: placed.recalled, recallPieces: placed.recallPieces } : {}),
    });
  });
}
