// Otome Hearth: private story memory
// The kit's createForgeStoryMemory, wired to Otome's documents and generation core:
// - `${R}:memory` holds the kit's store (records, overview, checkpoints, status), revision-checked. A write for a run
//   that no longer exists is refused, and one that lands just after the run's delete is removed again.
// - Sources come from S/memory/sources.ts. Every chapter is summarized and folded into the shared overview
//   (S/story/canon.ts: main, route and repair chapters are the kit's `chapter`, dates and Character Stories its
//   `character-story`). A love interest's own source (audience [li]) reaches a prompt beyond the overview, as a recall
//   or recent canon, only for that love interest's own reader or a scene whose cast includes them (but the last
//   Character Story in the storyline chapters' prompts, below). A `chat` (a phone session, a Snapshot, a Read Him
//   set, a Tarot reading, a Claw round, a Kitty Cards game, and #2572 a letter left at her home and a Cook together
//   round) stays out of the overview. Recall always says who is present: a call that names neither `cast` nor `reader`
//   recalls as a scene with nobody in it, so no private source can reach it by omission. Care data is never a source.
// - Recall hands no recent canon to a story prompt: every story prompt reads the saved timeline and summaries itself
//   (S/memory/timeline.ts savedStory), in every phase, and sends each chapter the timeline does not cover by its
//   summary, or in full while it has none (S/story/canon.ts recallText). From recall it takes the recall pool, the
//   phase and whether the memory lags, which queues the upkeep.
// - No context-size gate: whenever a connection can run the memory job, memory runs and
//   sends each request as it is, the summary prompt and the chapter. A model whose context is too small fails at its
//   provider: that is a failed summary, status `error` with the provider's own `message`, and it waits for Retry. A
//   model that reports a context too small for even the smallest piece of a summary (or of a condensing) fails the
//   same way with no call, its `message` saying so and its reason `context-too-small` (tooSmall), so the client shows
//   those words as Otome's own, not the connection's, and the player switches the connection. Only a run with no
//   connection for the job at all waits, which status reports (`noConnection`), with how many chapters have no
//   summary yet (`unsummarized`). A status the earlier gate saved reads as if no gate had been: `context-unknown` as
//   stale, so the next recall queues the upkeep, and a ready one without the readers it knew no context for.
// - Read Me (S/minigames/read-me.ts) is never a source: what the notebook holds beyond knowsAboutYou's newest entries
//   joins the recall pool live on each recall (S/prompts.ts notebookMemories), so a deleted entry never comes back.
// - Summaries run on job `compress` on the background lane. `maintain` queues one job per run on the background
//   queue, which holds the compress connection's background admission slot for the whole job (generateJson with lane
//   "background"); a second call while it waits or runs makes the job go round once more. Every summary prompt ends its
//   system message with the `summary` content contract and SUMMARY_WORDING, an overview fold's with OVERVIEW_WORDING
//   too: the overview is the story's timeline told as a recollection, which "What happened so far…" shows as written.
//   An overview saved in an earlier form is read as none, so the next maintenance folds it again (OVERVIEW_STYLE).
//   The knowledge boundary is left out: the summarizer writes no character's words.
// - The player's Retry (maintain's `retry`) is their own request, so its job runs under foreground admission
//   (S/background-queue.ts): it runs at once even while they read, and status gives its outcome, done or failed again.
//   Under background admission it waited for a connection idle for 30 s, which while the player reads may be never,
//   and status stayed `pending` all that time. Upkeep queued by itself after a failed summary (a chapter's end, a
//   recall) still waits for that admission, so while it only waits status keeps the failure, with its Retry, which
//   then runs that job at once.
// - #2066, the timeline: the kit's overview is the story's timeline (S/memory/timeline.ts). Each chapter's summary
//   (the kit's detail record, written once, at most 1000 words by its prompt) is appended to it as it is folded in,
//   with no model call; only once the story so far as prompts send it passes the run's size for it (13k tokens at the
//   default, below) is everything but the newest entries condensed into about a third of that size in words (4,300 at
//   the default), and appending goes on: those entries stay apart, so a prompt that sends that chapter in full leaves
//   its summary out (#2091; the cases where it cannot are S/memory/timeline.ts's ponytail). The newest three stay
//   whole, or #2614 fewer where a head at its longest and they would not fit (S/memory/timeline.ts keptCount). The condensing goes in as few
//   calls as the memory model's own context allows when it reports one (a small one gets the oldest entries a few at a
//   time), else in one call: the timeline it condenses is bounded by its ceiling. Its size never follows the model's
//   context: the kit is given a fixed context (MEMORY_CONTEXT) for every job a connection can run, so its budget only
//   bounds a timeline that keeps failing to condense.
// - #2571, the memory size: the player chooses how many tokens of each story prompt
//   memory may use (`World.memoryTokens`, Settings → Connections; SH/memory.ts memoryBudget splits it). #2614: 65% is
//   the story so far (three quarters before): the timeline is condensed once it
//   passes it, its head is asked for and checked at `foldWords`, the condensing call's reply room grows with a longer
//   head (and so does the room each call must leave on a small context). Strict: the
//   story so far is measured as the storyline chapters' prompts send it, the last Character Story and the home scenes
//   not covered yet beside the timeline and its tags (S/story/canon.ts storyMeasure, `measureOf`), and a condensing
//   keeps no more of the newest summaries whole than fit there beside a head at its longest (S/memory/timeline.ts
//   keptCount), so it stays within 65% but for a head kept over its length (below). A timeline saved past 65% at the
//   size it has is owed one condensing from the update on, as any lowered size is (below). 10% is what is recalled by meaning
//   (long-term recall's chapters, S/story/canon.ts, and P17's and the group chat's small memories chosen by meaning).
//   25% is the recall pool's. Each is read from the run's world when it is needed (budgetOf), so a size saved meanwhile counts at
//   once: from the next prompt, and in a chapter in progress from its next scene once the upkeep has run (#2614,
//   S/story/beats.ts). A size changed in Settings queues the upkeep (S/routes/runs.ts), #2614 a lowered one as the
//   player's own request (`retry`: foreground admission, so it never waits for an idle connection): the kit folds only
//   a summary the timeline does not cover yet, so after each of its rounds a saved timeline past the run's size is
//   condensed where it stands, or, a head and the entries kept with nothing to condense, its head written for a larger
//   size shortened alone (condenseSaved), with no new summary to wait for. One that fails is a failed summary like any
//   other: status `error` with its message, and Retry runs it again; a size raised back clears it in the next round.
//   #2614: what it owes is one test (S/memory/timeline.ts owedAt), and a story prompt that finds the timeline owing
//   while its memory is ready queues the upkeep too (S/story/canon.ts recallText, `unlessQueued`), so an upkeep a
//   restart or a deactivation dropped still runs. A condensing whose replies all stay over the head's length keeps
//   the shortest when it still shortens the timeline (shortened), and that timeline then owes nothing at that size.
// - #2066, the recall pool: recall sends no ranked chapter details. Beside the timeline go the newest small memories
//   this prompt may know (every `chat` source, S/memory/sources.ts; Read Me notebook sets; and each date by its
//   summary), newest first within the run's size for them (5k tokens at the default), the oldest left out, and none
//   the prompt already lists in full (`listed`, P17's newest conversations). #2571: each is titled with where it falls
//   among the main chapters ("[Between chapters 3 and 4] …", S/story/canon.ts whereOf), from its story order and the
//   main chapters completed, worked out on each recall and never saved; a date or a Character Story carries its
//   chapter's tag already. A date (the kit's `character-story`) never joins the
//   timeline's text: it is its love interest's own, and until its summary is folded (the timeline covers it) it goes
//   in as recent canon, by its summary or in full while it has none (S/story/canon.ts). The pool is the same in every
//   phase. Long-term recall embeds the saved summaries apart from this: each upkeep job hands its run to
//   `afterUpkeep`, which indexes what is new (S/memory/recall-index.ts). #2430: it indexes the `chat` sources too, and
//   when the pool leaves some of those this prompt may know out, the few closest in meaning to its query (`recall`'s
//   choose, among all of them) go in first, then the newest as before, so an older small exchange with a love interest
//   comes back when the scene or message is about it. Their room is the pool's: the newest give way. A chapter's
//   saved `ids` keep them, as they keep the rest. No index, no embedding model or none close enough: the pool as before.
//   A prompt that caches the pool while its query changes from call to call (P17 and the group chat's, whose query is
//   the newest messages) asks for them `apart`: the pool stays the newest alone, the same through a conversation, and
//   the ones chosen it leaves out come back beside it (`pinned`), for the prompt to send after its cached part. #2615:
//   every one close enough, closest first with its score, for S/story/canon.ts to fit
//   in the tenth of the size recalled by meaning (SH/memory.ts memoryBudget's `recall`), ranked with the earlier
//   chapters chosen by the same messages; the pool keeps its whole quarter. The wait for the query's
//   vectors is capped (S/memory/recall-index.ts queryDeadline), whatever the embedder does with its signal, and P17 and
//   the group chat's earlier chapters chosen by meaning share it (`deadline`, S/story/canon.ts recallText).
//   A chapter's small memories (`pool`): a story chapter's scenes recall the pool for everyone in the chapter
//   (`cast`), chosen once and then sent as those exact memories (`ids`), so it never changes from scene to scene
//   (S/story/beats.ts saves them on the chapter). Each is titled with who knows it.
//   #2572, `untitled`: the Home note, Read Him, Read Me and a letter's own prompt send the newest of the pool by its
//   text alone, so each small memory's text names who did what. A letter left at her home is the one that does not
//   (it is his own words to her, and only its title says so): such a prompt's pool leaves letters out.
// - A Character Story, Moment or first-wear beat (also the kit's `character-story`, a `story-<itemId>` chapter) joins
//   the timeline in story order, as a route chapter does, titled and summarized as private to its love interest (love
//   interests must know what happened in them; as recalls they were often left out).
//   The Home note, Read Him and Read Me carry no timeline, so they ask for them as recalls too (`ownStories`). The
//   storyline chapters' plans and scenes also get the last one beside the timeline, whoever is in them, by its summary
//   or in full while it has none, under a heading that says it is private between the protagonist and its love
//   interest (#2126, S/story/canon.ts recallText `lastStory`): one led by another love interest no longer waits for
//   its summary to be folded, and no longer contradicts it.
//   ponytail: a run whose memory waits for Retry (a failed summary) when it moves to a new overview form sends its
//   summaries as recent canon, the oldest giving way, until Retry rebuilds it: the kit holds every failure for
//   Retry. The upgrade path is a form change that queues its rebuild whatever the saved status.
// - Every summary and condensing call gets at least 10240 tokens of reply room for thinking models (the connection's
//   own cap when it is lower); a chapter too long for the context the memory model reports is summarized in pieces
//   (fitsSummary), and one for a model that reports none goes whole.
// - #3227: the wedding is one of the romantic firsts a chapter's summary reports, and after them it reports each child of
//   a love interest and the protagonist not recorded yet (S/prompts.ts childrenAsk, S/memory/firsts.ts keepChild).
// - #2673, promises and plans: a chapter's summary, each piece of it, also reports right
//   after those the promises and plans made in it between a love interest and the protagonist and which
//   open ones it keeps or breaks (S/prompts.ts promisesAsk, measured by fitsSummary with the rest), in the same call.
//   It is shown by id only the newest open ones it may close (closablePromises, at most RECENT_LEDGER): all of its own
//   love interest's for his own source (its audience: a date, his route or repair chapter, his Character Story), only
//   the shared ones (made in a main chapter) for any other, a friend's story included. Each piece's answer is saved
//   before the next piece is asked (recordPromises) in `ledgers.promises` (S/schemas/state.ts); one made in his own
//   chapter is his alone, as its ledger lines are (S/prompts.ts knownRows). A chat source has no summary call, so
//   Messages never record one.
// - #2675, the player's own words: Settings → Connections saves a summary the player
//   edited (`edit`, S/memory/timeline.ts editedSummary), no pinning. A record is never summarized again and the kit's
//   keepFirstCanon keeps its fingerprint, which the edit leaves alone, so a chapter's edit stands through every upkeep,
//   Retry and rebuild of the timeline (a rebuild folds the records as saved); Otome never replaces a completed
//   chapter's record. The condensed head is no record: the next condensing (or a rebuild) writes it again from what it
//   holds, the edit included, so an edit of it lasts until then. An edit whose timeline the kit would not keep
//   (`fitsKit`: past its overview budget, a tenth of MEMORY_CONTEXT, by its own measure) is refused (`too-long`) with
//   nothing saved, since the kit would rebuild that timeline from the records and drop the edit. It is refused (`busy`)
//   while the run's upkeep job runs or a rebuild is under way, since either writes back a timeline it read before the
//   edit; a job that only waits in the queue has read nothing yet. The check comes after the edit reads the document,
//   and its write is revision-checked: a job that starts in between writes its pending status before it reads what it
//   folds, so either that write lands first and the edit's fails (read again, it finds the job running), or the edit
//   lands first and the job reads it. A saved edit asks the recall index to index again (`afterUpkeep`), which
//   re-embeds the summary whose text changed. A chapter in progress keeps the story context its plan saved, as for any
//   memory change.
import { estimateTextTokens } from "@forge-kit/shared-token-estimator.mjs";
import {
  createForgeStoryMemory,
  forgeStoryMemoryText,
  type ForgeMemorySource,
  type ForgeMemoryStatus,
  type ForgeRecallOptions,
  type ForgeRecallResult,
} from "@forge-kit/story-memory.mjs";
import type { CapabilityRuntimeHost } from "@marinara-engine/shared";
import { z } from "zod";
import { memoryBudget } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import { createBackgroundQueue, type BackgroundQueue } from "../background-queue.js";
import {
  ROMANTIC_FIRSTS,
  SUMMARY_WORDING,
  childrenAsk,
  closablePromises,
  notebookMemories,
  otomeContentContract,
  promisesAsk,
  romanticFirstsAsk,
  timelineFoldMessages,
  timelineShortenMessages,
  withRules,
} from "../prompts.js";
import { OUTPUT_FLOOR, generateJson, promptRoom, resolveConnectionId, type OtomeMessage } from "../generation.js";
import { isLetterSource } from "../hearth/letters.js";
import {
  OTOME_FORGE_PACKAGE_ID,
  isItemStoryKey,
  mainChapterNumber,
  memoryId,
  playerId,
  runDocTarget,
  stateId,
  unitId,
  worldId,
} from "../ids.js";
import { STATE_LIMITS, clipText, keepPromises, normalizeState, readCastUnits } from "../schemas/state.js";
import { normalizePlayer } from "../schemas/player.js";
import { normalizeUnit } from "../schemas/unit.js";
import { normalizeWorld } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";
import { latestMain } from "../state/rewards.js";
import { sharedEvidence, type EvidenceQuery } from "./evidence.js";
import { keepChild, keepFirst } from "./firsts.js";
import { LEARNED_ASK, learningCheck } from "./knowledge.js";
import { PUBLIC_EVENTS_ASK } from "./public.js";
import { mayKnow, storyMeasureOf, storyOrderAt, tagText, whereOf, type StorySource } from "../story/canon.js";
import {
  MEMORY_RECALL_MARGIN,
  PLAN_RECALL_MARGIN,
  PLAN_RECALL_MAX,
  memoryKey,
  memoryText,
  queryDeadline,
  recallQueryText,
  type QueryDeadline,
  type RecallIndex,
} from "./recall-index.js";
import { readMemorySources } from "./sources.js";
import {
  OVERVIEW_STYLE,
  cleanSummary,
  editedSummary,
  foldedPart,
  headTokens,
  keptCount,
  keptPart,
  owedAt,
  parseTimeline,
  renderTimeline,
  savedMeasure,
  savedStory,
  serializeTimeline,
  type Measure,
  type Timeline,
  type TimelineEntry,
} from "./timeline.js";

