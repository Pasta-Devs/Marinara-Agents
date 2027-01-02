// Otome Hearth: first-play canon. What a beat says once its choices are made, the chapter so far, the story reader that
// hands completed chapters to the kit's memory (S/memory/sources.ts) and to Who said what? (#2041,
// S/minigames/who-said-what.ts), and the story before a prompt (recallText)
// A beat's canon is the kit's forgeCanonicalSegments: the mainline with each first-play pick's marker, selection and
// branch spliced in, and nothing while a big choice waits. A beat the player eased off is cut at that segment and ends
// on EASE_OFF_MARKER, so every later prompt continues from the aftermath without depicting it. Replays never change
// canon: picks are written once (S/story/beats.ts).
// A Confrontation's canon is its opening, then each round played: his lines, the stance taken with what she said
// or did, and his answer; then the ending. It is unsettled (null) until the ending, as a beat is while its big choice
// waits, so nothing is written after it before it ends. Eased off, it keeps what was played and closes on the marker.
//
// Memory sources are completed chapters only (the kit's "completed, first-canon snapshots"):
//   main, route, repair      → kind "chapter": the story's own storylines, each summarized into the story's timeline
//   date, story              → kind "character-story": a love interest's date, or a Memory's Character Story,
//                              Moment or first-wear scene (GF's bond chapter), each summarized: a date is recalled by
//                              its summary as a small memory of his (#2066, S/memory/memory.ts), never in the
//                              timeline; a Character Story joins the timeline
//   an extra story (#2025)   → none: it is imagined together for fun, never canon
//   his side (#2155)         → kind "chapter", his own (audience [li], no cameos): a scene beside the chapter it follows that the protagonist never saw
//                              from his point of view, summarized into the timeline when it is read, titled as that
//                              chapter's other side, whose thoughts are his alone
// Every chapter but a main one has audience [its love interest's id]: as recent canon, as a recall and in full it
// reaches only a prompt for his own reader or a scene he is in (mayKnow), but for the last Character Story in the
// storyline chapters' prompts (`lastStory`, below). Another love interest knows his route or repair chapter only
// through the timeline (such a chapter was once a `chat`, out of the overview, so long routes lost their
// history), where its summary opens by saying whose it is and that it is private (titleOf,
// S/prompts.ts CHAPTER_SUMMARY_WORDING), and the knowledge boundary keeps him from claiming he was there. Audience entries are plain LI ids, so recall's `cast` and `reader` are LI ids too. Care data is
// never a source. The group chat's sessions add "group" to their members, and its prompt reads as reader "group" (#2154,
// S/phone/group.ts): shared canon and its own sessions only.
//
// recallText gives every story prompt (P5, P6, P10, P11, P12, P12c, the date, Character Story, extra story and banner
// plans) and the chat reply (P17, as its love interest's own reader) the story before it, built from what exists and
// the same whatever state the memory is in (ready, pending, stale, a failed summary, never written, a recall that
// fails), as the kit's memory context (forgeMemoryContext), which the generation core fits to the connection
// (S/generation.ts):
// - the previous chapter in full (GF's "# Previous chapter in full"): the last completed chapter of the storyline the
//   prompt continues (`continues`): the main story's for its plans and its scenes; a love interest's own route and
//   repair chapters for his plans and their scenes (the main story's while he has none); and otherwise the newest
//   main, route or repair chapter the prompt may know. Only what was played: each first-play pick with its branch,
//   never an option not taken (forgeCanonicalSegments, confrontationCanon);
// - the story's timeline as saved (#2066, S/memory/timeline.ts savedStory: the summaries of the chapters folded so far,
//   a condensed head and the newest after it, in story order), without the previous chapter's own entry, which goes in
//   full;
// - long-term recall (S/memory/recall-index.ts): between the timeline's condensed head and its newest entries
//   ("# Canon to date, continued"), earlier chapters by their original summaries ("# Chapter 3 in detail"),
//   in story order: only chapters the head condensed, so none the prompt has otherwise (an entry, the previous chapter
//   or his side of it, the last Character Story), and with `cached` only those every call of its chapter may know,
//   otherwise those this one may (mayKnow); #2304: a main chapter's Lead's own route and repair chapters too, titled
//   private (`recallLed`), with public events across leads. The plan chooses by
//   meaning (`chooseBy`: its arc's purpose,
//   lead and cast, the player's thoughts, and here how the previous chapter ended) and saves them on the chapter, and
//   each of its scenes sends exactly those, in that order (`recalled`), so the cached story context stays the same.
//   #2615: so does the plan of a date, a route or repair chapter, a Character Story (a
//   bond story and an extra story too), a friend's story and the epilogue, from its own inputs, among what every scene
//   of its chapter may know: a route or repair chapter's (`cached`) as a Lead's (#2304, `recallLed`), his own Character
//   Stories too, and the others', which are not `cached`, only what is shared or its own love interest's or friend's
//   (`recallFor`), the epilogue's only what is shared, so a date or a Character Story never recalls another love
//   interest's private chapter. A Moment or a first-wear scene has no plan
//   call: its first scene chooses them, and saves them for any scene that writes it again (S/story/beats.ts). No
//   index, no embedding model, no vectors within the wait every choice by meaning has (queryDeadline) or none similar
//   enough: none, and the context is as it was without them. #2571, #2615:
//   they have their own room, a tenth of the memory size (SH/memory.ts memoryBudget's
//   `recall`), beside the story so far's 65% (`summaries`, where the timeline is condensed): when the plan chooses
//   them, as many as are close enough (no count: RECALLED_MAX only bounds a saved list, and the room is always less),
//   each goes in, closest first, only while the story so far as that prompt sends it, with the ones kept, stays within
//   that tenth past its own part, or past where it stands when it is over that part already (owed the upkeep, or at
//   its floor). When a whole summary fails to fit, try its matching passage. The blocks every call of a storyline chapter gets
//   beside the timeline (`lastStory`: the last Character Story and, #2572, the home scenes it does not cover yet) are
//   part of the story so far, as the timeline is. #2614 (strict 65%): the story so far
//   as a storyline chapter's prompt sends it, those blocks and the timeline's tags with it (storyMeasure), is what the
//   upkeep keeps within its part and every prompt reads the timeline as owed by, so none sends more than that part.
//   #2676 (memory by place, tied to recall by meaning and within its room): a plan's
//   choice adds PLACE_RECALL_BONUS (S/memory/recall-index.ts) to an earlier chapter set at one of its chapter's planned
//   places (`places`), so one at the same place comes before one as close elsewhere, and one a little under the floor
//   comes back too. A chapter's places are the place keys its written beats saved, read only when the chapter plans a
//   place the story has been to (in world.places by placeKey, so by its saved key or its name), so a story with none
//   reads no beat. The places are known once the plan is written: each plan site then chooses again with them
//   (recallAtPlaces) and saves that list, and a main chapter that context, in place of the first, when one set there is
//   among them and the list differs. The plan itself read the first choice; only its scenes send the place-aware list.
//   A date's own place, known before its plan, and a Moment's or first-wear scene's nodes, which have no plan, go to
//   the first choice. The room and how it is filled are as above, so nothing more is sent. #3124: a hangout's picked
//   place goes to both choices, and in each the earlier stories and hangouts with the friends who come (`friends`) go
//   before anything close in meaning: the ones set there first, then each friend's newest in turn;
// - around the previous chapter, in story order, every other chapter the prompt may know that the timeline does not
//   cover: by its saved summary when it has one ("# Recent canon summary"), and in full only while it has none, being
//   summarized, its summary failed or never written ("# Canon in full"). A chapter that has a summary never goes in
//   full;
// - his side of the previous chapter (#2155: it is part of the chapter it follows), once read: right
//   after that chapter, in full, titled as private to him, in the storyline chapters' prompts (`lastStory`: the next
//   chapter built) whoever they are for, and in any other prompt only where it may be known (mayKnow: his own reader,
//   or a scene he is in; in a `cached` one, only when it is the chapter's own love interest's), so another love
//   interest's messages, Home, Tarot night, dates and stories never get his thoughts. Its timeline entry is left out
//   while it goes in full. Otherwise, and once older, it goes as any of his own chapters (by the timeline, or by summary
//   or in full while it does not cover them), named for its chapter.
//   ponytail: a side joins the timeline when it is read, not beside its chapter's entry (placing it there would fold the
//   timeline again from the start); its title names that chapter. The upgrade path is the kit inserting a late source
//   after its chapter's entry;
// - with `lastStory` (#2126: the storyline chapters' prompts, P5, P10, P11, and P6, P12 and P12c in a main, route or
//   repair chapter), the last Character Story (lastStoryOf), for every cast, in story order, under its own heading
//   ("# Last Character Story, by its summary" or "# Last Character Story in full", with lastStoryTitle): private
//   between the protagonist and its love interest (and anyone who appears in it), nobody else knowing what happened
//   in it. Without it, a chapter another love interest led lost the story until its summary was folded into the
//   timeline, and could contradict it. By its summary (the kit's one record of it, pieces joined), or in full while it
//   has none, as above; it goes in even when the timeline covers it, its entry left out of the timeline, or beside the
//   condensed head that holds it;
// - the hand-off (`handOff`): when that last Character Story is a bond story and the
//   newest thing that happened (no chapter but his side or a figurine, birthday or clear-the-air scene completed after
//   it) and its block went in, the main story's prompts get its title, so a main chapter's plan and first scene pick up
//   from how it ended, as chapter 1 picks up from the prologue (S/prompts.ts storyHandOff). A figurine, birthday or
//   clear-the-air scene is never the last Character Story (isFigurineOrBirthday). A Memory's story, a Moment or a
//   first-wear scene never hands off: it is a side story set between main chapters, in
//   the past, and its block says so (lastStoryTitle);
// - #2572, also with `lastStory`: every home scene (time with him at her home, the Hearth's Spend time) the timeline
//   does not cover yet, for every cast, in story order, by its summary or in full while it has none, under the usual
//   headings ("# Recent canon summary", "# Canon in full") with lastStoryTitle: private between the protagonist and
//   him, a side story the main story does not pick up from. Without it a chapter another love interest led was
//   planned without the scene until its summary was folded into the timeline, and kept that plan's story context for
//   all its scenes. It is no last Character Story and never hands off (isFigurineOrBirthday); once the timeline
//   covers it, it goes as his own chapter there. A story without home scenes prompts as before;
// - the recall pool (S/memory/memory.ts: the newest small memories this prompt may know, within the run's size for them
//   (25% of the memory size, 5k tokens at the default), each date the timeline covers by its summary among them,
//   and #2430's few older ones closest in meaning to its query), each under where it falls (below), after the
//   timeline or, when `cached`, as a context of its own that the prompt sends after its cached part. With `apart`
//   (P17 and the group chat's), those older ones are such a context (`recalls`) and the pool after the timeline is the
//   newest alone. A recall that fails is the same story context without it. #2615: with
//   `apart`, long-term recall's earlier chapters come back there too, chosen by the newest messages (`query`, under the
//   same wait for its vectors as those memories, queryDeadline), among those the head condensed that this reader may
//   know (the group chat's reader, only shared canon). Those memories and these chapters, every one close enough, are
//   ranked together by how close each is, and kept closest first while they fit the room of what is recalled by
//   meaning (a tenth of the memory size, as a plan's chapters have it, above; keptWhile), the memories in story order,
//   then the chapters under "# Chapter 3 in detail" in story order, in the same context after the cached part, so the
//   cached part stays the same through a conversation. The chapters give way first, at the floor. No index, no vectors
//   in time or none close enough: none, and the prompt is as before.
// Before the connection fit, memory/limit.ts caps all rendered parts together at the player's size,
// including the previous chapter, private notes and arc recaps. A saved context is capped again
// alongside the live pool, even when a smaller size is still waiting for timeline upkeep.
// When the prompt does not fit the connection, the recalls give way first; then, only while the reply would get less than its floor,
// the older storyline chapter summaries, oldest first, then the chapters in full, oldest first, then the previous
// chapter's earliest scenes. As in GF, the timeline, the previous chapter's last scene, the newest chapter summary and
// every date's and Character Story's summary always stay. Memory that lags (stale or pending) is queued to catch up in
// the background, and so is (#2614) ready memory whose story so far is past the run's memory size (S/memory/timeline.ts
// owedAt, measured by storyMeasure) while no upkeep waits or runs; a failed summary waits until Retry, or the upkeep that
// new canon (a finished chapter, phone session or Read Him set) queues, succeeds (after a connection change, say). The
// kit summarizes in story order and stops at the first failure, and folds nothing into the timeline until every
// chapter has its summary, so meanwhile that chapter and every chapter completed after it go in full (one summarized
// before it in that round goes by its summary).
// No decisions list goes beside it any more (#2066): every chapter's summary names each choice the protagonist made,
// and a chapter in full is what was played.
// A prompt that caches its story context (`cached`: P5, P6, P12, P12c, #2091) is given only what every call of its
// chapter may know, so the context is the same whatever the call's cast: the timeline, the previous chapter in full
// (the same for every node: a main chapter's is the main story's, and a love interest is in every node of his own
// chapter), the chapters not covered yet that are shared, or the chapter's own love interest's, and the last Character
// Story and the home scenes not covered yet (`lastStory`). What only some may know (another love interest's own
// chapters not covered yet, by summary or in full, but those) goes with the recalls, for the call's own cast, which the
// prompt sends after its cached part.
// The rules that decide what gives way are worked out within each part, so neither follows the other: each part keeps
// its own newest summary. The fitter is given the recalls' part first (S/generation.ts), so its optional blocks give
// way before the cached part's.
// The canon only some may know is told after the cached part, so it no longer sits in story order among the rest; its
// titles say whose it is and its tags where it falls (below), and its blocks keep their own order.
// Every chapter goes in under its tag (storyTags: so the model knows what
// happened when): "[Chapter 3] The Ashen Gate", "[Between chapters 3 and 4] Kai's own route chapter …", "[Character
// Story 2, between chapters 3 and 4] …", in the timeline's entries and every block above; the condensed head opens
// with the main chapters it holds ("[Chapters 1–4]"), and an earlier chapter recalled by meaning goes as "# Chapter 3
// in detail". #2571 (every memory says between which chapters it happened): what is no
// main chapter falls "between chapters 3 and 4" once main chapter 4 is completed too, "after chapter 3" until then
// (whereOf), and every small memory of the recall pool is told under the same words ("# Recalled memory: [Between
// chapters 3 and 4] …", S/memory/memory.ts), as is each conversation P17 and the group chat list as over (tagAt), so
// a prompt reads as one timeline. The tags are worked out each time
// from the keys and story order, never saved, so a story already in progress has them on its next prompt, its
// summaries untouched; a chapter that saved its story context keeps it as it was, but for one read from an
// earlier timeline form (ChapterContext.form), replaced once the rebuild is done, and (#2614) one read at a
// larger memory size than the run's now (ChapterContext.memoryTokens), replaced once the upkeep has brought the
// timeline within the new size, its small memories and recalled chapters fitted to it (`fit`). A context read while
// the timeline is owed the upkeep is not settled, so it is never saved as current.
// A chapter's small memories (`pool`: cached, and never switching between scenes): with
// `cached`, the recall pool is everyone's in the chapter, chosen once (`memories`, which S/story/beats.ts saves on the
// chapter) and a context of its own (`pool`), which the prompt sends as its own cached part after the story context.
// Each memory's title says who knows it, as the last Character Story's does. They give way all together or not at
// all, so no scene sends fewer of them than another.
import { forgeCanonicalSegments } from "@forge-kit/player-choices-server.mjs";
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import { forgeMemoryContext, type ForgeMemoryContext } from "@forge-kit/story-memory-fit.mjs";
import {
  forgeRecallQuery,
  type ForgeMemorySource,
  type ForgeRecallOptions,
  type ForgeRecallResult,
} from "@forge-kit/story-memory.mjs";
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import type {
  Beat,
  Chapter,
  ChapterContext,
  LiId,
  RunState,
  Segment,
  World,
} from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { CLIMAX_MOVES, climaxOf, isSoloMain } from "../../../../../client/src/features/otome-forge/shared/arcs.js";
import { birthdayOfKey, playerBirthdayYear } from "../../../../../client/src/features/otome-forge/shared/birthdays.js";
import { clearAirOfKey, dateCast } from "../../../../../client/src/features/otome-forge/shared/dates.js";
import { sameName } from "../../../../../client/src/features/otome-forge/shared/faces.js";
import { homeSceneOf } from "../../../../../client/src/features/otome-forge/shared/hearth.js";
import { figurineLiOf } from "../../../../../client/src/features/otome-forge/shared/shop.js";
import { EPILOGUE_KEY } from "../../../../../client/src/features/otome-forge/shared/friends.js";
import {
  MEMORY_TOKENS_DEFAULT,
  MEMORY_TOKENS_MIN,
  memoryBudget,
} from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { placeKey } from "../../../../../client/src/features/otome-forge/shared/places.js";
import {
  beatId,
  chapterId,
  isItemStoryKey,
  mainChapterNumber,
  memoryId,
  playerId,
  stateId,
  unitId,
  worldId,
} from "../ids.js";
import { continuity, specificMatches } from "../memory/continuity.js";
import { fitStoryMemory, renderMemory, withContinuity } from "../memory/limit.js";
import type { OtomeMemory, RecallItem, RecallPoolOptions } from "../memory/memory.js";
import { publicEvents } from "../memory/public.js";
import {
  PLACE_RECALL_BONUS,
  fingerprintOf,
  publicKey,
  recallChunks,
  lastWords,
  queryDeadline,
  recallQueryText,
  type RecallIndex,
} from "../memory/recall-index.js";
import {
  OVERVIEW_STYLE,
  owedAt,
  parseTimeline,
  renderTimeline,
  savedStory,
  type Measure,
  type SavedStory,
  type Timeline,
} from "../memory/timeline.js";
import { normalizePlayer } from "../schemas/player.js";
import { normalizeState } from "../schemas/state.js";
import { readThread } from "../phone/chat.js";
import { normalizeBeat, normalizeChapter } from "../schemas/story.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";

