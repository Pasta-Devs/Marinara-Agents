// Otome Hearth: story memory status and Retry (shown under Settings → Connections and Settings → Debug)
// GET  /runs/:run/memory/status → {status}  the kit's memory status (phase ready | pending | stale | error, with its
//                                           reason and counts); `error` is a failed summary, with the provider's own
//                                           `message`, or Otome's own saying the model is too small (reason
//                                           `context-too-small`); `noConnection` when no connection can write
//                                           summaries (memory waits for one); `unsummarized`, how many finished
//                                           chapters have no summary yet (S/memory/memory.ts OtomeMemoryStatus)
// GET  /runs/:run/memory/overview → {paragraphs}  the saved overview as plain paragraphs, [] before the first one
//                                           ("What happened so far…" while a chapter is planned, #2040): read as
//                                           saved, never written or summarized here; no source key leaves the server
// POST /runs/:run/memory/retry  → {status}  queues maintenance again on the background lane: a failed summary waits
//                                           for this tap and is never retried by itself; 503 `no-connection` when the
//                                           world names no connection to summarize with
// GET  /runs/:run/memory/recall → {status}  long-term recall's index (S/memory/recall-index.ts): indexing,
//                                           ready or failed (with its error), how many chapter summaries are indexed,
//                                           and whether this Engine lets the story choose its embedding model
// POST /runs/:run/memory/recall/retry → {status}  Retry indexing: indexes again at once, under foreground admission
// GET  /runs/:run/memory/summaries → {summaries}  #2675: every saved summary the story's
//                                           prompts may send (S/memory/timeline.ts savedSummaries), each chapter's with
//                                           the chapter as the Story screen names it (SH/api-types.ts SavedSummaryView)
// POST /runs/:run/memory/summaries {key, text} → {summaries}  saves the player's text for one, no pinning
//                                           (S/memory/memory.ts `edit`): 400 for text empty once trimmed or past
//                                           SUMMARY_TEXT_MAX, or that leaves the story so far longer than the kit
//                                           keeps it (`too-long`, nothing saved), 404 `not-found` for a summary the
//                                           memory does not hold, 409 `busy` while the upkeep writes the memory
// GET /runs/:run/memory/relationships lists private entries by love interest, POST adds, edits, pins or removes one.
import { z } from "zod";
import type { Chapter, SavedSummaryView } from "../../../../../client/src/features/otome-forge/shared/api-types.js";
import { SUMMARY_TEXT_MAX } from "../../../../../client/src/features/otome-forge/shared/memory.js";
import {
  OtomeForgeError,
  debugModeOf,
  parseBody,
  runParam,
  type Handle,
  type OtomeRequest,
  type OtomeRouter,
  runNotFound,
  notFound,
  badRequest,
  busy,
} from "../http.js";
import { memoryId, runDocTarget, stateId, worldId } from "../ids.js";
import { editRelationship, relationshipMemories, RelationshipEdit } from "../memory/relationships.js";
import { normalizeState } from "../schemas/state.js";
import type { OtomeMemory } from "../memory/memory.js";
import type { RecallIndex } from "../memory/recall-index.js";
import { parseTimeline, savedSummaries, timelineParagraphs } from "../memory/timeline.js";
import { normalizeChapter } from "../schemas/story.js";
import { normalizeWorld } from "../schemas/world.js";
import type { OtomeStore } from "../store.js";

const NoFields = z.object({});

const SummaryEdit = z.object({
  key: z.string().min(1).max(500),
  text: z.string().trim().min(1).max(SUMMARY_TEXT_MAX),
});

/**
 * #2675: a summary's chapter as the Story screen names it (S/story/chapters.ts storyView's entries), and a love
 * interest's own chapter (a date, his route or his side, a Character Story) by whose it is, as S/story/canon.ts
 * audienceOf tells it.
 */
const summaryChapter = (chapter: Chapter): NonNullable<SavedSummaryView["chapter"]> => ({
  key: chapter.key,
  kind: chapter.kind,
  title: chapter.title,
  ...(chapter.number != null ? { number: chapter.number } : {}),
  ...(chapter.kind !== "main" && !chapter.friendStory && !chapter.ending ? { li: chapter.li ?? chapter.lead } : {}),
  ...(chapter.friendStory
    ? {
        friendStory: {
          kind: chapter.friendStory.kind,
          friends: chapter.friendStory.friends,
          ...(chapter.friendStory.level ? { level: chapter.friendStory.level } : {}),
        },
      }
    : {}),
  ...(chapter.ending ? { ending: chapter.ending } : {}),
});

/** A line that is only a bold label, such as "**Choices:**" or "__Choices__:". */
const BOLD_LABEL = /^(\*\*|__)[^*_]+?(?::\1|\1:)$/u;
/** Markdown strong emphasis around some words, then single `*` or `_` emphasis that is not inside a word. */
const STRONG = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1/gu;
const EMPHASIS = /(?<![\p{L}\p{N}])([*_])(?=\S)(.+?)(?<=\S)\1(?![\p{L}\p{N}])/gu;

/**
 * The kit's saved overview (`${R}:memory` overview.content) as the player reads it: its paragraphs, with a leading
 * markdown heading or bullet marker, a line that is only a bold label and an echoed "Canon to date" heading dropped,
 * and markdown emphasis taken off its words; [] before the first overview. The text is otherwise as saved, whatever the
 * Heat. Since #2066 the overview is the story's timeline (S/memory/timeline.ts), read here as its condensed part and
 * then each chapter's summary; an overview of an earlier form reads as one text. An overview is written as plain
 * paragraphs (S/prompts.ts OVERVIEW_WORDING); this tidies one saved in an earlier form, until the background rebuild
 * replaces it.
 */