/**
 * The reply room of every summary and condensing call: thinking models reason before they
 * write, so this is never sized from the summary's word limit, which the prompt states.
 */
const SUMMARY_OUTPUT_TOKENS = 10240;
/**
 * The least reply room of a timeline-condensing call. At the default memory size it writes about 5000 words of JSON,
 * five times a chapter summary, and a thinking model (Claude Opus 5.5) spends its thinking from the same room: with
 * only SUMMARY_OUTPUT_TOKENS it was cut off every time ("the reply was cut"). A model whose context is smaller still
 * gets what its context leaves (generation.ts fitPrompt), as before.
 */
const TIMELINE_OUTPUT_TOKENS = 24576;
/**
 * #2571: the reply room of a condensing call whose head may run to `foldWords` words: the same room a word as the
 * default's (about 4.9 tokens), so a larger memory size's longer head is not cut off; never under the floor.
 */
export const timelineOutputTokens = (foldWords: number) =>
  Math.max(TIMELINE_OUTPUT_TOKENS, Math.round(foldWords * 4.9));
/**
 * The context the kit is told every reader has (#2066). The kit sizes its overview at a tenth of it, so the timeline's
 * size never follows the model; the timeline's own ceiling keeps it within the run's size for the story so far (19.5k
 * at the largest memory size), and this only bounds one that keeps failing to condense.
 * ponytail: a fixed stand-in for the kit's context-sized budget. The upgrade path is a kit option for a fixed budget,
 * which needs a Gacha Forge re-sync.
 */
const MEMORY_CONTEXT = 400_000;

/**
 * #2675: whether the kit keeps memory `data`'s timeline, by its own test (overviewFits in sources/forge-kit/
 * story-memory.mjs: the overview under its heading within a tenth of the context it is told, MEMORY_CONTEXT). One it
 * does not keep is rebuilt from the records (see the header).
 */
const fitsKit = (data: { overview?: unknown }) => {
  const content = (data.overview as { content?: unknown } | null | undefined)?.content;
  return (
    typeof content !== "string" ||
    estimateTextTokens(forgeStoryMemoryText({ overview: content })) <= Math.floor(MEMORY_CONTEXT * 0.1)
  );
};