/** Closes an eased-off beat's canon (Ease off). The reader shows its own aftermath line instead. */
export const EASE_OFF_MARKER =
  "[The scene was cut short by the player. Continue from its aftermath without depicting it.]";

/**
 * #2146: the label of the option a chapter's closing decision saves when the player answers it in their own words
 * (S/story/beats.ts chooseOption). Its canon marker reads "[Canonical player choice by <name>: Answered in their own
 * words.]", then their words as any selection.
 */
export const OWN_ANSWER_LABEL = "Answered in their own words.";

/**
 * A climax game's canon (a Confrontation's or a Closer's): what was played, then its ending; null until it ends (unless
 * it was eased off).
 */
function confrontationCanon(beat: Beat, protagonist: string): Segment[] | null {
  const confrontation = beat.confrontation!;
  const climax = climaxOf(confrontation);
  const move = climax === "closer" ? "answer" : "stance";
  const cut = beat.easedOff && !confrontation.ending ? beat.easedOff.at : undefined;
  const opening = cut !== undefined && !confrontation.picks.length ? beat.segments.slice(0, cut + 1) : beat.segments;
  const segments: Segment[] = [...opening];
  for (const [k, stance] of confrontation.picks.entries()) {
    const round = confrontation.rounds[k];
    const option = round?.options[stance];
    if (!round || !option || !CLIMAX_MOVES[climax].includes(stance)) break;
    segments.push(...round.his);
    segments.push({
      speaker: "",
      text: `[Canonical player ${move}${protagonist ? ` by ${protagonist}` : ""}, round ${k + 1} of the ${climax}: ${stance}: ${option.label}]`,
    });
    segments.push({ speaker: option.selection.kind === "dialogue" ? protagonist : "", text: option.selection.text });
    segments.push(...option.segments);
  }
  if (confrontation.ending) return [...segments, ...(confrontation.endings[confrontation.ending] ?? [])];
  return cut !== undefined ? [...segments, { speaker: "", text: EASE_OFF_MARKER }] : null;
}

/** A beat's first-play canon, or null while a big choice (or a Confrontation's ending) waits. */
export function canonicalSegments(beat: Beat, protagonist: string): Segment[] | null {
  if (beat.confrontation) return confrontationCanon(beat, protagonist);
  const cut = beat.easedOff?.at;
  if (cut === undefined) {
    return forgeCanonicalSegments({ ...beat, choiceProtagonist: protagonist }) as Segment[] | null;
  }
  // Up to the segment on screen when the player eased off, with only the picks already made before it.
  const segments = beat.segments.slice(0, cut + 1);
  const choices = beat.choices.filter((choice) => choice.at <= cut && beat.choiceCanon[choice.id]);
  const kept = forgeCanonicalSegments({
    segments,
    choices,
    choiceCanon: beat.choiceCanon,
    choiceProtagonist: protagonist,
  });
  return [...((kept as Segment[] | null) ?? segments), { speaker: "", text: EASE_OFF_MARKER }];
}

/** Segments as prompt text, GF's renderer: a `[Place]` line when the place changes, `Name: line`, `Name (thought):`. */
export function renderSegments(segments: readonly Segment[]): string {
  const lines: string[] = [];
  let place = "";
  for (const segment of segments) {
    const where = segment.place?.trim() ?? "";
    if (where && where !== place) {
      place = where;
      lines.push(`[${where}]`);
    }
    if (segment.speaker) {
      lines.push(
        segment.thought ? `${segment.speaker} (thought): ${segment.text}` : `${segment.speaker}: ${segment.text}`,
      );
    } else {
      lines.push(segment.thought ? `(thought) ${segment.text}` : segment.text);
    }
  }
  return lines.join("\n");
}

export async function readChapter(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  key: string,
  options?: { listing?: boolean },
) {
  const chapter = await store.readDoc(chapterId(runId, key), normalizeChapter);
  const story = chapter?.friendStory;
  if (story?.kind === "hangout" && story.pendingInvite) {
    // The thread decides whether this chapter was accepted, even after an interrupted save or a restart.
    // A temporary Messages outage must not hide independent chapters. A writer must still distinguish
    // a failed read from an unaccepted chapter before reclaiming its key.
    const thread = await readThread(store, runId, story.friends[0]!).catch((error: unknown) => {
      if (options?.listing) return null;
      throw error;
    });
    const invite = thread?.messages.find((entry) => entry.id === story.pendingInvite && entry.who === "li")?.invite;
    if (invite?.kind !== "hangout" || invite.status !== "accepted" || invite.scene !== key) return null;
  }
  return chapter;
}

export const readBeat = (store: Pick<OtomeStore, "readDoc">, runId: string, key: string, i: number) =>
  store.readDoc(beatId(runId, key, i), normalizeBeat);

/**
 * The chapter's canon before node `before`, one scene per node; null when an earlier beat is missing or waits
 * for a big choice (nothing may be written on top of an unsettled past).
 */
async function playedScenes(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  key: string,
  before: number,
  protagonist: string,
): Promise<Segment[][] | null> {
  const scenes: Segment[][] = [];
  for (let i = 0; i < before; i += 1) {
    const beat = await readBeat(store, runId, key, i);
    const segments = beat && canonicalSegments(beat, protagonist);
    if (!segments) return null;
    scenes.push(segments);
  }
  return scenes;
}

export async function chapterScenes(...args: Parameters<typeof playedScenes>): Promise<string[] | null> {
  return (await playedScenes(...args))?.map(renderSegments) ?? null;
}

/** chapterScenes as one text. */
export async function chapterSoFar(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  key: string,
  before: number,
  protagonist: string,
): Promise<string | null> {
  return (await chapterScenes(store, runId, key, before, protagonist))?.join("\n\n") ?? null;
}