export function overviewParagraphs(data: unknown): string[] {
  // A story rebuilding its overview in the new form (memory.ts) shows the earlier one, tidied, until the first lands.
  const saved = data as {
    overview?: { content?: unknown } | null;
    legacyOverview?: { content?: unknown } | null;
  } | null;
  const content = saved?.overview?.content || saved?.legacyOverview?.content;
  if (typeof content !== "string") return [];
  return timelineParagraphs(parseTimeline(content))
    .join("\n")
    .split(/\n+/u)
    .map((line) => line.replace(/^\s*(?:#{1,6}|[-*•])\s+/u, "").trim())
    .filter((line) => !BOLD_LABEL.test(line))
    .map((line) => line.replace(STRONG, "$2").replace(EMPHASIS, "$2"))
    .filter((line) => line && line.replace(/:\s*$/u, "").toLowerCase() !== "canon to date");
}

export interface MemoryRouteDeps {
  store: Pick<OtomeStore, "readDoc" | "listRun" | "updateDoc">;
  handle: Handle;
  memory: Pick<OtomeMemory, "maintain" | "status" | "edit">;
  /** Long-term recall's index; without it its routes are not registered. */
  recall?: Pick<RecallIndex, "ensure" | "status">;
}

export function registerMemoryRoutes(router: OtomeRouter, { store, handle, memory, recall }: MemoryRouteDeps): void {
  /** The run id of `:run`, or a 404 when the run has no world. */
  const runOf = async (request: OtomeRequest) => {
    const { runId } = runParam(request);
    if (!(await store.readDoc(worldId(runId), normalizeWorld))) {
      throw runNotFound();
    }
    return runId;
  };

  router.get(
    "/runs/:run/memory/status",
    handle(async (request) => ({ status: await memory.status(await runOf(request)) })),
  );

  router.get(
    "/runs/:run/memory/overview",
    handle(async (request) => ({
      paragraphs: (await store.readDoc(memoryId(await runOf(request)), overviewParagraphs)) ?? [],
    })),
  );

  router.post(
    "/runs/:run/memory/retry",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const runId = await runOf(request);
      if (!(await memory.maintain({ runId, debugMode: debugModeOf(request), retry: true }))) {
        throw new OtomeForgeError(503, "No connection is set to summarize the story with.", "no-connection");
      }
      return { status: await memory.status(runId) };
    }),
  );

  /** #2675: the run's saved summaries, each chapter's with its chapter (see the header). */
  const summariesOf = async (runId: string): Promise<SavedSummaryView[]> => {
    const [saved, records] = await Promise.all([
      store.readDoc(memoryId(runId), savedSummaries),
      store.listRun("chapter", runId),
    ]);
    const chapters = new Map<string, Chapter>();
    for (const record of records) {
      const chapter = normalizeChapter(record.data);
      if (chapter) chapters.set(chapter.key, chapter);
    }
    return (saved ?? []).map(({ key, id, text, condensed }) => {
      const chapter = id === undefined ? undefined : chapters.get(id);
      return {
        key,
        ...(chapter ? { chapter: summaryChapter(chapter) } : {}),
        text,
        ...(condensed ? { condensed } : {}),
      };
    });
  };

  router.get(
    "/runs/:run/memory/summaries",
    handle(async (request) => ({ summaries: await summariesOf(await runOf(request)) })),
  );

  router.post(
    "/runs/:run/memory/summaries",
    handle(async (request) => {
      const { key, text } = parseBody(SummaryEdit, request.body);
      const runId = await runOf(request);
      const edited = await memory.edit(runId, key, text);
      if (edited === "missing") throw notFound("saved summary");
      if (edited === "busy") {
        throw busy("The story memory is being updated. Try again in a moment.");
      }
      if (edited === "too-long") {
        throw badRequest("That summary makes the story's memory too long to keep.");
      }
      return { summaries: await summariesOf(runId) };
    }),
  );

  // Chapter plans never change after completion. Read them once for the journal and recheck completion
  // against the revision of the state that accepts an edit, so racing a story deletion cannot revive it.
  const journal = async (request: OtomeRequest, change?: ReturnType<typeof RelationshipEdit.parse>) => {
    const runId = await runOf(request);
    const records = await store.listRun("chapter", runId);
    const chapters = records.flatMap((record) => {
      const chapter = normalizeChapter(record.data);
      return chapter ? [{ chapter }] : [];
    });
    const id = stateId(runId);
    const state = change
      ? await store.updateDoc(runDocTarget("state", id), normalizeState, (current) =>
          editRelationship(current, chapters, change),
        )
      : await store.readDoc(id, normalizeState);
    if (!state) throw new OtomeForgeError(404, "No such Otome Hearth story.", "not-found");
    const at = (key: string) => state.chapters[key]?.completed ?? "";
    chapters.sort((a, b) => at(a.chapter.key).localeCompare(at(b.chapter.key)));
    return { memories: relationshipMemories(state, chapters) };
  };
  router.get(
    "/runs/:run/memory/relationships",
    handle((request) => journal(request)),
  );
  router.post(
    "/runs/:run/memory/relationships",
    handle((request) => journal(request, parseBody(RelationshipEdit, request.body))),
  );

  if (!recall) return;

  router.get(
    "/runs/:run/memory/recall",
    handle(async (request) => ({ status: await recall.status(await runOf(request)) })),
  );

  router.post(
    "/runs/:run/memory/recall/retry",
    handle(async (request) => {
      parseBody(NoFields, request.body);
      const runId = await runOf(request);
      await recall.ensure(runId, { retry: true });
      return { status: await recall.status(runId) };
    }),
  );
}