// `firsts`, #3227 `children` and #2673 `promises` come only with a chapter summary that asked for them
// (romanticFirstsAsk, childrenAsk, promisesAsk); anything else in them is ignored.
const SummarySchema = z.object({
  summary: z.string().min(1),
  firsts: z.unknown().optional(),
  children: z.unknown().optional(),
  promises: z.unknown().optional(),
  learned: z.unknown().optional(),
});

/** The longest failed summary's message kept on the status: a proxy's error page can be long. */
const FAILURE_CHARACTERS = 2000;

/**
 * A failed summary's reason and message when the memory model's context holds not even the smallest request of `task`
 * (see the header): Otome's own words, which the client shows without "The connection said".
 */
const tooSmall = (maxContext: number, task: "write a summary" | "condense the story's timeline") => ({
  reason: "context-too-small",
  message: `The Memory connection's model (${maxContext.toLocaleString("en-US")} tokens of context) is too small to ${task}. Choose a connection with a larger context.`,
});

/** About how many words a condensed head of `tokens` estimated tokens holds, as the shortening and the status say it. */
const headWords = (tokens: number) => Math.round(tokens / 1.35);
/**
 * How many times a condensed head longer than S/memory/timeline.ts headTokens goes back to be shortened. Still
 * over, the condensing fails as a summary does, with Otome's own words (timelineTooLong), and nothing of it is saved;
 * #2614: unless one of its replies is shorter than the timeline it condenses, which is kept (shortened).
 */
const SHORTEN_PASSES = 3;

/**
 * A condensing still over its head's length (headTokens) after its shortenings, with no reply shorter than the timeline
 * it condenses: Otome's own words (see tooSmall).
 */
const timelineTooLong = (tokens: number, foldWords: number) => ({
  reason: "timeline-too-long",
  message: `The Memory connection's model condensed the story's timeline and shortened it ${SHORTEN_PASSES} times, but it still came back at about ${headWords(tokens).toLocaleString("en-US")} words, past the ${foldWords.toLocaleString("en-US")} it may keep, so nothing was saved. Retry to ask again, or choose a stronger model for Memory.`,
});

/** How many characters of its source a detail request carries (the kit's `range`); a piece of one is the smallest. */
const pieceLength = (request: SummaryRequest) => {
  const { source } = JSON.parse(request.messages.at(-1)?.content ?? "{}") as {
    source?: { range?: { from: number; to: number } };
  };
  return source?.range ? source.range.to - source.range.from : Number.POSITIVE_INFINITY;
};

type SavedForm =
  | {
      overview?: unknown;
      overviewStyle?: unknown;
      legacyOverview?: unknown;
      status?: { phase?: unknown; unknownReaders?: unknown; retryable?: unknown; reason?: unknown };
    }
  | null
  | undefined;

/**
 * The saved memory as the kit reads it: an overview of an earlier form (S/memory/timeline.ts OVERVIEW_STYLE) counts as
 * none, and is kept aside. A status the earlier context gate saved (see the header) reads as memory behind; a ready
 * one loses the readers that gate knew no context for, which the kit would read as waiting for setup with no upkeep
 * owed to clear it.
 */
const currentForm = (data: unknown) => {
  const saved = data as SavedForm;
  const earlier = !!saved?.overview && saved.overviewStyle !== OVERVIEW_STYLE;
  // A story whose memory waited for Retry when its form changed rebuilds by itself, as every other one does.
  const form: SavedForm = earlier
    ? {
        ...saved,
        overview: null,
        legacyOverview: saved!.overview,
        ...(saved!.status?.phase === "error"
          ? { status: { phase: "stale", retryable: true, reason: "not-prepared" } }
          : {}),
      }
    : saved;
  const status = form?.status;
  if (status?.phase === "context-unknown")
    return { ...form, status: { phase: "stale", retryable: true, reason: "not-prepared" } };
  if (status && "unknownReaders" in status) {
    const { unknownReaders: _gate, ...rest } = status;
    return { ...form, status: rest };
  }
  return form ?? null;
};

/**
 * The memory as the kit writes it: one with an overview carries its form. The earlier overview is let go only
 * once the rebuild's status is ready, so `legacyOverview` says a rebuild is under way through all of its folds
 * (S/memory/timeline.ts savedStory `rebuilding`); What happened so far… shows the new timeline as soon as it has one.
 */
const stampedForm = (data: unknown) => {
  const saved = data as SavedForm;
  if (!saved?.overview) return data;
  if (saved.legacyOverview && saved.status?.phase !== "ready") return { ...saved, overviewStyle: OVERVIEW_STYLE };
  const { legacyOverview: _earlier, ...rest } = data as Record<string, unknown>;
  return { ...rest, overviewStyle: OVERVIEW_STYLE };
};

export type MemoryRuntime = Pick<
  CapabilityRuntimeHost,
  | "languageModels"
  | "json"
  | "logger"
  | "isDebugAgentsEnabled"
  | "integrations"
  | "persistence"
  | "resolveEmbeddings"
  | "resources"
>;

export interface OtomeMemoryDeps {
  runtime: MemoryRuntime;
  store: Pick<OtomeStore, "readDoc" | "listRun" | "version" | "updateDoc">;
  /** The package's background lane; without one the memory makes its own (and disposes it). */
  background?: BackgroundQueue;
  /** Every canonical source of a run; S/memory/sources.ts by default, kept until the store writes (tests pass their own). */
  readSources?: (runId: string) => Promise<ForgeMemorySource[]>;
  /**
   * Called once each upkeep job ends, and #2675 after the player edits a summary, so new and changed summaries are
   * indexed for long-term recall (S/memory/recall-index.ts).
   */
  afterUpkeep?: (runId: string) => void;
  /** #2430: long-term recall's index, which chooses older small memories by meaning (see the header). */
  recall?: Pick<RecallIndex, "choose">;
}

/** A chapter's small memories (see the header): the pool for `cast`, or exactly `ids` of it, in their order. */
export interface RecallPoolOptions {
  cast: readonly string[];
  ids?: readonly string[];
  /**
   * #2614: `ids` were chosen at a larger memory size than the run's now: only those of them that fit its quarter, newest
   * first, as the pool fills (S/story/beats.ts saves them on the chapter).
   */
  fit?: boolean;
}

export type OtomeRecallOptions = ForgeRecallOptions & {
  /** A local lookup for one participant, separate from the chapter-wide pool. */
  evidence?: EvidenceQuery;
  pool?: RecallPoolOptions;
  debugMode?: boolean;
  /**
   * #2430: the memories chosen by meaning come back apart (`pinned`), the pool the newest alone (see the header); #2615:
   * every one close enough, closest first, which the caller fits in the room of what is recalled by meaning.
   */
  apart?: boolean;
  /** #3132: a chapter's plan asks, so its older memories are chosen a little wider (PLAN_RECALL_MARGIN). */
  planning?: boolean;
  /** #2572: the caller sends a memory's text without its title, so its pool holds no letter (see the header). */
  untitled?: boolean;
  /** #2615: the prompt's wait for its query's vectors, when it chooses something else by meaning under it too. */
  deadline?: QueryDeadline;
};

export interface OtomeMemory {
  /**
   * The kit's recall. Without `reader` or `cast`, recall as a scene with no love interest present. With `pool`, the
   * recall pool is that chapter's (see the header).
   */
  recall(options: OtomeRecallOptions): Promise<OtomeRecallResult>;
  /**
   * Queues maintenance (summaries, overview, recall vectors) on the background lane. False when the run has no world
   * or no connection to summarize with; true once queued, or folded into the job already waiting or running. `retry`:
   * the player's Retry, which never waits for an idle connection (see the header). `unlessQueued` (#2614, a recall
   * that finds the timeline past the run's size): nothing while a job for the run waits or runs, so a recall made
   * during one never sends it round again.
   */
  maintain(options: { runId: string; debugMode?: boolean; retry?: boolean; unlessQueued?: boolean }): Promise<boolean>;
  /**
   * The kit's status, `pending` while a maintenance job is queued or running (see OtomeMemoryStatus), except a failure
   * whose upkeep only waits for background admission, which stays the failure (see the header).
   */
  status(runId: string): Promise<OtomeMemoryStatus>;
  /**
   * #2675: saves the player's `text` (trimmed, not empty) for the saved summary `key` (S/memory/timeline.ts
   * editedSummary): "saved", then indexed again; "missing" when the memory holds no such summary; "busy" while the run's
   * upkeep job runs or a rebuild is under way; "too-long", nothing saved, when the timeline it leaves is past what the
   * kit keeps (see the header).
   */
  edit(runId: string, key: string, text: string): Promise<"saved" | "missing" | "busy" | "too-long">;
  /** Stops the run's maintenance and drops what it was doing (a deleted run). */
  invalidate(runId: string): void;
  dispose(): void;
}

/**
 * The kit's status (phase `error` is a failed summary, which waits for Retry), with what the client shows beside it
 * (see the header): the failed call's own `message` (or tooSmall's, with no call, and its reason `context-too-small`),
 * whether no connection can write summaries, and how many chapters (the story's own and its side stories) have no
 * summary yet, when the run's sources can be read.
 */