/** The chapter's whole canon, or null while any beat is missing or unsettled. */
async function chapterCanon(store: Pick<OtomeStore, "readDoc">, runId: string, chapter: Chapter, protagonist: string) {
  return chapterSoFar(store, runId, chapter.key, chapter.nodes.length, protagonist);
}

/** A completed chapter, its place in the story, and (a love interest's own chapter) that love interest's name. */
interface Completed {
  chapter: Chapter;
  order: number;
  owner?: string;
  /** Who may know it (see audienceOf); undefined for a main chapter. */
  audience?: string[];
  /** The other love interests who appear in a Character Story, by name (cameosOf). */
  guests?: string[];
}

/** Who may know a chapter: anyone for a main chapter, only its own love interest for any other kind. */
const audienceOf = (chapter: Chapter): string[] | undefined =>
  // #2458: a friend's own story is theirs (a hangout, everyone's who came); #2459: the epilogue is everyone's.
  chapter.kind === "main" || chapter.ending === "epilogue"
    ? undefined
    : chapter.friendStory
      ? [...chapter.friendStory.friends]
      : [chapter.li ?? chapter.lead];

/**
 * A Character Story (kind "story") is also known to every other love interest who speaks in it (a cameo): its summary
 * says who was there, so a prompt for him knows what he saw. Matched by his name on a line of the played text.
 * ponytail: only a love interest who speaks counts, not one who is only described; upgrade by having the writer name
 * the cast of each scene.
 */
async function cameosOf(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  chapter: Chapter,
  others: ReadonlyMap<string, string>,
  protagonist: string,
  speakerOf: (speaker: string) => [string, string] | null | undefined,
): Promise<string[]> {
  if (chapter.kind !== "story" || chapter.hisSide || !others.size) return [];
  const scenes = await playedScenes(store, runId, chapter.key, chapter.nodes.length, protagonist);
  if (!scenes) return [];
  const speakers = new Set<string>();
  for (const scene of scenes) {
    for (const segment of scene) {
      if (segment.thought) continue;
      const owner = speakerOf(segment.speaker.trim());
      if (owner) speakers.add(owner[0]);
    }
  }
  return [...others.keys()].filter((li) => speakers.has(li));
}

/**
 * #2676: of a chapter's planned places (by name), the keys of those the story has been to: a planned place matches a
 * saved one by its saved key or its name (world.places is keyed by placeKey), and one never been to matches nothing.
 */
const savedPlaceKeys = (world: Pick<World, "places"> | null, places: ReadonlyArray<string | undefined>) =>
  places.flatMap((name) => {
    if (!world || !name?.trim()) return [];
    const key = placeKey(name, world.places);
    return Object.hasOwn(world.places, key) ? [key] : [];
  });

/**
 * #2676: whether a written beat of the chapter saved one of `places` (placeKeys) as a place it is set in.
 * ponytail: read from the beats each time a plan names a place the story has been to, so such a plan reads every scene
 * of the earlier chapters offered (and the story context twice, recallAtPlaces). Ceiling: a story of some hundred
 * chapters reads some hundreds of small documents per plan. Upgrade path: save a chapter's place keys on it, or beside
 * its entry in the recall index, when its scenes are written.
 */
async function wasSetAt(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  chapter: Chapter,
  places: ReadonlySet<string>,
  savedPlaces: World["places"],
): Promise<boolean> {
  for (let i = 0; i < chapter.nodes.length; i += 1) {
    const beat = await readBeat(store, runId, chapter.key, i).catch(() => null);
    if (beat?.places.some(({ name }) => places.has(placeKey(name, savedPlaces)))) return true;
  }
  return false;
}

/**
 * The kit's kind of a chapter (see the header): a storyline's chapter, or a side story (GF's bond chapter). His side
 * (#2155) is part of a storyline's chapter, so it joins the timeline as one.
 */
const kindOf = (chapter: Chapter): ForgeMemorySource["kind"] =>
  chapter.kind === "date" || (chapter.kind === "story" && !chapter.hisSide) ? "character-story" : "chapter";

/** A storyline's chapter (main, route, repair): what the previous chapter in full may be. His side never is. */
const storyline = (chapter: Chapter) => kindOf(chapter) === "chapter" && !chapter.hisSide;

/**
 * Every completed chapter of the run in story order: a main chapter at its number, any other kind just after the main
 * chapters completed before it.
 */
async function readCompleted(store: Pick<OtomeStore, "readDoc">, runId: string, state: RunState, playerName?: string) {
  const protagonist = playerName ?? (await store.readDoc(playerId(runId), normalizePlayer))?.name ?? "";
  const done = Object.entries(state.chapters)
    .filter(([, progress]) => progress.completed)
    .map(([key, progress]) => ({ key, completed: progress.completed! }));
  const mainDone = (before: string) =>
    done.filter((entry) => entry.key.startsWith("main-") && entry.completed < before).length;
  const names = new Map<string, Promise<string | undefined>>();
  const nameOf = (li: string) => {
    const name = names.get(li) ?? store.readDoc(unitId(runId, li), normalizeUnit).then((unit) => unit?.name);
    names.set(li, name);
    return name;
  };
  const cast = new Map<string, string>();
  for (const li of Object.keys(state.lis ?? {})) {
    const name = (await nameOf(li))?.trim();
    if (name) cast.set(li, name);
  }
  const speakers = new Map<string, [string, string] | null>();
  const speakerOf = (speaker: string) => {
    if (!speaker) return;
    if (!speakers.has(speaker)) {
      const owners = [...cast].filter(([, name]) => sameName(speaker, name));
      speakers.set(speaker, owners.length === 1 && !sameName(speaker, protagonist) ? owners[0]! : null);
    }
    return speakers.get(speaker);
  };
  const chapters: Completed[] = [];
  for (const { key, completed } of done) {
    const chapter = await readChapter(store, runId, key);
    // The prologue is no memory source: no love interest was there, and chapter 1's first scene is given it directly.
    // An extra story (#2025) is none either: it is imagined together for fun, and never canon.
    if (!chapter || chapter.kind === "prologue" || chapter.prestige) continue;
    const own = audienceOf(chapter);
    const others = new Map([...cast].filter(([li]) => !own?.includes(li)));
    // #2303: a date taken with several is known to everyone who went on it, as a cameo knows a story: a won date's
    // company, or an earlier Date Night double date's second love interest.
    const company =
      chapter.kind === "date" && chapter.date ? dateCast(chapter.date).filter((li) => others.has(li)) : [];
    const cameos = own ? [...company, ...(await cameosOf(store, runId, chapter, others, protagonist, speakerOf))] : [];
    const audience = own ? [...own, ...cameos] : undefined;
    const guests = cameos.map((li) => cast.get(li)!);
    chapters.push({
      chapter,
      order:
        chapter.kind === "main" && chapter.number
          ? chapter.number * 10000
          : mainDone(completed) * 10000 + 5000 + (Date.parse(completed) || 0) / 1e13,
      ...(audience ? { owner: (await nameOf(audience[0]!)) || "a love interest", audience } : {}),
      ...(guests.length ? { guests } : {}),
    });
  }
  chapters.sort((a, b) => a.order - b.order || a.chapter.key.localeCompare(b.chapter.key));
  return { chapters, cast, speakerOf };
}

export async function completedChapters(...args: Parameters<typeof readCompleted>): Promise<Completed[]> {
  return (await readCompleted(...args)).chapters;
}

/**
 * A chapter's title as the story names it: a love interest's own chapter says whose it is and that it is private, on
 * every path (in full, its summary, the timeline), so a scene with others in it keeps the knowledge boundary: nobody
 * else knows what happened there.
 */
function titleOf({ chapter, owner, guests }: Completed & { guests?: string[] }): string {
  const title = chapter.title || chapter.key;
  if (owner === undefined) return title;
  // #2155: a scene beside the chapter it follows that the protagonist never saw: they know none of it.
  if (chapter.hisSide) {
    return `${owner}'s side of "${title}" (a scene the protagonist never saw, just before it or right after they left; private: the protagonist knows none of it, those in it know only what they saw there, and ${owner}'s thoughts are ${owner}'s alone)`;
  }
  const also = guests?.length ? `; ${guests.join(" and ")} also appear${guests.length === 1 ? "s" : ""} in it` : "";
  return `${owner}'s own ${chapter.kind} chapter "${title}" (private: only the people in its scenes know what happened in it${also})`;
}

/**
 * A Shop figurine's scene (#2128), a birthday scene (#2153), a scene that clears the air with him (#2303) or a home
 * scene (#2542): a `story-` chapter with no story item behind it. None counts toward the story: it is never the last
 * Character Story, and the hand-off looks past it. It stays its love interest's own chapter, as before.
 */
const isFigurineOrBirthday = (key: string) =>
  figurineLiOf(key) !== null ||
  birthdayOfKey(key) !== null ||
  playerBirthdayYear(key) !== null ||
  clearAirOfKey(key) !== null ||
  homeSceneOf(key) !== null ||
  // #2458, #2459: a friend's story, a hangout and the epilogue are no love interest's Character Story either.
  /^story-(?:friend-|hangout-)/u.test(key) ||
  key === EPILOGUE_KEY;

/**
 * The last Character Story (#2126, see the header): the newest completed `story-<itemId>` chapter (a Memory's
 * Character Story, a Moment or a first-wear scene), chosen from every completed chapter (or, with `owner`, from that
 * character's own Character Stories, #2643) so a cached story context stays the same whatever the call's cast.
 * completedChapters is in story order, where a story sorts by when it completed; an extra story is not among them, a
 * date is no story, and neither is a figurine or birthday scene (isFigurineOrBirthday).
 */
const lastStoryOf = (chapters: readonly Completed[], owner?: LiId) =>
  chapters.filter(({ chapter, audience }) => isCharacterStory(chapter) && (!owner || audience?.[0] === owner)).at(-1);

/**
 * #2643: a character's own canon chapters (route, repair, and `story-*` chapters such as Character Stories, bond
 * stories, moments, first-wear, home, birthday, figurine, clear-the-air and friend rank/make-up stories, excluding
 * `hisSide`, which the protagonist never saw).
 */
const isOwnCharacterChapter = ({ chapter, audience }: Completed, owner: LiId) =>
  !chapter.hisSide &&
  !chapter.key.startsWith("story-hangout-") &&
  audience?.[0] === owner &&
  (chapter.kind === "route" || chapter.kind === "repair" || (chapter.kind === "story" && isItemStoryKey(chapter.key)));

/** A love interest's Character Story: a Memory's, a Moment, a first-wear scene or a bond story (see lastStoryOf). */
export const isCharacterStory = (chapter: Chapter) =>
  chapter.kind === "story" &&
  isItemStoryKey(chapter.key) &&
  !isFigurineOrBirthday(chapter.key) &&
  // #2458, #2459: a friend's story and the epilogue are no love interest's Character Story.
  !chapter.friendStory &&
  !chapter.ending;

/**
 * The last Character Story's title in the storyline chapters' prompts (#2126): private between the protagonist and its
 * love interest, naming anyone else who appears in it (cameosOf), and nobody else knows what happened in it. Its own
 * words, not titleOf's: that title is also its memory source's, which the summary prompt and the kit's fingerprints
 * read. One that is no bond story is a side story set between main chapters, now in the past, which the main story
 * does not pick up from; a bond story hands off instead (`handOff`). #2572: a home
 * scene the timeline does not cover yet goes in under it too (see the header).
 */
function lastStoryTitle({ chapter, owner, guests }: Completed, protagonist: string): string {
  const also = guests?.length ? `; ${guests.join(" and ")} also appear${guests.length === 1 ? "s" : ""} in it` : "";
  const between = `${protagonist || "the protagonist"} and ${owner ?? "a love interest"}`;
  const past = chapter.bond
    ? ""
    : "a side story set between main chapters, now in the past, which the main story does not pick up from; ";
  return `"${chapter.title || chapter.key}" (${past}private between ${between}${also}; nobody else knows what happened in it)`;
}

/**
 * Where each completed chapter falls in the story, as the prompts tag it before its title (every summary says which
 * chapter it is, so the model knows what happened when):
 * - a main chapter is "[Chapter 3]";
 * - a Character Story (a Memory's, a Moment, a first-wear scene or a bond story, S/story/bond.ts) is "[Character Story
 *   2, between chapters 3 and 4]", numbered in the order they were finished; a figurine or birthday scene is none
 *   (isFigurineOrBirthday: neither counts toward the story);
 * - every other chapter (route, repair, date, his side, figurine, birthday) is "[Between chapters 3 and 4]", "[After
 *   chapter 3]" while main chapter 4 is not completed, or "[Before chapter 1 ended]" while no main chapter was done
 *   when it was (whereOf).
 * `chapters` are every completed chapter's key and story order (completedChapters, or the memory's sources), oldest
 * first; recallText gives his side its chapter's order. Only the prompts read the tags: titleOf and the titles saved
 * with the memory stay as they are (they feed the summary prompt, the kit's fingerprints and the timeline's entries),
 * so every chapter already saved is tagged too.
 */
export function storyTags(chapters: Iterable<{ key: string; order: number }>): Map<string, StoryTag> {
  const all = [...chapters];
  const mains = new Set(all.flatMap(({ key }) => mainChapterNumber(key) ?? []));
  const tags = new Map<string, StoryTag>();
  let stories = 0;
  for (const { key, order } of all) {
    const main = mainChapterNumber(key);
    if (main !== null) {
      tags.set(key, { name: `Chapter ${main}` });
      continue;
    }
    const where = whereOf(order, mains);
    const story = isItemStoryKey(key) && !isFigurineOrBirthday(key);
    tags.set(key, story ? { name: `Character Story ${++stories}`, where } : { where });
  }
  return tags;
}

/**
 * Where something that is no main chapter falls among them (#2571: every memory says
 * between which chapters it happened). Its story order is `done * 10000 + …`, `done` the main chapters completed before
 * it (completedChapters, and each small memory's own order, S/memory/memory.ts), so it is "between chapters 3 and 4"
 * once main chapter 4 is completed too, "after chapter 3" until then, and "before chapter 1 ended" while none was done.
 * `mains` are the completed main chapters' numbers.
 */
export function whereOf(order: number, mains: ReadonlySet<number>): string {
  const done = Math.floor(order / 10000);
  if (done <= 0) return "before chapter 1 ended";
  return mains.has(done + 1) ? `between chapters ${done} and ${done + 1}` : `after chapter ${done}`;
}

/** Where a moment sits in story order: after the main chapters completed before it, then by time (S/phone/memory.ts). */
export function storyOrderAt(chapters: Record<string, { completed?: string | null }>, at: string): number {
  const mainDone = Object.entries(chapters).filter(
    ([key, progress]) => key.startsWith("main-") && progress.completed && progress.completed < at,
  ).length;
  return mainDone * 10000 + 5000 + (Date.parse(at) || 0) / 1e13;
}

/**
 * #2571: the tag of a moment at `at` among the main chapters `chapters` (the run's state) has completed, as every small
 * memory is told ("[Between chapters 3 and 4]"): P17's and the group chat's own lists of a thread's conversations that
 * are over, whose closing time gives the same story order as their memory source.
 */
export function tagAt(chapters: Record<string, { completed?: string | null }>, at: string): string {
  const mains = new Set(
    Object.entries(chapters).flatMap(([key, progress]) => (progress.completed ? (mainChapterNumber(key) ?? []) : [])),
  );
  return tagText({ where: whereOf(storyOrderAt(chapters, at), mains) });
}

/** A chapter's place in the story (storyTags): its number when it has one, and where it falls when it is no main one. */
export interface StoryTag {
  /** "Chapter 3", "Character Story 2". */
  name?: string;
  /** "between chapters 3 and 4", "after chapter 3", "before chapter 1 ended" (whereOf). */
  where?: string;
}

/** A chapter's tag as the prompts write it: "[Character Story 2, between chapters 3 and 4]", or "" without one. */
export function tagText(tag: StoryTag | undefined): string {
  const text = [tag?.name, tag?.where].filter(Boolean).join(", ");
  return text ? `[${text[0]!.toUpperCase()}${text.slice(1)}]` : "";
}

/** `title` with its chapter's tag before it ("[Character Story 2, after chapter 3] …"), or as it is without one. */
export const tagged = (tag: StoryTag | undefined, title: string) => [tagText(tag), title].filter(Boolean).join(" ");

/**
 * The main chapters a condensed head holds (the timeline's `covered` minus its entries), as its tag: "[Chapters 1–4]"
 * (the constant summary just says it covers chapters 1 to x). None while it holds no main chapter.
 */
function headTag(covered: Iterable<string>, entries: ReadonlySet<string>): string | undefined {
  let upTo = 0;
  for (const key of covered) {
    if (entries.has(key)) continue;
    const id = (JSON.parse(key) as [string, string])[1];
    upTo = Math.max(upTo, mainChapterNumber(id) ?? 0);
  }
  return upTo > 1 ? `[Chapters 1–${upTo}]` : upTo === 1 ? "[Chapter 1]" : undefined;
}

/**
 * Every completed chapter's tag (storyTags), as every prompt tells it: from all of them in story order, never only those
 * a prompt may know or those with canon, so one chapter has one tag wherever it goes. His side (#2155) is tagged where
 * the chapter it tells again falls, not where it was read: an unread side stays on offer, so it may be read chapters
 * later (completedChapters sorts it by its read).
 */
export function chapterTags(chapters: readonly Completed[]): Map<string, StoryTag> {
  const orders = new Map(chapters.map(({ chapter, order }) => [chapter.key, order]));
  return storyTags(
    chapters.map(({ chapter, order }) => {
      const ref = chapter.hisSide?.ref;
      return { key: chapter.key, order: (ref ? orders.get(ref.slice(0, ref.lastIndexOf("/"))) : undefined) ?? order };
    }),
  );
}

// These lines and tags stay in the local source cache. The kit stores and embeds no extra copy of them.
type Spoken = { li: string; name: string; text: string; place: string; question?: string };
type WitnessLine = { text: string; speaker: string; fromPlayer: boolean; listeners: string[] };
export type StorySource = ForgeMemorySource & { tag?: StoryTag; spoken?: Spoken[]; witnesses?: WitnessLine[] };

/**
 * The chapters as memory sources (their whole canon), in the order given; one not settled yet is left out. A love
 * interest's own chapter carries its audience (see the header).
 */
export async function readStorySources(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  state: RunState,
  protagonist: string,
): Promise<StorySource[]> {
  const { chapters, cast, speakerOf } = await readCompleted(store, runId, state, protagonist);
  const tags = chapterTags(chapters);
  const sources: StorySource[] = [];
  for (const completed of chapters) {
    const { chapter, order, audience } = completed;
    const scenes = await playedScenes(store, runId, chapter.key, chapter.nodes.length, protagonist);
    if (!scenes) continue;
    const content = scenes.map(renderSegments).join("\n\n");
    if (!content.trim()) continue;
    // Like Who said what, only credit an unambiguous spoken line. A planned location or a
    // background on an unplayed branch cannot establish that these two met there.
    const spoken: Spoken[] = [];
    const witnesses: WitnessLine[] = [];
    for (const [i, segments] of scenes.entries()) {
      const node = chapter.nodes[i]!;
      if (chapter.hisSide) continue;
      const present = node.cast.filter((id) => cast.has(id) && (!audience || audience.includes(id)));
      const listening = new Set<string>();
      const gone = new Set<string>();
      let place = "";
      for (const [at, segment] of segments.entries()) {
        place = segment.place?.trim() || place;
        const speaker = segment.speaker.trim();
        const owner = speakerOf(speaker);
        if (owner && !segment.thought) {
          listening.add(owner[0]);
          gone.delete(owner[0]);
        }
        for (const id of segment.exits ?? []) {
          listening.delete(id);
          gone.add(id);
        }
        if (segment.thought || segment.text === EASE_OFF_MARKER || segment.text.startsWith("[Canonical ")) continue;
        // A planned appearance alone proves nothing. Look for a participant, their immediate
        // reply, or a narrated discovery that names them. A call counts here but not as a visit.
        const next = segments[at + 1];
        const answer = next && !next.thought ? speakerOf(next.speaker.trim()) : undefined;
        const listeners = present.filter(
          (li) =>
            // Speakers may themselves discover something, for example when reading a letter aloud.
            !gone.has(li) &&
            (listening.has(li) || answer?.[0] === li || (!speaker && segment.text.includes(cast.get(li)!))),
        );
        if (listeners.length)
          witnesses.push({
            text: segment.text,
            speaker: segment.speaker,
            fromPlayer: !!protagonist && speaker === protagonist,
            listeners,
          });
        if (node.moment === "call" || !owner || !present.includes(owner[0])) continue;
        // The thing being discussed may be named only in the question immediately before the answer.
        const prior = segments[at - 1];
        const question =
          node.cast.length === 1 &&
          prior &&
          !prior.thought &&
          protagonist &&
          prior.speaker.trim() === protagonist &&
          !prior.exits?.includes(owner[0]) &&
          (!prior.place || prior.place === place) &&
          /[?？؟]/u.test(prior.text)
            ? prior.text
            : undefined;
        spoken.push({ li: owner[0], name: owner[1], text: segment.text, place, question });
      }
    }
    const guests = completed.guests;
    const tag = tags.get(chapter.key);
    sources.push({
      id: chapter.key,
      kind: kindOf(chapter),
      title: titleOf({ ...completed, guests }),
      content,
      order,
      ...(audience ? { audience } : {}),
      ...(tag ? { tag } : {}),
      ...(spoken.length ? { spoken } : {}),
      ...(witnesses.length ? { witnesses } : {}),
    });
  }
  return sources;
}

// The story before a prompt

/** The story memory the prompts read (S/memory/memory.ts builds it on the kit's createForgeStoryMemory). */
export type StoryMemory = Pick<OtomeMemory, "recall" | "maintain">;

/** Who a prompt is written for: one love interest's own reader, or the love interests present. */
type Knowing = Pick<ForgeRecallOptions, "reader" | "cast">;

/**
 * Whether canon with this audience may reach the prompt beyond the overview. Shared canon (no audience) always may;
 * private canon only for its own love interest's reader, or a scene they are in. Naming neither is a scene with nobody
 * in it, as S/memory/memory.ts recalls. The kit's recall of a `chat` source follows the same rule.
 */
export function mayKnow({ reader, cast }: Knowing, audience: readonly string[] | undefined): boolean {
  if (!audience) return true;
  return reader ? audience.includes(reader) : audience.some((id) => (cast ?? []).includes(id));
}