export type OtomeMemoryStatus = ForgeMemoryStatus & {
  message?: string;
  noConnection: boolean;
  unsummarized?: number;
};

/** What the kit passes to summarize and fitsSummary. */
export interface SummaryRequest {
  runId: string;
  kind: string;
  messages: OtomeMessage[];
  tokenBudget?: number;
  debugMode?: boolean;
  signal?: AbortSignal;
}

/** What a summary or condensing call is made for: its run, with the request's debug mode and signal. */
type SummaryCall = Pick<SummaryRequest, "runId" | "debugMode" | "signal">;

/** A run's compress connection, its model's limits, and the rules each summary prompt ends its system message with. */
export interface SummaryJob {
  connectionId: string;
  maxContext: number | null;
  maxOutputTokens: number | null;
  rules: string;
}

/**
 * The reply room a summary needs: SUMMARY_OUTPUT_TOKENS, the connection's output cap when that is lower, and never under
 * OUTPUT_FLOOR, even when the cap is lower still. generateJson itself would send such a call with only the cap as its
 * floor, so on a connection capped below 8192 summary pieces are just cut smaller than strictly needed.
 */
const summaryReserve = (maxOutputTokens: number | null) =>
  Math.max(OUTPUT_FLOOR, Math.min(SUMMARY_OUTPUT_TOKENS, maxOutputTokens || Number.POSITIVE_INFINITY));

/** One small memory beside the timeline (#2066's recall pool), in story order. */
export interface RecallItem {
  id: string;
  title: string;
  content: string;
  order: number;
  /**
   * Where it falls, on its own ("[Between chapters 3 and 4]"; a chapter's own tag, S/story/canon.ts storyTags), for a
   * reader that drops the title, which opens with it too.
   */
  tag?: string;
  /** #2615: how close in meaning one `pinned` is to its query (S/memory/recall-index.ts choose). */
  score?: number;
}

/**
 * The kit's recall without its recent canon (a story prompt reads the saved story itself, see the header), and the
 * small memories that go beside the timeline.
 */
export type OtomeRecallResult = Omit<ForgeRecallResult, "recent"> & {
  recalls?: RecallItem[];
  evidence?: ReturnType<typeof sharedEvidence>;
  /** With `apart` (#2430), the older memories chosen by meaning that the pool leaves out, in story order. */
  pinned?: RecallItem[];
  /** The recall pool could not be read: it is empty this once (a chapter's is chosen again next time). */
  poolFailed?: true;
};

/**
 * readMemorySources, kept per run until the store writes anything. The kit reads every source before each paid summary
 * piece and twice per recall; on a 20-chapter world one read is ~300 documents and 2.5 MB, and a first summary pass
 * made ~300 of them. Sources come only from documents the store writes, so while its version has not moved
 * since a read began, that read is still current.
 * ponytail: any write drops every run's sources, and a change made around the store (a profile restore) shows after
 * the next write. A source that already has a record keeps that first record (the kit's keepFirstCanon); only canon
 * with no record yet is read again and summarized. Upgrade path: a version per run.
 */
export function keptSources(store: Pick<OtomeStore, "readDoc" | "listRun" | "version">) {
  let kept = { version: -1, runs: new Map<string, Promise<ForgeMemorySource[]>>() };
  return (runId: string): Promise<ForgeMemorySource[]> => {
    const version = store.version();
    if (kept.version !== version) kept = { version, runs: new Map() };
    const { runs } = kept;
    const stored = runs.get(runId);
    if (stored) return stored;
    const sources = readMemorySources(store, runId);
    runs.set(runId, sources);
    sources.catch(() => runs.get(runId) === sources && runs.delete(runId));
    return sources;
  };
}