/** Who a prompt is written for, and the storyline it continues (see the header). */
export type RecallTextOptions = Omit<ForgeRecallOptions, "runId"> & {
  /** Private notes follow this scene. The shared chapter context still uses the full cast. */
  sceneCast?: readonly string[];
  /** A cue for this scene alone, independent of the places its chapter plan recalled. */
  scenePlace?: string;
  debugMode?: boolean;
  /** Closed conversations the phone prompt can actually show at the current memory size. */
  listedAt?: (memoryTokens: number) => string[];
  /**
   * "main" for the main story's plans and scenes, a love interest's id for his route and repair plans and scenes, or
   * `{ story: id }` (#2643) for a character's own Character Stories, bond stories and friend rank/make-up stories.
   */
  continues?: "main" | LiId | { story: LiId };
  /**
   * For a prompt that caches its story context (see the header): only what every call of its chapter may know, with
   * `li` (his route, repair, date or story chapter) the chapter's own love interest's canon too; the rest, and the
   * recalls, as a context of their own (`recalls`) that the prompt sends after its cached part. Otherwise the recalls
   * follow the timeline.
   */
  cached?: { li?: LiId };
  /**
   * The storyline chapters' prompts (#2126, see the header): the last Character Story goes in for every cast, under a
   * title that says it is private between the protagonist and its love interest.
   */
  lastStory?: boolean;
  /** Long-term recall (see the header): the earlier chapters a chapter's plan chose, by key, as its scenes send them. */
  recalled?: readonly string[];
  recallPieces?: Chapter["recallPieces"];
  /**
   * #2614, a chapter's scene that saves its story context in place of none or of one not current at the run's memory
   * size (read at a larger size, or #2615 none yet since its plan chose at a size that may have been lowered since):
   * when this context is settled, `recalled` is fitted to the room of what is recalled by meaning as a plan fits its
   * choice, and the pool's `ids` to its quarter, newest first; the context's `recalled` and `memories` are what is
   * left, which S/story/beats.ts saves with it.
   */
  fit?: boolean;
  /**
   * Long-term recall, for a chapter's plan (see the header): what the chapter is about, to choose its earlier chapters
   * by; how the previous chapter ended is added here. The chosen come back as the context's `recalled`.
   */
  chooseBy?: readonly string[];
  /**
   * #2676, with `chooseBy`: the chapter's planned places by name (its nodes' `place`, a date's place name). An earlier
   * chapter set at one the story has been to (savedPlaceKeys) is chosen with PLACE_RECALL_BONUS (see the header).
   */
  places?: ReadonlyArray<string | undefined>;
  /**
   * A main chapter's lead. Their chapters rank ahead of similar public events from other leads. The plan and scenes
   * may recall their route and repair chapters, titled private, though those are not every call's to know.
   */
  // An explicit null means the MC leads alone. Guests cannot inherit a lead's private recall.
  recallLed?: LiId | null;
  /**
   * #2615, the plan of a chapter whose scenes are `cached` as this (a date, a Character Story or a friend's story for
   * its love interest or friend, `{ li }`; the epilogue for everyone, `{}`; see the header), written without `cached`:
   * its long-term recall chooses only among what every one of those scenes may know, the shared chapters and with `li`
   * that one's own, so each of them sends exactly what it chose.
   */
  recallFor?: { li?: LiId };
  /**
   * #3124: the friends a hangout brings, for its plan and its scenes. The earlier stories and hangouts with any of them
   * may be recalled in detail, titled private as ever, and its plan chooses them before anything recalled by meaning.
   */
  friends?: readonly LiId[];
  /**
   * A chapter's small memories (see the header): the recall pool for everyone in the chapter, or exactly its saved
   * `ids`. With `cached` they are the context's `pool`, and the ones sent come back as its `memories`.
   */
  pool?: RecallPoolOptions;
  /**
   * #2430, for a prompt that caches its story context without `cached` (P17 and the group chat's): the older memories
   * chosen by meaning are the context's `recalls`, which the prompt sends after its cached part, and the recall pool in
   * `text` is the newest alone, so it stays the same through a conversation (S/memory/memory.ts). Never with `cached`.
   * #2615: the earlier chapters its `query` brings back by meaning go in `recalls` too, after those memories (see the
   * header).
   */
  apart?: boolean;
};

/**
 * The story before a prompt: its memory context, when `cached` the recalls' own (pass both to generateJson), and the
 * earlier chapters it recalls in detail, by key (see the header).
 */
export type StoryContext = ForgeMemoryContext & {
  /** Private to this scene. Kept out of both the saved context and the shared prompt prefix. */
  evidence?: ForgeMemoryContext;
  recalls?: ForgeMemoryContext;
  recalled?: string[];
  recallPieces?: Chapter["recallPieces"];
  /** A chapter's small memories, a cached part of their own, and their ids as sent (see the header). */
  pool?: ForgeMemoryContext;
  memories?: string[];
  /**
   * The last Character Story's title when the main story's prompts pick up from it (see the header): it is the newest
   * thing that happened, and its block went in.
   */
  handOff?: string;
  /**
   * Read from the timeline in its current form with no rebuild under way, and the story and its memory both read:
   * a chapter context saved from it is marked current (chapterContextOf), and one that is not may be replaced by it.
   */
  settled?: boolean;
  /**
   * #3227: the story, its saved memory or its small memories could not be read (logged), so this tells less than there
   * is. Good enough for a prompt, never for what is written once from it (S/story/catch-up.ts).
   */
  unread?: true;
  /** #2509: the key of the previous chapter it sends in full, whose last scene a chapter's looks carry on from. */
  previous?: string;
  /** #2614: the run's memory size it was read at (World.memoryTokens; the default when none is saved). */
  memoryTokens?: number;
  /** #2676: an earlier chapter set at one of its `places` is among those it recalls (recallAtPlaces). */
  byPlace?: boolean;
};

/** The heading of a chapter's small memories (see the header), which the prompt sends as they are. */
export const POOL_HEADING = "RECALLED MEMORIES (each title says who knows it)";

/** How many of the previous chapter's last words tell a chapter's plan how it ended, to choose its earlier chapters by. */
const ENDING_WORDS = 120;

/** A block of the memory context's prefix, in story order. */
interface Block {
  order: number;
  text: string;
  /** What only some calls of a `cached` prompt's chapter may know: it goes with the recalls (see the header). */
  own?: boolean;
}

const byOrder = (a: Block, b: Block) => a.order - b.order;

const block = (heading: string, title: string, content: string) => `# ${heading}: ${title}\n${content.trim()}`;

/**
 * The previous chapter in full (see the header): the last completed chapter of the storyline the prompt continues, of
 * those it may know.
 */
function previousOf(known: readonly Completed[], continues: RecallTextOptions["continues"]): Completed | undefined {
  const chapters = known.filter(({ chapter }) => storyline(chapter));
  const main = () => chapters.filter(({ chapter }) => chapter.kind === "main").at(-1);
  if (continues === "main") return main();
  if (continues && typeof continues === "object") {
    const his = known.filter((entry) => isOwnCharacterChapter(entry, continues.story));
    return his.at(-1) ?? main();
  }
  if (continues) {
    const his = chapters.filter(({ chapter, audience }) => chapter.kind !== "main" && audience?.[0] === continues);
    return his.at(-1) ?? main();
  }
  return chapters.at(-1);
}

/**
 * #2571, #2615: of `order` (closest first), each kept only while `fits` holds with it and those kept before it; one that
 * does not is left out and the next tried (see the header: what is recalled by meaning, in its room).
 */
function keptWhile<T>(
  order: readonly T[],
  fits: (kept: ReadonlySet<T>) => boolean,
  shorten: (item: T) => boolean,
): Set<T> {
  const kept = new Set<T>();
  for (const item of order) {
    kept.add(item);
    if (!fits(kept) && !(shorten(item) && fits(kept))) kept.delete(item);
  }
  return kept;
}

/**
 * The memory context of these blocks in story order. Only `optional` (some of them, in the order they go) may be left
 * out by the fitter, and only while the reply would otherwise get less than its floor; every other block stays.
 */
function contextOf(
  result: Pick<ForgeRecallResult, "overview" | "details" | "maxContext">,
  blocks: Block[],
  optional: Block[],
): ForgeMemoryContext {
  const prefix = [...blocks]
    .sort(byOrder)
    .map((entry) => entry.text)
    .join("\n\n");
  return forgeMemoryContext(result, { prefix, optional: optional.map((entry) => entry.text), renderMemory });
}

/**
 * What a chapter keeps of its story context (Chapter.context): the parts it is rendered from (frozenContext).
 * Marked with the timeline form it was read from when it was read whole (StoryContext `settled`). #2614: and
 * with the memory size it was read at.
 */
export const chapterContextOf = ({
  overview,
  details,
  prefix,
  fate,
  optional,
  settled,
  memoryTokens,
}: StoryContext): ChapterContext => ({
  overview,
  details: details.map(({ kind, title, content }) => ({ kind, title, content })),
  prefix,
  fate,
  optional: [...optional],
  ...(settled ? { form: OVERVIEW_STYLE } : {}),
  ...(memoryTokens ? { memoryTokens } : {}),
});

/** #2614: the memory size a saved chapter context was read at; one saved before it was read at the default. */
const contextTokens = (context: ChapterContext) => context.memoryTokens ?? MEMORY_TOKENS_DEFAULT;

/**
 * A saved chapter context read from the timeline in its current form (chapterContextOf); #2614: at no larger a
 * memory size than the run's `memoryTokens` now.
 */
export const currentContext = (context: ChapterContext | undefined, memoryTokens = MEMORY_TOKENS_DEFAULT) =>
  context?.form === OVERVIEW_STYLE && contextTokens(context) <= memoryTokens;

/**
 * `live` with the chapter's story context in place of its own: rebuilt from what the chapter kept, not only its
 * text, so the fitter, which renders a context again from its parts when the prompt must shed some, sheds this one's.
 * The connection's limit, the recalls and the pool stay `live`'s.
 */
export const frozenContext = (saved: ChapterContext, { settled: _live, ...live }: StoryContext): StoryContext =>
  fitStoryMemory({
    ...live,
    ...forgeMemoryContext(
      { overview: saved.overview, details: saved.details, maxContext: live.maxContext },
      { prefix: saved.prefix, fate: saved.fate, optional: saved.optional, renderMemory },
    ),
  });

/** A chapter's memory source key, JSON [kind, id], as the timeline and the saved summaries name it. */
const sourceKey = ({ chapter }: Completed) => JSON.stringify([kindOf(chapter), chapter.key]);

/**
 * The timeline as the prompts tell it (storyTags): the condensed head under the main chapters it holds, each entry
 * under its chapter's tag. The saved timeline, the condensing call and What happened so far… keep it as saved.
 */
function toldTimeline(
  timeline: Timeline,
  chapters: readonly Completed[],
  tags: ReadonlyMap<string, StoryTag>,
  covered: Iterable<string>,
): Timeline {
  const bySource = new Map(chapters.map((completed) => [sourceKey(completed), completed]));
  const condensedTag = timeline.head.trim()
    ? headTag(covered, new Set(timeline.entries.map((entry) => entry.key)))
    : undefined;
  return {
    head: condensedTag ? `${condensedTag}\n${timeline.head.trim()}` : timeline.head,
    entries: timeline.entries.map((entry) => {
      const completed = bySource.get(entry.key);
      return completed ? { ...entry, title: tagged(tags.get(completed.chapter.key), entry.title) } : entry;
    }),
  };
}

/** A block the storyline chapters' prompts send beside the timeline (besideBlocks). */
interface Beside {
  completed: Completed;
  /** Its source key (sourceKey). */
  key: string;
  text: string;
  /** Sent by its summary, or in full while it has none. */
  summarized: boolean;
}

async function besideBlock(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  completed: Completed,
  isLastStory: boolean,
  saved: Pick<SavedStory, "covered" | "summaries"> | null,
  tags: ReadonlyMap<string, StoryTag>,
  protagonist: string,
): Promise<Beside | null> {
  const { chapter } = completed;
  const key = sourceKey(completed);
  const summary = saved?.summaries.get(key);
  const content = summary ?? (await chapterCanon(store, runId, chapter, protagonist).catch(() => null))?.trim();
  if (!content) return null;
  // #2572: a home scene, for every cast, says whom it is private between, as the last Character Story does.
  const title = tagged(tags.get(chapter.key), lastStoryTitle(completed, protagonist));
  const heading = isLastStory
    ? summary
      ? "Last Character Story, by its summary"
      : "Last Character Story in full"
    : summary
      ? "Recent canon summary"
      : "Canon in full";
  return { completed, key, text: block(heading, title, content), summarized: !!summary };
}

/**
 * #2126, #2572: what every storyline chapter's prompt sends beside the timeline, whoever it is for (see the header):
 * the last Character Story, even when the timeline covers it, and every home scene the timeline does not cover yet,
 * each by its summary or in full while it has none, under its own heading, in story order; one with nothing to send
 * is left out. #2614: part of the story so far, which storyMeasure counts for every prompt and the upkeep.
 */
async function besideBlocks(
  store: Pick<OtomeStore, "readDoc">,
  runId: string,
  chapters: readonly Completed[],
  saved: Pick<SavedStory, "covered" | "summaries"> | null,
  tags: ReadonlyMap<string, StoryTag>,
  protagonist: string,
): Promise<Map<Chapter, Beside>> {
  const lastStory = lastStoryOf(chapters);
  const blocks = new Map<Chapter, Beside>();
  for (const completed of chapters) {
    const { chapter } = completed;
    const key = sourceKey(completed);
    const isLastStory = completed === lastStory;
    if (!isLastStory && (homeSceneOf(chapter.key) === null || saved?.covered.has(key))) continue;
    const built = await besideBlock(store, runId, completed, isLastStory, saved, tags, protagonist);
    if (built) blocks.set(chapter, built);
  }
  return blocks;
}

/**
 * #2614 (strict 65%): the story so far as a storyline chapter's prompt sends it, the
 * most any story prompt sends of it (S/memory/timeline.ts Measure): the timeline under its tags (toldTimeline), the
 * last Character Story's entry left out for its own block, and the blocks beside it (besideBlocks), with no previous
 * chapter left out. Every other prompt sends less of it: a previous chapter's entry goes in full, outside the memory
 * size, and a prompt without `lastStory` sends neither block. A home scene the timeline holds as an entry (one being
 * folded) is counted there alone.
 */
function storyMeasure(
  chapters: readonly Completed[],
  saved: Pick<SavedStory, "covered"> | null,
  tags: ReadonlyMap<string, StoryTag>,
  besides: ReadonlyMap<Chapter, Beside>,
): Measure {
  const lastStory = lastStoryOf(chapters);
  const lastKey = [...besides.values()].find(({ completed }) => completed === lastStory)?.key;
  return (timeline) => {
    const entries = new Set(timeline.entries.map((entry) => entry.key));
    const told = toldTimeline(timeline, chapters, tags, saved?.covered ?? []);
    const beside = [...besides.values()]
      .filter(({ key }) => key === lastKey || !entries.has(key))
      .map(({ text }) => text);
    return estimateTextTokens([renderTimeline(told, lastKey), ...beside].filter(Boolean).join("\n\n"));
  };
}

/**
 * #2614: storyMeasure for a run as its prompts read it now (recallText reads the same), for the upkeep
 * (S/memory/memory.ts), so the two agree on what the timeline owes.
 */
export async function storyMeasureOf(store: Pick<OtomeStore, "readDoc">, runId: string): Promise<Measure> {
  const [state, player, saved] = await Promise.all([
    store.readDoc(stateId(runId), normalizeState),
    store.readDoc(playerId(runId), normalizePlayer),
    store.readDoc(memoryId(runId), savedStory),
  ]);
  const protagonist = player?.name ?? "";
  const chapters = state ? await completedChapters(store, runId, state, protagonist) : [];
  const tags = chapterTags(chapters);
  return storyMeasure(chapters, saved, tags, await besideBlocks(store, runId, chapters, saved, tags, protagonist));
}

export interface RecallDeps {
  store: Pick<OtomeStore, "readDoc">;
  memory?: StoryMemory;
  runtime?: Pick<CapabilityRuntimeHost, "logger">;
  /** Long-term recall's index (see the header); without it a plan chooses no earlier chapters. */
  recall?: Pick<RecallIndex, "choose">;
}

/**
 * The story before a prompt, as the kit's memory context (see the header): the generation core fits it to the
 * connection (pass it as generateJson's `memory`, and its `text` to the prompt builder). Its text is "" when nothing is
 * completed yet; a failure is logged and never holds the story up: what could not be read is left out (a memory that
 * cannot be read counts as one with nothing saved).
 */