export function createOtomeMemory({
  runtime,
  store,
  background,
  readSources = keptSources(store),
  afterUpkeep,
  recall: recallIndex,
}: OtomeMemoryDeps): OtomeMemory {
  const documents = runtime.persistence.documents;
  const queue = background ?? createBackgroundQueue(runtime);
  /** The summary job of each run whose maintenance is running, so its summaries resolve the connection once. */
  const running = new Map<string, SummaryJob>();
  const maintainKey = (runId: string) => `${memoryId(runId)}#maintain`;
  /** Runs whose maintenance was asked for again while their job waited or ran, with whether one asked in debug mode. */
  const again = new Map<string, boolean>();
  /** Why each run's summary failed this round (the call's own message, or tooSmall), for the kit's next error status. */
  const failures = new Map<string, { message: string; reason?: string }>();
  /**
   * A condensing's last reply, kept by run and by what it was condensed from, so a Retry
   * after a failed shortening goes on from that reply instead of condensing again. Kept only until the server restarts.
   */
  const condenseDrafts = new Map<string, { from: string; head: string }>();
  let disposed = false;

  const runExists = async (runId: string) => !!(await documents.getById(OTOME_FORGE_PACKAGE_ID, worldId(runId)));

  /**
   * #2571: the run's memory sizes (SH/memory.ts memoryBudget), read from its world each time they are needed, so a size
   * saved in Settings counts from the next summary, recall or condensing on. A world that cannot be read has the default.
   */
  const budgetOf = async (runId: string) =>
    memoryBudget((await store.readDoc(worldId(runId), normalizeWorld).catch(() => null))?.memoryTokens);

  /**
   * #2614 (strict 65%): the story so far as the run's prompts send it (S/story/canon.ts storyMeasure), the measure the
   * upkeep condenses by and every story prompt reads its timeline with; the timeline as saved when the story cannot be
   * read.
   */
  const measureOf = (runId: string) => storyMeasureOf(store, runId).catch((): Measure => savedMeasure);

  async function summaryJob(runId: string): Promise<SummaryJob | null> {
    const world = await store.readDoc(worldId(runId), normalizeWorld);
    const connectionId = resolveConnectionId(world, "compress");
    if (!world || !connectionId) return null;
    const model = await runtime.languageModels.resolveForRequest({ connectionId }).catch(() => null);
    const lis = (await readCastUnits(store, runId)).map((unit) => ({ name: unit.name }));
    return {
      connectionId,
      maxContext: model?.maxContext ?? null,
      maxOutputTokens: model?.maxOutputTokens ?? null,
      rules: `${otomeContentContract({ world, lis, kind: "summary" })}\n${SUMMARY_WORDING}`,
    };
  }

  /**
   * What a chapter summary request also asks now: the cast's romantic firsts not recorded yet ("" once every one is),
   * #3227 their children not recorded yet, then #2673 the promises, with the newest open ones its source may close
   * (closablePromises: all of its own love interest's, by the source's audience, else only the shared ones), whose ids
   * are the only ones its reply may close.
   */
  async function asksOf(request: SummaryRequest, job: SummaryJob) {
    const { runId } = request;
    const state = await store.readDoc(stateId(runId), normalizeState);
    const units = state ? await readCastUnits(store, runId, state) : [];
    const input = JSON.parse(request.messages.at(-1)?.content ?? "{}") as {
      source?: { id?: string; content?: string };
    };
    const sourceId = input.source?.id;
    const source: StorySource | undefined = sourceId
      ? (await readSources(runId)).find((candidate) => candidate.id === sourceId)
      : undefined;
    const open = state ? closablePromises(state, units, source?.audience?.[0]) : [];
    const firsts = state ? romanticFirstsAsk(units, state) : "";
    const children = state ? childrenAsk(units, state) : "";
    const promises = state && sourceId ? promisesAsk(units, open) : "";
    const events = sourceId && mainChapterNumber(sourceId) !== null ? PUBLIC_EVENTS_ASK : "";
    const asks = [events, firsts, children, promises].filter(Boolean).join("\n");
    const base = { units, sourceId, source, open, firsts, children, promises };
    if (source?.witnesses?.length && state?.chapters[source.id]?.completed && input.source?.content) {
      const player = await store.readDoc(playerId(runId), normalizePlayer);
      const check = player && learningCheck(source, input.source.content, player, units);
      if (check) {
        const messages = withRules(request, job, [asks, LEARNED_ASK].filter(Boolean).join("\n"));
        const last = messages.at(-1)!;
        const data = { ...input, privateBackground: check.privateBackground };
        // Keep private data in the user message. Skip this optional check on a small connection
        // if the instructions alone would leave less than a short passage for the chapter.
        const fits =
          !job.maxContext ||
          promptRoom(job.maxContext, [
            ...messages.slice(0, -1),
            { ...last, content: JSON.stringify({ ...data, source: { ...input.source, content: "" } }) },
          ]) >=
            summaryReserve(job.maxOutputTokens) + 256;
        if (fits) {
          messages[messages.length - 1] = { ...last, content: JSON.stringify(data) };
          return { ...base, messages, check };
        }
      }
    }
    return { ...base, messages: withRules(request, job, asks), check: undefined };
  }

  /**
   * Saves each first a summary reported, by the love interest's name, only where it is still null: set once, never
   * overwritten, so a later summary (or another piece of a long chapter) never replaces it. Each one saved also dates
   * its Love Timeline entry ("First kiss with Kai"), which the calendar shows every year, as a first date does
   * (finishedAt, S/memory/firsts.ts).
   */
  async function recordFirsts(
    runId: string,
    units: ReadonlyArray<{ id: string; name: string }>,
    raw: unknown,
    source?: StorySource,
  ) {
    if (!raw || typeof raw !== "object") return;
    const found = Object.entries(raw as Record<string, unknown>).flatMap(([name, fields]) => {
      const unit = units.find((candidate) => candidate.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (!unit || !fields || typeof fields !== "object") return [];
      return ROMANTIC_FIRSTS.flatMap(([field]) => {
        const sentence = (fields as Record<string, unknown>)[field];
        return typeof sentence === "string" && sentence.trim() ? [{ unit, field, sentence }] : [];
      });
    });
    if (!found.length) return;
    await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, async (state) => {
      if (!(await stillReads(runId, source))) return state;
      const at = finishedAt(state, source?.id);
      return found.reduce((next, { unit, field, sentence }) => keepFirst(next, unit, field, sentence, at), state);
    });
  }

  /**
   * #3227: saves each child a summary reported, by the love interest's name, once by its own name, dated as the firsts
   * are. An entry without a name, or for someone who is no love interest, is ignored.
   */
  async function recordChildren(
    runId: string,
    units: ReadonlyArray<{ id: string; name: string }>,
    raw: unknown,
    source?: StorySource,
  ) {
    const found = (Array.isArray(raw) ? raw : []).flatMap((entry: unknown) => {
      const { li, name, line } = (entry ?? {}) as Record<string, unknown>;
      const unit =
        typeof li === "string"
          ? units.find((candidate) => candidate.name.trim().toLowerCase() === li.trim().toLowerCase())
          : undefined;
      return unit && typeof name === "string" && name.trim()
        ? [{ unit, child: { name, line: typeof line === "string" ? line : "" } }]
        : [];
    });
    if (!found.length) return;
    await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, async (state) => {
      if (!(await stillReads(runId, source))) return state;
      const at = finishedAt(state, source?.id);
      return found.reduce((next, { unit, child }) => keepChild(next, unit, child, at), state);
    });
  }

  /**
   * True while a chapter still reads as it did when its summary was asked for (`asked`). Checked inside each
   * revision-checked write of what the summary reported: the player may edit a line while the model reads, or while
   * another write wins the previous attempt, and what they took out must not be recorded.
   */
  const stillReads = async (runId: string, asked?: StorySource) =>
    !asked || (await readSources(runId)).find((candidate) => candidate.id === asked.id)?.content === asked.content;

  /** The day a chapter was finished (its summary can run later, after a Retry), else now. */
  const finishedAt = (state: ReturnType<typeof normalizeState>, sourceId?: string) =>
    (sourceId && state.chapters[sourceId]?.completed) || new Date().toISOString();

  /**
   * #2673: saves the promises a chapter summary reported, in one write of the state: each one `made` (a love interest
   * matched by name, any case, one sentence) as open, with the next id, its chapter (`key`) and the main chapter it
   * falls after; never twice (the same love interest, chapter and line: a Retry, or a later piece of the chapter); and
   * each `kept` or `broken` id among the `open` ones the request listed and still open (kept, when it is in both).
   * Anything else is ignored.
   */
  async function recordPromises(
    runId: string,
    units: ReadonlyArray<{ id: string; name: string }>,
    raw: unknown,
    key: string,
    open: ReadonlyArray<{ id: string }>,
  ) {
    if (!raw || typeof raw !== "object") return;
    const { made, kept, broken } = raw as Record<string, unknown>;
    const listed = new Set(open.map((row) => row.id));
    const ids = (value: unknown) =>
      new Set(
        (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string" && listed.has(id)),
      );
    const closing = new Map<string, "kept" | "broken">([
      ...[...ids(broken)].map((id) => [id, "broken"] as const),
      ...[...ids(kept)].map((id) => [id, "kept"] as const),
    ]);
    const lines = (Array.isArray(made) ? made : []).flatMap((entry: unknown) => {
      const { li: name, line } = (entry ?? {}) as Record<string, unknown>;
      const unit =
        typeof name === "string"
          ? units.find((candidate) => candidate.name.trim().toLowerCase() === name.trim().toLowerCase())
          : undefined;
      const sentence = typeof line === "string" ? clipText(line.trim(), STATE_LIMITS.text) : "";
      return unit && sentence ? [{ li: unit.id, line: sentence }] : [];
    });
    if (!lines.length && !closing.size) return;
    await store.updateDoc(runDocTarget("state", stateId(runId)), normalizeState, (state) => {
      const rows = state.ledgers.promises.map((row) => {
        if (row.status !== "open" || !closing.has(row.id)) return row;
        const { journal: _old, ...original } = row;
        return { ...original, status: closing.get(row.id)! };
      });
      let next = Math.max(0, ...rows.map((row) => Number(row.id.slice(1))));
      const chapter = mainChapterNumber(key) ?? latestMain(state, state.chapters[key]?.completed ?? undefined);
      for (const { li, line } of lines) {
        if (rows.some((row) => row.li === li && row.key === key && row.line === line)) continue;
        next += 1;
        rows.push({ id: `p${next}`, li, line, key, chapter, status: "open" });
      }
      return { ...state, ledgers: { ...state.ledgers, promises: keepPromises(rows) } };
    });
  }

  /** The memory as the kit writes it, with a failed summary's message (and tooSmall's reason) on its error status. */
  const withFailure = (runId: string, data: unknown) => {
    const status = (data as { status?: { phase?: unknown } } | null)?.status;
    const failure = failures.get(runId);
    return status?.phase === "error" && failure ? { ...(data as object), status: { ...status, ...failure } } : data;
  };

  /**
   * Writes the memory document at `expectedRevision` (the kit's updateMemory, and condenseSaved's own write): false when
   * another write got there first, or the run is gone.
   */
  async function saveMemory(
    runId: string,
    { expectedRevision, data: written }: { expectedRevision: number | null; data: unknown },
  ): Promise<boolean> {
    if (!(await runExists(runId))) return false;
    const data = stampedForm(withFailure(runId, written));
    const { id, kind, name } = runDocTarget("memory", memoryId(runId));
    const at = new Date().toISOString();
    let saved: boolean;
    try {
      saved =
        expectedRevision !== null
          ? !!(await documents.update({
              id,
              packageId: OTOME_FORGE_PACKAGE_ID,
              expectedRevision,
              name,
              description: "",
              data,
              updatedAt: at,
            }))
          : !!(await documents.create({
              id,
              packageId: OTOME_FORGE_PACKAGE_ID,
              kind,
              name,
              description: "",
              data,
              createdAt: at,
              updatedAt: at,
            }));
    } catch {
      // A create that lost its race: the kit reads the newer document and applies its change again.
      return false;
    }
    // Deleting a run removes its world before it sweeps the documents; a write that lands after the sweep goes too.
    if (saved && !(await runExists(runId))) {
      const stale = await documents.getById(OTOME_FORGE_PACKAGE_ID, id);
      if (stale) await documents.remove(OTOME_FORGE_PACKAGE_ID, id, stale.revision).catch(() => false);
      return false;
    }
    return saved;
  }

  /** One call on the job's connection, on the background lane; a failure's own words are kept for the error status. */
  const call = async (
    { runId, debugMode, signal }: SummaryCall,
    job: SummaryJob,
    kind: string,
    messages: OtomeMessage[],
    maxTokens = SUMMARY_OUTPUT_TOKENS,
  ) => {
    const { value: reply } = await generateJson(
      { runtime, store },
      {
        runId,
        job: "compress",
        label: `memory-${kind}`,
        messages,
        schema: SummarySchema,
        maxTokens,
        debugMode: debugMode === true,
        lane: "background",
        connectionId: job.connectionId,
        signal,
      },
    ).catch((error: unknown) => {
      // The provider's own words (a context-length error, a refusal), for the error status (see the header).
      failures.set(runId, {
        message: (error instanceof Error ? error.message : String(error)).slice(0, FAILURE_CHARACTERS),
      });
      throw error;
    });
    return reply;
  };

  /** #2614: whether the timeline `head` and `entries` make is shorter than `than` estimated tokens. */
  const shorter = (head: string, entries: TimelineEntry[], than: number) =>
    estimateTextTokens(renderTimeline({ head, entries })) < than;

  /** #2614: a timeline with a condensed `head`, marked `triedAt` this size when that head is over its length. */
  const headed = (head: string, entries: TimelineEntry[], foldWords: number): Timeline => ({
    head,
    entries,
    ...(estimateTextTokens(head) > headTokens(foldWords) ? { triedAt: foldWords } : {}),
  });

  /**
   * The timeline with everything but its `kept` newest entries (S/memory/timeline.ts keptCount) condensed into a new
   * head (#2066, #2091; S/memory/timeline.ts), of at most about `foldWords` words (the run's, #2571), or #2614 the
   * shortest one that came back shorter than the timeline it condensed (shortened, `triedAt`). Throws when the memory
   * model cannot condense it, having said why (`failures`).
   */
  async function condensed(
    request: SummaryCall,
    job: SummaryJob,
    timeline: Timeline,
    foldWords: number,
    kept: number,
  ): Promise<Timeline> {
    const { runId } = request;
    const whole = estimateTextTokens(renderTimeline(timeline));
    const fold = (part: Timeline) =>
      withRules({ runId, kind: "timeline", messages: timelineFoldMessages(renderTimeline(part), foldWords) }, job);
    // #2571: each call leaves the reply room a summary needs, or the longest head this size keeps when that is more
    // (at 25,000 and 30,000), within what the connection can write at all (outputBudget never asks past its cap), so a
    // small context takes fewer entries a call rather than cut the head off.
    const reserve = Math.max(
      summaryReserve(job.maxOutputTokens),
      Math.min(headTokens(foldWords), job.maxOutputTokens || Number.POSITIVE_INFINITY),
    );
    // A model that reports no context size is sent the whole part in one call (see the header).
    const fits = (part: Timeline) => !job.maxContext || promptRoom(job.maxContext, fold(part)) >= reserve;
    // As few calls as the memory model's context allows: each folds the head with the most of the oldest entries
    // that fit beside it. Not even one fitting is a model too small for the story's memory, which the status says.
    let { head, entries: pending } = foldedPart(timeline, kept);
    while (pending.length) {
      let take = pending.length;
      while (take > 0 && !fits({ head, entries: pending.slice(0, take) })) take -= 1;
      if (!take) {
        failures.set(runId, tooSmall(job.maxContext ?? 0, "condense the story's timeline"));
        throw new Error("summary-context-too-small");
      }
      const part = renderTimeline({ head, entries: pending.slice(0, take) });
      // A Retry goes on from the last reply for this same part (condenseDrafts), not from a new condensing.
      const draft = condenseDrafts.get(runId);
      const next =
        draft?.from === part
          ? draft.head
          : cleanSummary(
              (
                await call(
                  request,
                  job,
                  "timeline",
                  fold({ head, entries: pending.slice(0, take) }),
                  timelineOutputTokens(foldWords),
                )
              ).summary,
            );
      // #2614: a head still over its length is kept only while the timeline it leaves is shorter than this one.
      const rest = [...pending.slice(take), ...keptPart(timeline, kept)];
      head = await shortened(request, job, part, next, foldWords, (kept) => shorter(kept, rest, whole));
      pending = pending.slice(take);
    }
    return headed(head, keptPart(timeline, kept), foldWords);
  }

  /**
   * `head`, a condensed head written from `from`, within the run's head length (headTokens of `foldWords`). One
   * over it goes back alone, told how many words to cut, up to SHORTEN_PASSES times, each from the
   * last one's reply. Still over, it fails the condensing, so a copied-out timeline is never saved in place of a
   * condensed one. The last reply is kept (condenseDrafts) until one fits, so a Retry goes on from it.
   * #2614: a wordy Memory model's condensing no longer saves nothing when one of its
   * replies (the first or a shortening) still makes the timeline shorter (`keeps`): the shortest is returned, logged,
   * and the timeline is saved with it, over its length (S/memory/timeline.ts `triedAt`). A copied-out timeline is
   * never shorter, so it still fails.
   */
  async function shortened(
    request: SummaryCall,
    job: SummaryJob,
    from: string,
    head: string,
    foldWords: number,
    keeps: (head: string) => boolean,
  ) {
    const { runId } = request;
    let next = head;
    let shortest = head;
    for (let pass = 0; estimateTextTokens(next) > headTokens(foldWords); pass += 1) {
      condenseDrafts.set(runId, { from, head: next });
      const tokens = estimateTextTokens(next);
      if (tokens < estimateTextTokens(shortest)) shortest = next;
      if (pass === SHORTEN_PASSES) {
        if (keeps(shortest)) {
          runtime.logger.warn(
            "[otome-forge] Story memory: the condensed timeline came back at about %d words after %d shortenings, past the %d it may keep; its shortest reply (about %d words) was kept, shorter than what it condensed",
            headWords(tokens),
            SHORTEN_PASSES,
            foldWords,
            headWords(estimateTextTokens(shortest)),
          );
          condenseDrafts.delete(runId);
          return shortest;
        }
        failures.set(runId, timelineTooLong(tokens, foldWords));
        throw new Error("timeline-too-long");
      }
      const shorten = {
        runId,
        kind: "timeline",
        messages: timelineShortenMessages(next, headWords(tokens), foldWords),
      };
      const reply = await call(
        request,
        job,
        "timeline-shorten",
        withRules(shorten, job),
        timelineOutputTokens(foldWords),
      );
      next = cleanSummary(reply.summary);
    }
    condenseDrafts.delete(runId);
    return next;
  }

  /**
   * #2571: the saved timeline brought within the run's size for the story so far where it stands, when it is past it:
   * a size lowered in Settings, which the kit's own maintenance never acts on (it folds only a summary the timeline
   * does not cover yet). What it owes is S/memory/timeline.ts owedAt, the test every story prompt reads, with the same
   * measure (#2614, measureOf). With an entry to condense it is condensed, all but the entries keptCount leaves whole.
   * With none (a head and the entries every condensing at this size leaves), a head longer than this size keeps is
   * shortened alone (shortened), its entries as they were. Run after each round of the kit's
   * maintenance, and only on memory that round left ready, so a rebuild or a failed summary is never condensed over.
   * The timeline covers the same sources after it, so the kit's stamps stay. One that fails is a failed summary (status
   * `error` with its message), which Retry runs again. A write that loses to a newer one is dropped: the next upkeep
   * looks again.
   */
  async function condenseSaved(runId: string, job: SummaryJob, debugMode: boolean) {
    const document = await documents.getById(OTOME_FORGE_PACKAGE_ID, memoryId(runId));
    const data = document?.data as {
      overview?: { content?: unknown } | null;
      overviewStyle?: unknown;
      legacyOverview?: unknown;
      status?: { phase?: unknown };
    } | null;
    const content = data?.overview?.content;
    if (
      !document ||
      data?.status?.phase !== "ready" ||
      data.overviewStyle !== OVERVIEW_STYLE ||
      data.legacyOverview ||
      typeof content !== "string"
    ) {
      return;
    }
    const timeline = parseTimeline(content);
    const [budget, measure] = await Promise.all([budgetOf(runId), measureOf(runId)]);
    const owed = owedAt(timeline, budget, measure);
    if (!owed) return;
    const save = (change: object) =>
      saveMemory(runId, { expectedRevision: document.revision, data: { ...data, ...change } });
    const request = { runId, debugMode };
    try {
      // A Retry after a failed shortening goes on from its last reply (condenseDrafts), as a condensing's does.
      const draft = condenseDrafts.get(runId);
      const whole = estimateTextTokens(renderTimeline(timeline));
      const next =
        owed === "crossed"
          ? await condensed(request, job, timeline, budget.foldWords, keptCount(timeline, budget, measure))
          : headed(
              await shortened(
                request,
                job,
                timeline.head,
                draft?.from === timeline.head ? draft.head : timeline.head,
                budget.foldWords,
                (kept) => shorter(kept, timeline.entries, whole),
              ),
              timeline.entries,
              budget.foldWords,
            );
      await save({ overview: { ...data.overview, content: serializeTimeline(next) } });
    } catch (error) {
      // A server shutting down cut the call short: nothing failed, and the next upkeep looks again.
      if (disposed) return;
      runtime.logger.warn(
        "[otome-forge] Story memory: the timeline was not condensed to the memory size: %s",
        error instanceof Error ? error.message : String(error),
      );
      await save({ status: { ...data.status, phase: "error", retryable: true, reason: "generation-failed" } });
    }
  }

  const memory = createForgeStoryMemory({
    async readMemory(runId) {
      const document = await documents.getById(OTOME_FORGE_PACKAGE_ID, memoryId(runId));
      return { data: currentForm(document?.data), revision: document?.revision ?? null };
    },
    updateMemory: saveMemory,
    readSources: (runId) => readSources(runId),
    // #2066: every job a connection can run is told the same fixed context (MEMORY_CONTEXT), whatever its model reports
    // or leaves unknown, so the timeline's size never follows the model and memory never waits for a context size (see
    // the header). Only a job with no connection at all has none: the kit waits for configuration.
    async resolveContext(runId, { job, connectionId }) {
      const world = connectionId ? null : await store.readDoc(worldId(runId), normalizeWorld);
      return { maxContext: connectionId || resolveConnectionId(world, job ?? "structured") ? MEMORY_CONTEXT : null };
    },
    // The kit cuts a chapter into the largest piece whose prompt leaves the summary its reserve, measured as
    // generateJson fits it (promptRoom), so a piece that fits here is sent whole there with at least that reply room. A
    // model that reports no context size is sent the chapter whole: its provider says when it is too long. Adding a
    // summary to the timeline (an overview fold) sends nothing, so it always fits. The kit's smallest piece is one
    // character: a model that holds not even that fails the job with no call, so the status says why (tooSmall).
    async fitsSummary(value) {
      const request = value as SummaryRequest;
      if (request.kind === "overview") return true;
      const job = running.get(request.runId) ?? (await summaryJob(request.runId));
      if (!job) return false;
      if (!job.maxContext) return true;
      const messages = request.kind === "detail" ? (await asksOf(request, job)).messages : withRules(request, job);
      if (promptRoom(job.maxContext, messages) >= summaryReserve(job.maxOutputTokens)) return true;
      if (pieceLength(request) <= 1) failures.set(request.runId, tooSmall(job.maxContext, "write a summary"));
      return false;
    },
    async summarize(value) {
      const request = value as SummaryRequest;
      const job = running.get(request.runId) ?? (await summaryJob(request.runId));
      if (!job) throw new Error("memory-unavailable");
      if (request.kind === "detail") {
        // A chapter's summary also reports the romantic firsts not recorded yet; each is saved once, never overwritten.
        // #2673: and the promises made, kept or broken in this piece, saved before the next piece is asked.
        const asks = await asksOf(request, job);
        const reply = await call(request, job, request.kind, asks.messages);
        const learned = asks.check?.verified(reply.learned);
        const ref = asks.sourceId;
        if (ref && learned?.length) {
          await store.updateDoc(runDocTarget("state", stateId(request.runId)), normalizeState, async (state) => {
            const at = state.chapters[ref]?.completed;
            if (!at || !asks.source || !(await stillReads(request.runId, asks.source))) return state;
            const lis = { ...state.lis };
            for (const { li, fact, proof, via } of learned) {
              const current = lis[li];
              if (!current || current.learned?.some((entry) => entry.fact === fact)) continue;
              lis[li] = { ...current, learned: [...(current.learned ?? []), { fact, proof, via, ref, at }] };
            }
            return { ...state, lis };
          });
        }
        if (asks.firsts) await recordFirsts(request.runId, asks.units, reply.firsts, asks.source);
        if (asks.children) await recordChildren(request.runId, asks.units, reply.children, asks.source);
        if (asks.promises && asks.sourceId)
          await recordPromises(request.runId, asks.units, reply.promises, asks.sourceId, asks.open);
        return reply.summary.trim();
      }
      if (request.kind !== "overview") {
        return (await call(request, job, request.kind, withRules(request, job))).summary.trim();
      }
      // The kit folds one record into the overview: here that is appending its summary to the timeline, then, once
      // the story so far as prompts send it crossed the run's size for it, condensing everything but its newest entries
      // (#2066, #2091, #2571, #2614; S/memory/timeline.ts).
      const { previousOverview, records } = JSON.parse(request.messages.at(-1)?.content ?? "{}") as {
        previousOverview?: string;
        records?: Array<{ id: string; kind: string; title?: string; content?: string }>;
      };
      const timeline = parseTimeline(previousOverview);
      let added = false;
      for (const record of records ?? []) {
        // A date is a recall, never the timeline's; a Character Story joins it (see the header).
        if (record.kind === "character-story" && !isItemStoryKey(record.id)) continue;
        added = true;
        const key = JSON.stringify([record.kind, record.id]);
        const text = cleanSummary(record.content ?? "");
        const at = timeline.entries.findIndex((entry) => entry.key === key);
        // A long chapter comes in pieces: each piece joins its own entry.
        if (at >= 0)
          timeline.entries[at] = { ...timeline.entries[at]!, text: `${timeline.entries[at]!.text}\n\n${text}` };
        else timeline.entries.push({ key, title: record.title ?? "", text });
      }
      // Only a fold that added a summary condenses: one that added nothing (a date's) leaves the timeline as it was.
      if (!added) return serializeTimeline(timeline);
      const [budget, measure] = await Promise.all([budgetOf(request.runId), measureOf(request.runId)]);
      if (owedAt(timeline, budget, measure) !== "crossed") return serializeTimeline(timeline);
      return serializeTimeline(
        await condensed(request, job, timeline, budget.foldWords, keptCount(timeline, budget, measure)),
      );
    },
    estimateTokens: estimateTextTokens,
    // #2066: recall ranks nothing by meaning any more, so no record is embedded and no query either.
    resolveEmbeddings: async () => null,
    log: (error) =>
      runtime.logger.warn("[otome-forge] Story memory: %s", error instanceof Error ? error.message : String(error)),
  });

  /**
   * #2066's recall pool: the newest small memories this prompt may know, newest first within the run's size for them
   * (budgetOf's `memories`, #2571), returned in story order. They are the `chat` sources (S/memory/sources.ts lists
   * every kind), each private to its love interest; `told`, the dates by their summaries; and the Read Me notebook
   * sets of the love interests this recall is for (S/prompts.ts notebookMemories; live, never stored, so a deleted
   * entry never comes back). What the caller lists in full (`listed`) is left out, and with `untitled` every letter
   * left at her home (see the header). #2571: each is titled with where it falls among the main chapters (`placed`;
   * `told` carry their chapter's tag already), a letter and a Cook together round as every other `chat` source. Each
   * is counted as the prompt shows it (S/story/canon.ts renderMemory), its tag with it; one that alone could never fit
   * is passed over, and the first other that does not fit ends the pool, so only the oldest are left out. #2430: when
   * it leaves out a `chat` source, those closest in meaning go in first (see the header), or with `apart` beside it as
   * `pinned`. With `ids` (a chapter's, see the header), exactly those that still exist, in that order; #2614 with `fit`
   * too, only those of them the quarter holds, filled as above.
   */
  async function recallPool(
    options: OtomeRecallOptions,
    sources: readonly ForgeMemorySource[],
    knowing: Pick<ForgeRecallOptions, "reader" | "cast">,
    told: readonly RecallItem[],
  ): Promise<{ recalls: RecallItem[]; pinned: RecallItem[] }> {
    const listed = new Set(options.listed ?? []);
    // The completed main chapters' numbers, as the sources have them: where each memory falls is told from these.
    // ponytail: a completed main chapter whose canon cannot be read is no source (S/story/canon.ts readStorySources), so a
    // memory after the chapter before it says "after chapter 3" where a chapter there says "between chapters 3 and 4".
    // The upgrade path is the story's reader handing the completed main chapters over with the sources.
    const mains = new Set(
      sources.flatMap((source) => (source.kind === "chapter" ? (mainChapterNumber(source.id) ?? []) : [])),
    );
    const placed = (item: Omit<RecallItem, "tag">): RecallItem => {
      const tag = tagText({ where: whereOf(item.order, mains) });
      return { ...item, title: `${tag} ${item.title}`, tag };
    };
    const exchanges: RecallItem[] = sources
      .filter(
        (source) =>
          source.kind === "chat" &&
          !(options.untitled && isLetterSource(source.id)) &&
          mayKnow(knowing, source.audience) &&
          memoryText(source),
      )
      .map((source) =>
        placed({ id: source.id, title: source.title, content: memoryText(source), order: source.order ?? 0 }),
      );
    // A date or a Character Story carries its chapter's tag (`told`); one whose source has none is placed as the rest.
    const items = [...exchanges, ...told.map((item) => (item.tag ? item : placed(item)))];
    const lis = knowing.reader ? [knowing.reader] : (knowing.cast ?? []);
    const state = lis.length ? await store.readDoc(stateId(options.runId), normalizeState) : null;
    for (const li of new Set(lis)) {
      const liState = state?.lis[li];
      const unit = liState?.known?.length ? await store.readDoc(unitId(options.runId, li), normalizeUnit) : null;
      if (!state || !liState || !unit) continue;
      const orderAt = (at: string) => storyOrderAt(state.chapters, at);
      for (const { id, title, content, order } of notebookMemories({ id: li, name: unit.name }, liState, orderAt)) {
        items.push(placed({ id, title, content, order }));
      }
    }
    const ids = options.pool?.ids;
    const byIds = ids?.flatMap((id) => items.filter((item) => item.id === id).slice(0, 1));
    if (byIds && !options.pool?.fit) return { recalls: byIds, pinned: [] };
    const limit = (await budgetOf(options.runId)).memories;
    // #2614: a chapter's `ids` chosen at a larger size are fitted as the pool fills, among themselves.
    const offer = byIds ?? items;
    const costs = new Map(
      offer.map((item) => [item, estimateTextTokens(`\n\n# Recalled memory: ${item.title}\n${item.content}`)]),
    );
    const cost = (item: RecallItem) => costs.get(item)!;
    // Newest first; items of the same moment keep the order they were listed in once turned back.
    const newestFirst = offer.filter((item) => !listed.has(item.id)).map((item, index) => ({ item, index }));
    newestFirst.sort((a, b) => b.item.order - a.item.order || b.index - a.index);
    /** In story order. */
    const inOrder = (chosen: ReadonlySet<RecallItem>) =>
      newestFirst
        .filter(({ item }) => chosen.has(item))
        .map(({ item }) => item)
        .reverse();
    /** `pinned`, then the newest that fit beside them. */
    const fill = (pinned: readonly RecallItem[]) => {
      const kept = new Set(pinned);
      let used = pinned.reduce((total, item) => total + cost(item), 0);
      for (const { item } of newestFirst) {
        if (kept.has(item) || cost(item) > limit) continue;
        if (used + cost(item) > limit) break;
        used += cost(item);
        kept.add(item);
      }
      return kept;
    };
    let kept = fill([]);
    if (byIds) return { recalls: byIds.filter((item) => kept.has(item)), pinned: [] };
    const pinned: RecallItem[] = [];
    const offered = exchanges.filter((item) => !listed.has(item.id));
    const query = recallQueryText(options.query);
    if (recallIndex && query && offered.some((item) => !kept.has(item))) {
      // The wait for the query's vectors is capped (queryDeadline), and shared when the prompt chooses its earlier
      // chapters by meaning too (#2615, S/story/canon.ts recallText).
      const deadline = options.deadline ?? queryDeadline(options.signal);
      const chosen = await deadline.by(
        recallIndex.choose(options.runId, {
          query,
          candidates: offered.map((item) => ({
            item,
            key: memoryKey(item.id),
            title: `${item.id}: ${item.content.slice(0, 80)}`,
            summary: item.content,
          })),
          margin: options.planning ? PLAN_RECALL_MARGIN : MEMORY_RECALL_MARGIN,
          // #2615: apart, every one close enough, with no count (S/story/canon.ts fits them in its room).
          ...(options.apart ? { max: offered.length } : options.planning ? { max: PLAN_RECALL_MAX } : {}),
          label: "recall-memories",
          debugMode: options.debugMode === true,
          signal: deadline.signal,
        }),
      );
      // #2615: apart, every one chosen the pool left out comes back, closest first with
      // its score, for the caller to fit in the room of what is recalled by meaning (a tenth of the memory size, ranked
      // with its earlier chapters, S/story/canon.ts), and the pool keeps its whole quarter. Otherwise they share the
      // pool's room, as before.
      if (options.apart) {
        return {
          recalls: inOrder(kept),
          pinned: chosen.flatMap(({ item, score }) =>
            kept.has(item) ? [] : [{ ...item, ...(score === undefined ? {} : { score }) }],
          ),
        };
      }
      let room = limit;
      for (const { item } of chosen) {
        if (cost(item) > room) continue;
        room -= cost(item);
        pinned.push(item);
      }
      if (pinned.length) kept = fill(pinned);
    }
    return { recalls: inOrder(kept), pinned: [] };
  }

  return {
    async recall(options) {
      // A failed read rejects: without the sources nothing here can tell what this prompt may not know, so the caller
      // goes on without the recall pool instead of a recall with the private-canon filters off.
      const sources = await readSources(options.runId);
      const knowing = options.reader || options.cast ? options : { cast: [] };
      // A chapter's small memories are everyone's in it (see the header); the rest of the recall stays the call's own.
      const {
        pool,
        evidence,
        debugMode: _debug,
        apart: _apart,
        planning: _planning,
        untitled: _untitled,
        deadline: _deadline,
        ...kit
      } = options;
      const pooled = pool ? { cast: [...pool.cast] } : knowing;
      // The caller sends the story's chapters itself (S/story/canon.ts), so the newest of all (the kit's `latest`) is
      // never ranked as a detail.
      const latest = sources.filter((source) => source.kind === "chapter").at(-1);
      // #2066: the kit's ranked details are not sent any more, so every source is listed and none is ranked, which
      // also leaves the kit no query to embed.
      const result = await memory.recall({
        ...kit,
        ...(options.reader || options.cast ? {} : { cast: [] }),
        listed: [...(options.listed ?? []), ...sources.map((source) => source.id)],
        excludeChapterIds: [...(options.excludeChapterIds ?? []), ...(latest ? [latest.id] : [])],
      });
      // Each date this prompt may know whose summary the timeline covers, by that summary; one not covered yet is
      // recent canon (S/story/canon.ts). A Character Story is the timeline's, so only a prompt with no timeline
      // (`ownStories`) takes it here too. The same in every phase: what is saved is what counts (see the header).
      const sideStories = sources.filter(
        (source) =>
          source.kind === "character-story" &&
          (options.ownStories || !isItemStoryKey(source.id)) &&
          mayKnow(pooled, source.audience),
      );
      const saved = sideStories.length
        ? savedStory((await documents.getById(OTOME_FORGE_PACKAGE_ID, memoryId(options.runId)))?.data)
        : null;
      // Each under its chapter's tag, the one its source carries (S/story/canon.ts chapterTags): the same as every
      // other block of the prompt gives that chapter, and the words every other small memory is placed with (#2571).
      const told = sideStories.flatMap((source): RecallItem[] => {
        const key = JSON.stringify([source.kind, source.id]);
        const summary = saved?.covered.has(key) ? saved.summaries.get(key) : undefined;
        const tag = tagText((source as StorySource).tag);
        if (!summary) return [];
        const title = tag ? `${tag} ${source.title}` : source.title;
        return [{ id: source.id, title, content: summary, order: source.order ?? 0, ...(tag ? { tag } : {}) }];
      });
      // A recall pool that fails only loses its memories; the prompt still goes out with everything else.
      const recalled = await recallPool(options, sources, pooled, told).catch((error): null => {
        runtime.logger.warn("[otome-forge] Recall pool: %s", error instanceof Error ? error.message : String(error));
        return null;
      });
      const { recent: _recent, ...rest } = result;
      return {
        ...rest,
        details: [],
        text: "",
        recalls: recalled?.recalls ?? [],
        ...(evidence ? { evidence: sharedEvidence(sources, evidence) } : {}),
        ...(recalled?.pinned.length ? { pinned: recalled.pinned } : {}),
        ...(recalled ? {} : { poolFailed: true }),
      };
    },

    async maintain({ runId, debugMode = false, retry = false, unlessQueued = false }) {
      if (disposed) return false;
      if (unlessQueued && queue.has(maintainKey(runId))) return true;
      const job = await summaryJob(runId);
      if (!job || disposed) return false;
      const fresh = queue.ensure({
        key: maintainKey(runId),
        connectionId: job.connectionId,
        foreground: retry,
        run: async () => {
          running.set(runId, job);
          try {
            // New canon that arrives while the job runs makes it go round again, so none waits for the next request;
            // a round logs its prompts in debug mode when any request folded into it asked for that.
            // ponytail: a call in the moment between the last round and the queue releasing the key is folded into
            // nothing (its `again` entry only sets debug mode for the next job). Status then shows the kit's real
            // phase, so a failed summary offers Retry and memory that lags is queued again by the next recall
            // (S/story/canon.ts recallText). The upgrade path is a queue callback fired when it releases the key.
            let debug: boolean | undefined = debugMode;
            while (debug !== undefined && !disposed) {
              const wanted = debug || again.get(runId) === true;
              again.delete(runId);
              failures.delete(runId);
              await memory.maintain({ runId, debugMode: wanted });
              // #2571: a timeline past a memory size lowered meanwhile is condensed now (condenseSaved).
              if (!disposed) await condenseSaved(runId, job, wanted);
              debug = again.get(runId);
            }
          } finally {
            running.delete(runId);
            // Whatever the job wrote before it ended, failed or not.
            if (!disposed) afterUpkeep?.(runId);
          }
        },
      });
      if (!fresh) again.set(runId, again.get(runId) === true || debugMode);
      return true;
    },

    async status(runId) {
      const [status, world, sources, document] = await Promise.all([
        memory.status(runId),
        store.readDoc(worldId(runId), normalizeWorld),
        readSources(runId).catch(() => null),
        documents.getById(OTOME_FORGE_PACKAGE_ID, memoryId(runId)),
      ]);
      const { summaries } = savedStory(document?.data);
      const unsummarized = sources?.filter(
        (source) => source.kind !== "chat" && !summaries.has(JSON.stringify([source.kind, source.id])),
      ).length;
      const counts = {
        noConnection: !resolveConnectionId(world, "compress"),
        ...(unsummarized === undefined ? {} : { unsummarized }),
      };
      // The queue's own key: pending while a job waits, runs or backs off after an admission refusal, with no earlier
      // failure's message. A job that failed before starting for any other reason, or a call in the queue's release
      // gap, shows the kit's real phase; so does a failure whose upkeep is background work not admitted yet, so its
      // Retry stays offered (the banner would go with no summary written, and Settings hides Retry while pending).
      const key = maintainKey(runId);
      if (!queue.has(key) || (status.phase === "error" && queue.waiting(key))) return { ...status, ...counts };
      const { message: _earlier, ...rest } = status as OtomeMemoryStatus;
      return { ...rest, phase: "pending", retryable: false, ...counts };
    },

    async edit(runId, key, text) {
      // A write that lost to another (a job that started meanwhile) reads again, and finds that job running.
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const document = await documents.getById(OTOME_FORGE_PACKAGE_ID, memoryId(runId));
        if (running.has(runId) || savedStory(document?.data).rebuilding) return "busy";
        const data = document ? editedSummary(document.data, key, text) : null;
        if (!document || !data) return "missing";
        if (!fitsKit(data)) return "too-long";
        if (await saveMemory(runId, { expectedRevision: document.revision, data })) {
          afterUpkeep?.(runId);
          return "saved";
        }
      }
      return "busy";
    },

    invalidate(runId) {
      again.delete(runId);
      failures.delete(runId);
      memory.invalidate(runId);
    },

    dispose() {
      disposed = true;
      if (!background) queue.dispose();
      again.clear();
      failures.clear();
    },
  };
}