export async function recallText(deps: RecallDeps, runId: string, options: RecallTextOptions): Promise<StoryContext> {
  const {
    sceneCast,
    scenePlace,
    debugMode,
    listedAt,
    continues,
    cached,
    lastStory: withLastStory,
    recalled,
    recallPieces,
    chooseBy,
    places,
    recallLed,
    fit,
    recallFor,
    friends = [],
    ...recall
  } = options;
  const chapterPool = !!cached && !!recall.pool;
  const warn = (what: string, error: unknown) =>
    deps.runtime?.logger.warn("[otome-forge] %s: %s", what, error instanceof Error ? error.message : String(error));
  // Either read failing leaves the context unsettled (StoryContext `settled`).
  let unread = false;
  const [story, saved, world] = await Promise.all([
    (async () => {
      const [state, player] = await Promise.all([
        deps.store.readDoc(stateId(runId), normalizeState),
        deps.store.readDoc(playerId(runId), normalizePlayer),
      ]);
      return {
        state,
        chapters: state ? await completedChapters(deps.store, runId, state, player?.name ?? "") : [],
        protagonist: player?.name ?? "",
      };
    })().catch((error: unknown) => {
      warn("The story could not be read", error);
      unread = true;
      return { state: null, chapters: [] as Completed[], protagonist: "" };
    }),
    // What the memory has saved, read as it is whatever the memory's phase (see the header).
    deps.store.readDoc(memoryId(runId), savedStory).catch((error: unknown) => {
      warn("The saved story memory could not be read", error);
      unread = true;
      return null;
    }),
    // #2571: fall back to the smallest size if a read fails. A legacy world without a setting uses the default.
    deps.store.readDoc(worldId(runId), normalizeWorld).catch(() => null),
  ]);
  const { chapters, protagonist } = story;
  const memoryTokens = world ? (world.memoryTokens ?? MEMORY_TOKENS_DEFAULT) : MEMORY_TOKENS_MIN;
  const budget = memoryBudget(memoryTokens);
  // Each chapter's tag (chapterTags): from every completed chapter, whoever the prompt is for, so a cached story
  // context stays the same whatever the call's cast, and the recall pool tags the same chapter the same way.
  const tags = chapterTags(chapters);
  // #2126, #2572: the blocks the storyline chapters' prompts send beside the timeline, read for every prompt, as the
  // story so far is measured with them (#2614, storyMeasure).
  const besides = await besideBlocks(deps.store, runId, chapters, saved, tags, protagonist);
  // #2614: a saved timeline the upkeep still owes at this size (S/memory/timeline.ts owedAt), measured as the upkeep
  // measures it (storyMeasure), leaves the context unsettled, as a rebuild does, so a chapter that saves it replaces it
  // from its first scene after the upkeep.
  const owed =
    !!saved &&
    !saved.rebuilding &&
    owedAt(parseTimeline(saved.timeline), budget, storyMeasure(chapters, saved, tags, besides)) !== null;
  const settled = !unread && !saved?.rebuilding && !owed;
  // #2614: a chapter's saved lists are fitted only in a settled context that is saved in place of its own (`fit`).
  const fitting = !!fit && settled;
  const heading = (completed: Completed) => tagged(tags.get(completed.chapter.key), titleOf(completed));
  const continuesOwner =
    typeof continues === "string" ? (continues === "main" ? undefined : continues) : continues?.story;
  // The last Character Story goes in whoever the prompt is for on the main story (#2126), and for a character's own
  // route, repair or Character Story, his own newest Character Story (#2643). Home scenes follow the same scope.
  const lastStory = withLastStory ? lastStoryOf(chapters, continuesOwner) : undefined;
  const homeScenes = new Set(
    withLastStory
      ? chapters
          .filter(
            ({ chapter, audience }) =>
              homeSceneOf(chapter.key) !== null &&
              (!continuesOwner || audience?.[0] === continuesOwner) &&
              !saved?.covered.has(JSON.stringify([kindOf(chapter), chapter.key])),
          )
          .map(({ chapter }) => chapter)
      : [],
  );
  const known = chapters.filter(
    (entry) => entry === lastStory || homeScenes.has(entry.chapter) || mayKnow(recall, entry.audience),
  );
  // A `cached` prompt's own canon (see the header): a love interest's own chapter, unless it is the chapter's, or the
  // last Character Story or a home scene above, which every call of the chapter is given.
  const audiences = new Map(chapters.map(({ chapter, audience }) => [chapter, audience]));
  const own = (chapter: Chapter) =>
    !!cached &&
    chapter !== lastStory?.chapter &&
    !homeScenes.has(chapter) &&
    !!audiences.get(chapter) &&
    audiences.get(chapter)![0] !== cached.li;
  // The memory context of these blocks (contextOf); when `cached`, the own blocks go with the recalls, a context of
  // their own, and each part keeps its own newest summary (`summaries`, oldest first, may give way but for it).
  const storyContext = (
    result: Pick<ForgeRecallResult, "overview" | "details" | "maxContext">,
    blocks: Block[],
    optional: Block[],
    summaries: Block[] = [],
  ): StoryContext => {
    if (!cached) return contextOf(result, blocks, [...summaries.slice(0, -1), ...optional]);
    const mine = (entry: Block) => !!entry.own;
    const older = (list: Block[]) => list.slice(0, -1);
    const context = contextOf(
      { ...result, details: [] },
      blocks.filter((entry) => !mine(entry)),
      [...older(summaries.filter((entry) => !mine(entry))), ...optional.filter((entry) => !mine(entry))],
    );
    // A chapter's small memories go apart from what follows the call's cast (see the header).
    const recalls = contextOf(
      { overview: "", details: chapterPool ? [] : result.details, maxContext: result.maxContext },
      blocks.filter(mine),
      [...older(summaries.filter(mine)), ...optional.filter(mine)],
    );
    // All or none (#2198): one detail for the fitter, so a scene that does not fit leaves out all of the
    // chapter's memories, as it would its recalls, and never sends fewer of them than another.
    // `details` come newest first, the order the fitter gives a recall pool's way in; told oldest first, in story order.
    const memories = [...result.details]
      .reverse()
      .map((item) => `# Recalled memory: ${item.title}\n${item.content.trim()}`)
      .join("\n\n");
    const pool =
      chapterPool && memories
        ? forgeMemoryContext(
            { details: [{ kind: "recall", title: POOL_HEADING, content: memories }], maxContext: result.maxContext },
            {
              renderMemory: ({ details }) => details.map((item) => `${item.title}\n${item.content}`).join("\n\n"),
            },
          )
        : null;
    return {
      ...context,
      ...(recalls.text ? { recalls } : {}),
      ...(pool?.text ? { pool } : {}),
    };
  };
  const last = previousOf(known, continues);
  const lastScenes =
    (last &&
      (await chapterScenes(deps.store, runId, last.chapter.key, last.chapter.nodes.length, protagonist).catch(
        () => null,
      ))) ||
    [];
  // The previous chapter in full, a scene per block: its earliest scenes are the last of the memory to give way.
  const scenes = lastScenes.map((scene) => scene.trim()).filter(Boolean);
  const previous: Block[] =
    last && scenes.length
      ? [
          { order: last.order, text: `# Previous chapter in full: ${heading(last)}` },
          ...scenes.map((text) => ({ order: last.order, text })),
        ]
      : [];
  const previousKey = previous.length ? last!.chapter.key : undefined;
  const earliestScenes = previous.slice(1, -1);
  // #2155: his side of the previous chapter, once read, right after it in full: in a storyline chapter's prompt for
  // every call, elsewhere only where it may be known and, in a `cached` prompt, only when every call of its chapter may
  // (its timeline entry goes with the cached part). Otherwise it goes as his own chapter (see the header).
  const sides = previousKey
    ? chapters.filter(
        ({ chapter, audience }) =>
          chapter.hisSide?.ref.startsWith(`${previousKey}/`) &&
          ((withLastStory && typeof continues !== "object") || (mayKnow(recall, audience) && !own(chapter))),
      )
    : [];
  const sideBlocks: Block[] = [];
  const sideKeys: string[] = [];
  for (const side of sides) {
    const text = (
      await chapterSoFar(deps.store, runId, side.chapter.key, side.chapter.nodes.length, protagonist).catch(() => null)
    )?.trim();
    if (!text) continue;
    sideKeys.push(side.chapter.key);
    sideBlocks.push({
      order: last!.order,
      text: block("The previous chapter's other side, in full", heading(side), text),
    });
  }

  // The recall pool. Memory that fell behind catches up in the background; a failed summary waits for Retry.
  const viewers = new Set([...(sceneCast ?? recall.cast ?? []), ...(recall.reader ? [recall.reader] : [])]);
  const viewer = viewers.size === 1 ? [...viewers][0] : undefined;
  const memory = deps.memory;
  // #2615 (`apart`, see the header): its older small memories and its earlier chapters are chosen by meaning under one
  // wait for the query's vectors, so a reply never waits twice.
  const deadline = recall.apart ? queryDeadline(recall.signal) : undefined;
  const result = memory
    ? await memory
        .recall({
          ...recall,
          ...(!unread && viewer && story.state?.lis[viewer] && (sceneCast || chooseBy)
            ? {
                evidence: {
                  viewer,
                  places: sceneCast ? [scenePlace] : (places ?? []),
                  query: sceneCast
                    ? recall.query
                    : { cues: chooseBy, speakers: [protagonist, ...forgeRecallQuery(recall.query).speakers] },
                  edited: saved?.edited,
                },
              }
            : {}),
          ...(listedAt ? { listed: listedAt(memoryTokens) } : {}),
          ...(deadline ? { deadline } : {}),
          ...(chooseBy && !recall.pool ? { planning: true } : {}),
          runId,
          excludeChapterIds: [...(recall.excludeChapterIds ?? []), ...(previousKey ? [previousKey] : []), ...sideKeys],
          ...(fitting && recall.pool ? { pool: { ...recall.pool, fit: true } } : {}),
          debugMode: debugMode === true,
        })
        .then((recalled) => {
          const phase = recalled.status?.phase;
          const lagging = phase === "ready" ? recalled.lagging : phase === "stale" || phase === "pending";
          // #2614: a ready memory whose timeline is past the run's size is owed the upkeep too, whatever dropped it (a
          // restart, a deactivation), but only while none waits or runs, so a recall never sends one round again.
          if (lagging || (phase === "ready" && owed)) {
            void Promise.resolve(memory.maintain({ runId, debugMode, unlessQueued: !lagging })).catch(() => undefined);
          }
          return recalled;
        })
        .catch((error: unknown) => {
          warn("Story memory could not recall; the story goes on without its recalls", error);
          return null;
        })
    : null;
  // Every other chapter the prompt may know that the timeline does not cover, around the previous chapter in story
  // order: by its summary, or in full while it has none. Of these, the older storyline chapter summaries may give way,
  // then the chapters in full, each oldest first; the newest chapter summary stays, and so does every date's and
  // Character Story's (GF). The last Character Story (#2126) goes in even when the timeline covers it, under its own
  // heading, by the same rules: its summary always stays, and in full it may give way at the floor with the rest.
  const others: Block[] = [];
  const summaries: Block[] = [];
  const full: Block[] = [];
  // #2571, #2572: what every call of a storyline chapter gets beside the timeline, which recalled chapters fit beside.
  const beside: string[] = [];
  let lastStoryKey: string | undefined;
  for (const completed of known) {
    const { chapter, order } = completed;
    const key = JSON.stringify([kindOf(chapter), chapter.key]);
    const isLastStory = completed === lastStory;
    if (chapter.key === previousKey || sideKeys.includes(chapter.key) || (!isLastStory && saved?.covered.has(key))) {
      continue;
    }
    // The last Character Story and the home scenes not covered yet, as besideBlocks wrote them for every prompt (or
    // built here when a character's own lastStory is not the story's global newest one, #2643).
    if (isLastStory || homeScenes.has(chapter)) {
      const written =
        besides.get(chapter) ??
        (await besideBlock(deps.store, runId, completed, isLastStory, saved, tags, protagonist));
      if (!written) continue;
      const item: Block = { order, text: written.text };
      if (isLastStory) lastStoryKey = key;
      beside.push(item.text);
      others.push(item);
      if (!written.summarized) full.push(item);
      continue;
    }
    const summary = saved?.summaries.get(key);
    const content = summary ?? (await chapterCanon(deps.store, runId, chapter, protagonist).catch(() => null))?.trim();
    if (!content) continue;
    const item: Block = {
      order,
      text: block(summary ? "Recent canon summary" : "Canon in full", heading(completed), content),
      ...(own(chapter) ? { own: true } : {}),
    };
    others.push(item);
    if (!summary) full.push(item);
    else if (storyline(chapter)) summaries.push(item);
  }
  // The timeline without the previous chapter's own entry (that chapter goes in full) nor the last Character Story's
  // (#2126: it goes in as its own block). A head that condensed it keeps it, so it goes in beside that.
  const timeline = parseTimeline(saved?.timeline);
  const without = [
    last && previousKey ? sourceKey(last) : undefined,
    lastStoryKey,
    ...sideKeys.map((key) => JSON.stringify(["chapter", key])),
  ];
  // Long-term recall (see the header): what the condensed head holds and nothing else in the prompt does. #2304: a main
  // chapter's plan prefers its Lead's chapters, and their own route and repair chapters may be recalled,
  // titled private (titleOf), in every call of it; #2615: so does a route or repair chapter's plan, among his, and
  // (#2643) his own `story-*` chapters too, which its scenes, `cached` for him, may know:
  // a plan that continues his own storyline (`continues`). Never another love interest's.
  const ledOwn = ({ chapter }: Completed) =>
    !!recallLed && (chapter.kind === "route" || chapter.kind === "repair") && chapter.li === recallLed;
  const hisStory = ({ chapter, audience }: Completed) =>
    !!recallLed &&
    continuesOwner === recallLed &&
    chapter.kind === "story" &&
    !chapter.hisSide &&
    isItemStoryKey(chapter.key) &&
    audience?.[0] === recallLed;
  const led = (completed: Completed) =>
    !recallLed ||
    (completed.chapter.kind === "main" && completed.chapter.lead === recallLed) ||
    ledOwn(completed) ||
    hisStory(completed);
  const withFriend = ({ chapter, audience }: Completed, friend: LiId) =>
    !!chapter.friendStory && !!audience?.includes(friend);
  const entries = new Set(timeline.entries.map((entry) => entry.key));
  const recallable = (completed: Completed) =>
    (kindOf(completed.chapter) === "chapter" || isItemStoryKey(completed.chapter.key)) &&
    !!saved?.covered.has(sourceKey(completed)) &&
    !entries.has(sourceKey(completed)) &&
    !!saved.summaries.get(sourceKey(completed)) &&
    completed.chapter.key !== previousKey &&
    !sideKeys.includes(completed.chapter.key) &&
    completed !== lastStory &&
    (ledOwn(completed) ||
      friends.some((friend) => withFriend(completed, friend)) ||
      (cached
        ? !own(completed.chapter)
        : mayKnow(recall, completed.audience) &&
          // #2615: only what every scene of a chapter `cached` as `recallFor` may know (`own`, above).
          (!recallFor || !completed.audience || completed.audience[0] === recallFor.li)));
  // Outside the original lead's own prompt, match and show only a main summary's marked public lines.
  // Never bring the original title or a private line back with them, even on a saved plan's next scene.
  const detailOwner = recallLed === null ? null : (recallLed ?? recallFor?.li ?? cached?.li ?? recall.reader);
  const shared = new Map<Completed, string>();
  const candidates = chapters.filter((completed) => {
    if (!recallable(completed)) return false;
    const { chapter } = completed;
    if (chapter.kind !== "main" || chapter.lead === detailOwner) return true;
    // The protagonist's own chapters follow them through the main story, regardless of the next lead.
    if (continues === "main" && isSoloMain(chapter)) return true;
    const summary = saved!.summaries.get(sourceKey(completed))!;
    if (summary.includes("[Public]")) {
      const events = publicEvents(summary, chapter);
      if (!events) return false;
      shared.set(completed, events);
      return true;
    }
    if (recallLed === null) return false;
    // Older unmarked chapters retain their existing audience. For the new cross-lead selection,
    // require both leads in every node and no private revelation.
    if (!recallLed || continues !== "main") return true;
    return (
      chapter.nodes.length > 0 &&
      chapter.nodes.every(
        (node) =>
          node.cast.includes(recallLed) &&
          node.cast.includes(chapter.lead) &&
          !node.reveals?.length &&
          !node.reveal &&
          !node.intimate &&
          !node.sex,
      )
    );
  });
  const source = (completed: Completed) => {
    const key = sourceKey(completed);
    const events = shared.get(completed);
    return {
      completed,
      key: events ? publicKey(key) : key,
      title: events ? "Public events" : titleOf(completed),
      summary: events ?? saved!.summaries.get(key)!,
    };
  };
  // Keep the winning piece's position, not a second copy of the player's summary. The chapter's
  // scenes reuse it without running another search. A lowered size can switch a whole match to it.
  const matches = new Map((recallPieces ?? []).map((piece) => [piece.key, { ...piece }]));
  const excerpts = new Map<Completed, string>();
  const usePassage = (completed: Completed) => {
    const match = matches.get(completed.chapter.key);
    if (match?.index === undefined || excerpts.has(completed)) return false;
    const { summary } = source(completed);
    const passage = recallChunks(summary)[match.index];
    if (!passage || passage === summary) return false;
    excerpts.set(completed, passage);
    match.excerpt = true;
    return true;
  };
  // The timeline as the prompts tell it (toldTimeline).
  const told = toldTimeline(timeline, chapters, tags, saved?.covered ?? []);
  const head = renderTimeline({ head: told.head, entries: [] });
  const rest = renderTimeline({ head: "", entries: told.entries }, ...without);
  // An earlier chapter recalled by meaning, by its number when it has one: "# Chapter 3 in detail: The Ashen Gate".
  const inDetail = (completed: Completed) => {
    const tag = tags.get(completed.chapter.key);
    const { title, summary } = source(completed);
    const excerpt = excerpts.get(completed);
    const text = excerpt ? `[Excerpt] ${excerpt}` : summary;
    return tag?.name
      ? block(`${tag.name} in detail${tag.where ? `, ${tag.where}` : ""}`, title, text)
      : block("Earlier, in detail", tagged(tag, title), text);
  };
  /** The story so far as this prompt sends it: the timeline, with these earlier chapters in detail after its head. */
  const storySoFar = (detailed: readonly Completed[]) =>
    detailed.length
      ? [head, ...detailed.map(inDetail), rest ? `# Canon to date, continued\n${rest}` : ""]
          .filter(Boolean)
          .join("\n\n")
      : renderTimeline(told, ...without);
  // #2571, #2615: what is recalled by meaning has its own room beside the story so far,
  // a tenth of the memory size (`recall`, see the header). The story so far is the timeline as this prompt sends it,
  // with the last Character Story and the home scenes not covered yet (`beside`, #2572); what is recalled takes it at
  // most that tenth past its own part (`summaries`), or past where it already stands when it is over that part (a
  // timeline the upkeep has not condensed yet, or one at its floor), so the prompt keeps within its size. Each is kept
  // in the order given (closest first; #2614 a chapter's saved ones in story order) only while it fits, one that does
  // not fitting retried as a passage before moving to the next chapter.
  const inStoryOrder = (kept: ReadonlySet<Completed>) => candidates.filter((completed) => kept.has(completed));
  const sent = (detailed: readonly Completed[]) => estimateTextTokens([storySoFar(detailed), ...beside].join("\n\n"));
  const alone = sent([]);
  const ceiling = Math.min(alone, budget.summaries) + budget.recall;
  const fitted = (order: readonly Completed[]) => {
    const kept = inStoryOrder(keptWhile(order, (chosen) => sent(inStoryOrder(chosen)) <= ceiling, usePassage));
    if (kept.length < order.length) {
      deps.runtime?.logger.debug(
        "[otome-forge] Long-term recall kept %d of the %d chapters chosen: the rest would take the story so far past %d tokens",
        kept.length,
        order.length,
        ceiling,
      );
    }
    return kept;
  };
  let earlier: Completed[] = [];
  // #2676: the earlier chapters set at one of the planned places (below).
  let atPlace: ReadonlySet<Completed> = new Set();
  if (recalled) {
    const fullKeys = new Set(recalled);
    earlier = candidates.filter((completed) => {
      const { key } = completed.chapter;
      return fullKeys.has(key) || (matches.get(key)?.publicOnly && shared.has(completed));
    });
    // #2614: saved at a size that may be larger than this one, they are fitted again, once, to this one (`fitting`).
    // ponytail: a chapter saves them in story order, not how close each was, so a lowered size keeps the earliest that
    // fit rather than the closest. Ceiling: a tenth of the size, one refit per lowering. Upgrade path: save them
    // closest first, and send them in story order.
    for (const completed of earlier) {
      const { key } = completed.chapter;
      const match = matches.get(key);
      if (match?.index === undefined) continue;
      // Editing a summary can move every chunk. Use the revised summary whole if it fits, never a stale index.
      if (match.fingerprint !== fingerprintOf(source(completed).summary)) matches.delete(key);
      else if (match.excerpt) usePassage(completed);
    }
    if (fitting || sent(earlier) > ceiling) earlier = fitted(earlier);
  } else if (chooseBy) {
    // #2676 (see the header): the ones set at a planned place the story has been to, read only when there is one.
    const planned = new Set(savedPlaceKeys(world, places ?? []));
    const setThere = async (list: readonly Completed[]) => {
      if (!world || !planned.size) return [];
      const there = await Promise.all(
        list.map(({ chapter }) => wasSetAt(deps.store, runId, chapter, planned, world.places)),
      );
      return list.filter((_, at) => there[at]);
    };
    // #3124: a hangout continues no character's chapters, so the earlier stories and hangouts with the friends who come
    // go first instead: the ones set at its place, then each friend's newest in turn, so none is crowded out.
    const theirs = friends.flatMap((friend) =>
      candidates
        .filter((completed) => withFriend(completed, friend))
        .reverse()
        .map((completed, nth) => ({ completed, nth })),
    );
    const there = new Set(await setThere([...new Set(theirs.map(({ completed }) => completed))]));
    theirs.sort((a, b) => Number(there.has(b.completed)) - Number(there.has(a.completed)) || a.nth - b.nth);
    // #2643: during a character's own chapters (route, repair, Character Stories, bond stories, friend rank/make-up
    // stories), always prioritize his earlier condensed character chapters newest first inside the 10% recall budget
    // before semantic recall fills any remaining room, even without embeddings or an overlapping topic.
    const ownPrioritized = continuesOwner
      ? candidates.filter((completed) => isOwnCharacterChapter(completed, continuesOwner)).reverse()
      : [...new Set(theirs.map(({ completed }) => completed))];
    // The friends' ones are offered too, so that one too long for the room can go in as its closest passage.
    const ownSet = new Set(continuesOwner ? ownPrioritized : []);
    const offered = candidates.filter(
      (completed) =>
        !ownSet.has(completed) && (led(completed) || (continues === "main" && completed.chapter.kind === "main")),
    );
    atPlace = there;
    let semantic: Completed[] = [];
    if (deps.recall && offered.length) {
      // How the previous chapter ended, its last scene's last words, with what the chapter is about.
      const ending = lastWords(scenes.at(-1) ?? "", ENDING_WORDS);
      atPlace = new Set([...there, ...(await setThere(offered))]);
      // #2615: under the wait for the query's vectors every choice by meaning has (queryDeadline), so a slow embedder
      // never holds the plan up: past it, none is chosen.
      const wait = deadline ?? queryDeadline(recall.signal);
      const chosen = await wait.by(
        deps.recall.choose(runId, {
          query: [...chooseBy, ending]
            .map((part) => part.trim())
            .filter(Boolean)
            .join("\n"),
          candidates: offered.map(source),
          // #2615: every one close enough, with no count; the room decides how many go (fitted).
          max: offered.length,
          ...(atPlace.size
            ? { boost: ({ completed }: { completed: Completed }) => (atPlace.has(completed) ? PLACE_RECALL_BONUS : 0) }
            : {}),
          signal: wait.signal,
          debugMode: debugMode === true,
          label: "recall",
        }),
      );
      // Prefer the current lead among close matches without letting unrelated chapters pass the similarity floor.
      const specific = specificMatches(chooseBy, chosen);
      const priority = ({ completed, score, key }: (typeof chosen)[number]) =>
        (score ?? 0) + (led(completed) ? 0.1 : 0) + (specific.has(key) ? 0.15 : 0);
      semantic = chosen
        .sort((a, b) => priority(b) - priority(a))
        .map(({ completed, summary, piece }) => {
          const { key } = completed.chapter;
          if (piece !== undefined) matches.set(key, { key, index: piece, fingerprint: fingerprintOf(summary) });
          return completed;
        });
    }
    if (ownPrioritized.length || semantic.length) {
      // Chosen and fitted once, here (fitted); the chapter's scenes send exactly these (`recalled`).
      earlier = fitted([...new Set([...ownPrioritized, ...semantic])]);
    }
  }
  const overview = storySoFar(earlier);
  // #2615 (`apart`, see the header): P17 and the group chat choose earlier chapters by their newest messages, under the
  // wait their small memories took, and rank them with those memories (`pinned`), closest first, in the room of what
  // is recalled by meaning: what the story so far as sent leaves of `ceiling`. They go after the cached part.
  // ponytail: the query is embedded twice, for the small memories and then for these, under the one deadline; the
  // upgrade path is the index's choose taking the query's vectors.
  const query = recall.apart ? recallQueryText(recall.query) : "";
  const apartChosen =
    deadline && deps.recall && query && candidates.length && !deadline.signal.aborted
      ? await deadline.by(
          deps.recall.choose(runId, {
            query,
            candidates: candidates.map(source),
            // Every one close enough, with no count: the room decides how many go (apart, below).
            max: candidates.length,
            signal: deadline.signal,
            debugMode: debugMode === true,
            label: "recall",
          }),
        )
      : [];
  type Offer = { score?: number; item?: RecallItem; completed?: Completed };
  const offers: Offer[] = [
    ...(result?.pinned ?? []).map((item) => ({ score: item.score, item })),
    ...apartChosen.map(({ completed, score, piece }) => {
      const { key } = completed.chapter;
      if (piece !== undefined) matches.set(key, { key, index: piece });
      return { score, completed };
    }),
  ].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const details = (items: readonly RecallItem[] = []) =>
    items.map(({ id, title, content }) => ({ id, kind: "recall", title, content })).reverse();
  /** #2430, #2615 (`apart`): the older memories chosen by meaning, then the earlier chapters, each in story order. */
  const apartContext = (kept: ReadonlySet<Offer>) => {
    const memories = [...kept].flatMap(({ item }) => (item ? [item] : [])).sort((a, b) => a.order - b.order);
    const chapterBlocks = inStoryOrder(
      new Set([...kept].flatMap(({ completed }) => (completed ? [completed] : []))),
    ).map((completed) => ({ order: completed.order, text: inDetail(completed) }));
    return contextOf(
      { overview: "", details: details(memories), maxContext: result?.maxContext ?? null },
      chapterBlocks,
      chapterBlocks,
    );
  };
  const room = ceiling - alone;
  const apart = keptWhile(
    offers,
    (kept) => estimateTextTokens(apartContext(kept).text) <= room,
    ({ completed }) => !!completed && usePassage(completed),
  );
  if (apart.size < offers.length) {
    deps.runtime?.logger.debug(
      "[otome-forge] Recalled by meaning: kept %d of the %d memories and chapters chosen, within %d tokens",
      apart.size,
      offers.length,
      room,
    );
  }
  const recalls = details(result?.recalls);
  const context = storyContext(
    { overview, details: recalls, maxContext: result?.maxContext ?? null },
    [...previous, ...sideBlocks, ...others],
    [...full, ...earliestScenes],
    summaries,
  );
  // #2430 (`apart`): the older memories chosen by meaning, a context of their own after the cached part; #2615: with
  // the earlier chapters chosen by meaning after them, in story order, which give way first at the floor.
  if (apart.size) context.recalls = apartContext(apart);
  if (earlier.length) {
    // Older versions read every key in recalled as a full summary. Keep public-only choices separate,
    // including single-piece summaries, so a downgrade cannot expand them into private text.
    context.recalled = earlier.filter((completed) => !shared.has(completed)).map(({ chapter }) => chapter.key);
    const pieces = earlier.flatMap((completed) => {
      const { key } = completed.chapter;
      const match = matches.get(key);
      return shared.has(completed) ? { ...match, key, publicOnly: true } : (match ?? []);
    });
    if (pieces.length) context.recallPieces = pieces;
  }
  if (earlier.some((completed) => atPlace.has(completed))) context.byPlace = true;
  if (settled) context.settled = true;
  if (unread || (memory && (!result || result.poolFailed))) context.unread = true;
  context.memoryTokens = memoryTokens;
  if (previousKey) context.previous = previousKey;
  // Only a pool that was read: one that failed sends none, and is chosen again on the next call.
  if (chapterPool && result && !result.poolFailed) context.memories = recalls.map(({ id }) => id).reverse();
  // The hand-off (see the header): only from a bond story, and only when nothing but his side, a figurine or a birthday
  // scene came after it.
  const newest = chapters.filter(({ chapter }) => !chapter.hisSide && !isFigurineOrBirthday(chapter.key)).at(-1);
  if (continues === "main" && lastStory?.chapter.bond && lastStory === newest && lastStoryKey) {
    context.handOff = lastStory.chapter.title || lastStory.chapter.key;
  }
  // Only an individual may read their notebook. A chapter plan can have a single lead but its
  // shared context survives into scenes with a different cast. Keep the notes on the live side.
  const extra = story.state
    ? await continuity(deps.store, runId, story.state, chapters, saved, viewer, memoryTokens)
    : [];
  if (result?.evidence) {
    if (sceneCast) {
      context.evidence = forgeMemoryContext(
        { details: [result.evidence], maxContext: context.maxContext },
        { renderMemory },
      );
    } else extra.push(result.evidence);
  }
  return fitStoryMemory(withContinuity(context, extra, !!cached || !!recall.apart));
}

/**
 * #2676 (see the header): the story context a plan's chapter saves (its `recalled`, and its `context` where it saves
 * one), once the plan names its places (`places`, as RecallTextOptions has them): `first`, read with `options` for the
 * plan, or when one of those places is one the story has been to, the one chosen again with them, if an earlier chapter
 * set there is among those it recalls and the list differs. `first` too when `options` already had the places (a date's
 * own place, known before its plan).
 */
export async function recallAtPlaces(
  deps: Parameters<typeof recallText>[0],
  runId: string,
  options: RecallTextOptions,
  first: StoryContext,
  places: ReadonlyArray<string | undefined>,
): Promise<StoryContext> {
  if (!options.chooseBy || options.places) return first;
  const world = await deps.store.readDoc(worldId(runId), normalizeWorld).catch(() => null);
  // A plan cancelled meanwhile is not saved, as it would not have been before this second choice, place or none.
  options.signal?.throwIfAborted();
  if (!savedPlaceKeys(world, places).length) return first;
  const placed = await recallText(deps, runId, { ...options, places });
  options.signal?.throwIfAborted();
  // Ranking by place can change which chapter was excerpted even when the keys did not change.
  const same =
    JSON.stringify([placed.recalled, placed.recallPieces]) === JSON.stringify([first.recalled, first.recallPieces]);
  return placed.byPlace && !same ? placed : first;
}
