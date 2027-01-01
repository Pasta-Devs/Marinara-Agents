import assert from "node:assert/strict";

import {
  collectDebugNoteIds,
  daysAgo,
  deriveOperationStatus,
  formatAge,
  formatDuration,
  groupOperations,
  humanizeDebugText,
  LTM_DEBUG_STALE_OPERATION_MS,
  memoryPartInOperation,
  operationHasProblem,
  operationType,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/settings/debug-activity.js";
import {
  countRows,
  dayLabel,
  operationSearchText,
  operationTitle,
  problemMessages,
  recallMemories,
  recallMemoryCounts,
  whenLabel,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/settings/activity-text.js";
import {
  activitySignalOf,
  claimActivityOwner,
  markRetried,
  retriedAtOf,
  subscribeRetried,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/activity-signal.js";
import {
  leftOutFromExplanation,
  pickCardProblem,
  recallProblemKey,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/card-problem.js";
import {
  autoImportSavedSince,
  hiddenSince,
  hiddenToastStep,
  lastRecallAt,
  ltmHiddenLine,
  markLtmCardOpen,
  isLtmCardOpen,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/auto-import-status.js";
import { nearestRecallPreset } from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/recall-style.js";
import { askSlurpMemories } from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/settings/slurp-memory-offer.js";
import english from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/locales/en.json" with { type: "json" };
import type { LtmDebugEvent } from "../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.js";

let sequence = 0;
const event = (
  fields: Partial<LtmDebugEvent> & Pick<LtmDebugEvent, "operationId" | "action" | "status">,
): LtmDebugEvent =>
  ({
    id: `00000000-0000-4000-8000-${String(sequence++).padStart(12, "0")}`,
    ts: "2026-10-07T10:00:00.000Z",
    phase: "llm",
    ...fields,
  }) as LtmDebugEvent;

// Problems selects whole operations and keeps all of their events, so a partial import that ended ok does not flip to
// "Failed".
const partial = [
  event({ operationId: "op-partial", action: "import_sources", status: "started" }),
  event({
    operationId: "op-partial",
    action: "extract_source_note",
    status: "error",
    error: { message: "One source failed." },
  }),
  event({ operationId: "op-partial", action: "import_sources", status: "ok" }),
];
const operations = groupOperations(
  [...partial, event({ operationId: "op-ok", action: "recall_explanation", status: "ok" })],
  Date.parse("2026-10-07T10:30:00.000Z"),
);
const errorsOnly = operations.filter(operationHasProblem);
assert.equal(errorsOnly.length, 1, "only the operation with an error event is kept");
assert.equal(errorsOnly[0].operationId, "op-partial");
assert.equal(errorsOnly[0].events.length, 3, "the filtered operation keeps its full event list");
assert.equal(errorsOnly[0].status, "completed_with_warnings");
// The type a run is listed under comes from what it did, whichever of its events was logged first.
assert.deepEqual(
  operations.map((operation) => [operation.operationId, operationType(operation)]),
  [
    ["op-partial", "extraction"],
    ["op-ok", "recall"],
  ],
);

// A warning the run worked around by itself is not a problem, on its own or as the last thing recorded. A failure in
// the same run still is.
{
  const settled = ["evidence_unit_reasoning_fallback", "existing_target_notes_loaded"].map((action) =>
    event({ operationId: "op-settled", action, status: "warning" }),
  );
  const finished = event({ operationId: "op-settled", action: "extract_source_note", status: "ok" });
  const failed = event({ operationId: "op-settled", action: "evidence_unit_compile", status: "error" });
  const judge = (...events: LtmDebugEvent[]) =>
    groupOperations(events, Date.parse("2026-10-07T10:30:00.000Z")).map((run) => [
      run.status,
      operationHasProblem(run),
    ]);
  assert.deepEqual(judge(...settled, finished), [["ok", false]]);
  assert.deepEqual(judge(...settled), [["ok", false]]);
  assert.deepEqual(judge(...settled, failed, finished), [["completed_with_warnings", true]]);
  assert.deepEqual(
    judge(event({ operationId: "op-open", action: "evidence_unit_compile", status: "warning" }), {
      ...finished,
      operationId: "op-open",
    }),
    [["completed_with_warnings", true]],
    "any other warning still asks for attention",
  );
}

// The shipped English catalog supplies the wording.
const translate = (key: string, values: Record<string, unknown> = {}) =>
  (english as Record<string, string>)[key]!.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name]));

// "Finish cut-off answers" asks for the rest of an answer. Once that rest came, the cut-off is no problem any more.
{
  const step = (action: string, second: number, fields: Partial<LtmDebugEvent> = {}) =>
    event({
      operationId: "op-cut",
      action,
      status: "ok",
      ts: `2026-10-07T10:00:${String(second).padStart(2, "0")}.000Z`,
      sourceNoteId: "source_a",
      ...fields,
    });
  const cut = { status: "warning", details: { finishReason: "length" } } as const;
  const answer = [
    step("extract_source_note", 0, { status: "started" }),
    step("evidence_unit_request", 1, { status: "started" }),
    step("evidence_unit_response", 2, cut),
    step("evidence_unit_continuation", 3, cut),
  ];
  const rest = step("evidence_unit_continuation", 4, { details: { finishReason: "stop" } });
  const end = [
    step("evidence_units_compiled", 5, { counts: { units: 2, totalCandidates: 2 } }),
    step("draft_deferred", 6),
    step("extract_source_note", 7),
  ];
  const judge = (...events: LtmDebugEvent[]) => {
    const [run] = groupOperations(events, Date.parse("2026-10-07T10:30:00.000Z"));
    return {
      status: run.status,
      listed: operationHasProblem(run),
      problems: problemMessages(run, new Map(), translate, "en").length,
      title: operationTitle(run, new Map(), translate, "en"),
      cutStep: deriveOperationStatus([run.events[2]], { run: run.events }),
    };
  };
  assert.deepEqual(judge(...answer, rest, ...end), {
    status: "ok",
    listed: false,
    problems: 0,
    title: "Sent 2 memories to Review",
    cutStep: "ok",
  });
  const stillCut = {
    status: "completed_with_warnings",
    listed: true,
    title: "Kept 2 of 2 candidates, but the model's reply was cut off",
    cutStep: "warning",
  };
  for (const [name, events] of [
    ["the rest never came", [...answer, ...end]],
    ["the rest of another source's answer came", [...answer, { ...rest, sourceNoteId: "source_b" }, ...end]],
  ] as const) {
    const { problems, ...told } = judge(...events);
    assert.deepEqual(told, stillCut, name);
    assert.ok(problems > 0, name);
  }
}

// Titles claim no more than the log proves.
{
  const titleOf = (...events: LtmDebugEvent[]) =>
    operationTitle(groupOperations(events, Date.parse("2026-10-07T10:30:00.000Z"))[0], new Map(), translate, "en");
  const recall = (counted: number, selected: unknown) =>
    event({
      operationId: "op-used",
      action: "recall_explanation",
      status: "ok",
      counts: { selected: counted },
      details: { selected },
    });
  const row = (noteId: string, sectionKey: string) => ({ noteId, sectionKey });
  const twoSections = [row("world_harbor", "facts"), row("world_harbor", "history")];
  assert.equal(titleOf(recall(2, twoSections)), "Used 1 memory in a reply", "two sections of one memory");
  assert.equal(titleOf(recall(3, twoSections)), "Used 3 memories in a reply", "a list the log cut short");
  assert.equal(titleOf(recall(2, "truncated")), "Used 2 memories in a reply");
  const leftOut = (counted: number, rejected: unknown) =>
    recallMemoryCounts({
      ...recall(2, twoSections),
      counts: { rejected: counted },
      details: { selected: twoSections, rejected },
    }).rejected;
  const threeLeftOut = [row("world_mill", "facts"), row("world_mill", "history"), row("world_harbor", "motif")];
  assert.equal(leftOut(3, threeLeftOut), 1, "one memory left out, and one used in part");
  assert.equal(leftOut(9, threeLeftOut), 9, "a list the log cut short");
  assert.deepEqual(
    recallMemoryCounts({ ...recall(1, [{}]), counts: {}, details: { selected: [{}], rejected: [{}] } }),
    { selected: 1, rejected: 1 },
    "a row without an id is a memory of its own",
  );
  assert.deepEqual(
    recallMemories([], [{ noteId: "world_harbor", memoryUsed: true }]).map(({ added, parts }) => [
      added,
      parts[0]!.added,
    ]),
    [[true, false]],
    "a used memory whose selected row the log cut stays an added one",
  );
  // Every memory is one entry, added when the reply used any part of it, with its parts in order.
  assert.deepEqual(
    recallMemories(twoSections, [...threeLeftOut, {}, {}]).map(({ noteId, added, parts }) => [
      noteId,
      added,
      parts.map((part) => [part.row.sectionKey, part.added]),
    ]),
    [
      [
        "world_harbor",
        true,
        [
          ["facts", true],
          ["history", true],
          ["motif", false],
        ],
      ],
      [
        "world_mill",
        false,
        [
          ["facts", false],
          ["history", false],
        ],
      ],
      ["", false, [[undefined, false]]],
      ["", false, [[undefined, false]]],
    ],
  );

  const extracted = (units: number, mutations?: number) => [
    event({
      operationId: "op-read",
      action: "evidence_units_compiled",
      status: "ok",
      counts: { units, totalCandidates: units },
    }),
    event({
      operationId: "op-read",
      action: "draft_deferred",
      phase: "draft",
      status: "ok",
      counts: mutations === undefined ? {} : { mutations },
    }),
    event({ operationId: "op-read", action: "extract_source_note", status: "ok" }),
  ];
  assert.equal(titleOf(...extracted(8, 7)), "Sent 7 memories to Review", "two facts about one memory");
  assert.equal(titleOf(...extracted(8)), "Sent 8 memories to Review", "a log without the number of suggestions");

  const save = (ts: string) => [
    event({ operationId: "op-save", action: "apply_draft", phase: "apply", status: "started", ts }),
    event({
      operationId: "op-save",
      action: "mutations_selected",
      phase: "apply",
      status: "ok",
      ts,
      mutationIds: ["change-1", "change-2"],
      details: { skippedMutationIds: [] },
    }),
  ];
  const finished = event({ operationId: "op-save", action: "apply_draft", phase: "apply", status: "ok" });
  assert.equal(titleOf(...save(finished.ts), finished), "Saved 2 changes");
  assert.equal(titleOf(...save("2026-10-07T08:00:00.000Z")), "A save never reported finishing");
  assert.doesNotMatch(titleOf(...save("2026-10-07T10:29:00.000Z")), /Saved/u, "a save still running");
}

// Every count an AI check logs about its memories has a label; the ones about the exchange stay in the copied JSON.
{
  const checked = event({
    operationId: "op-counts",
    action: "story_dates_chunk",
    status: "ok",
    counts: { pieces: 4, answered: 3, sections: 2, removed: 1, relationships: 5, responseChars: 900, round: 1 },
  });
  assert.deepEqual(countRows([checked], translate, "en"), [
    ["Chat pieces", "4"],
    ["Answered", "3"],
    ["Sections", "2"],
    ["Removed", "1"],
    ["Relationships", "5"],
  ]);
}

// A started-only operation with no completion past the threshold reads "No completion
// recorded"; a recent one still reads "Running".
const now = Date.parse("2026-10-07T12:00:00.000Z");
const stale = [
  event({ operationId: "op-stale", action: "extract_source_note", status: "started", ts: "2026-10-05T10:00:00.000Z" }),
];
assert.equal(deriveOperationStatus(stale, { now, staleMs: LTM_DEBUG_STALE_OPERATION_MS }), "incomplete");
const live = [
  event({ operationId: "op-live", action: "extract_source_note", status: "started", ts: "2026-10-07T11:59:00.000Z" }),
];
assert.equal(deriveOperationStatus(live, { now, staleMs: LTM_DEBUG_STALE_OPERATION_MS }), "started");
assert.equal(deriveOperationStatus(stale), "started", "without a threshold a started-only run stays Running");
assert.deepEqual(
  groupOperations([...stale, ...live], now).map((operation) => [operation.status, operationHasProblem(operation)]),
  [
    ["started", false],
    ["incomplete", true],
  ],
  "a stuck run is a problem, a running one is not",
);

// A background import passes over a source that just failed and carries on with the others, so its failure is settled
// only once later runs of the same chat and source read everything it failed on.
{
  const autoImport = (
    operationId: string,
    time: string,
    details?: Record<string, unknown>,
    fields: Partial<LtmDebugEvent> = {},
  ) =>
    event({
      operationId,
      action: "auto_import",
      status: "ok",
      ts: `2026-10-07T${time}:00.000Z`,
      chatId: "chat-a",
      source: "messages",
      details,
      ...fields,
    });
  const failed = autoImport("failed", "10:00", { failedSourceIds: ["piece-1", "piece-2"] }, { status: "error" });
  const failedAfter = (later: LtmDebugEvent[], first = failed) =>
    groupOperations([first, ...later], now).find((operation) => operation.operationId === "failed")!;
  const both = { readSourceIds: ["piece-1", "piece-2"] };
  const unsettled: Array<[string, LtmDebugEvent[], LtmDebugEvent?]> = [
    ["another piece read three minutes later", [autoImport("other", "10:03", { readSourceIds: ["piece-3"] })]],
    [
      "a run that only left pieces waiting in Review",
      [autoImport("waiting", "10:03", undefined, { counts: { imported: 0 } })],
    ],
    ["one of its two pieces read", [autoImport("half", "11:00", { readSourceIds: ["piece-1"] })]],
    ["both read, but before it failed", [autoImport("earlier", "09:00", both)]],
    ["both read for another chat", [autoImport("elsewhere", "11:00", both, { chatId: "chat-b" })]],
    ["both read as another kind of source", [autoImport("summaries", "11:00", both, { source: "chats" })]],
    [
      "a record from before the ids were kept",
      [autoImport("later", "11:00", both)],
      autoImport("failed", "10:00", undefined, { status: "error" }),
    ],
  ];
  for (const [name, later, first] of unsettled) {
    const operation = failedAfter(later, first);
    assert.equal(operation.status, "error", name);
    assert.equal(operationHasProblem(operation), true, name);
  }
  const settled = failedAfter([
    autoImport("second", "11:00", { readSourceIds: ["piece-2", "piece-3"] }),
    autoImport("third", "11:30", { readSourceIds: ["piece-1"], failedSourceIds: ["piece-4"] }, { status: "error" }),
  ]);
  assert.equal(settled.status, "fixed", "two later runs read one failed piece each");
  assert.equal(operationHasProblem(settled), false);
}

// What a run did with one memory comes from its structured ids only.
{
  const recall = {
    operationId: "op-recall",
    events: [
      event({
        operationId: "op-recall",
        action: "recall_explanation",
        status: "ok",
        details: {
          selected: [{ noteId: "world_harbor", score: 0.5 }],
          rejected: [{ noteId: "world_tower", score: 0.2, rejectionReason: "budget" }],
        },
      }),
    ],
  };
  assert.deepEqual(memoryPartInOperation(recall, "world_harbor"), {
    kind: "added",
    score: 0.5,
    rejectionReason: null,
  });
  assert.deepEqual(memoryPartInOperation(recall, "world_tower"), {
    kind: "not_added",
    score: 0.2,
    rejectionReason: "budget",
  });
  assert.equal(memoryPartInOperation(recall, "world_unknown"), null);
}

// Runs are listed by calendar day in the reader's own time zone, not by hours passed.
{
  const at = (day: number, hour: number) => new Date(2026, 9, day, hour, 30);
  assert.equal(daysAgo(at(7, 0).toISOString(), at(7, 23).getTime()), 0);
  assert.equal(daysAgo(at(6, 23).toISOString(), at(7, 0).getTime()), 1);
  assert.equal(daysAgo("not a date", at(7, 0).getTime()), null);
}

// Id replacement matches whole tokens, so an id that is a prefix of an
// unknown id is left intact.
const titles = new Map([["character_mara", "Mara Quill"]]);
assert.equal(
  humanizeDebugText("missing note character_mara_missing", titles, "an internal record"),
  "missing note character_mara_missing",
);
assert.equal(humanizeDebugText("loaded character_mara", titles, "an internal record"), "loaded Mara Quill");
assert.equal(
  humanizeDebugText("draft 11111111-2222-3333-4444-555555555555", titles, "an internal record"),
  "draft an internal record",
);

// Only note-id-shaped ids are collected for the titles lookup, from
// structured fields and prose; UUIDs and ordinary words are not requested.
const overlongId = `source_${"x".repeat(120)}`;
const atCapId = `source_${"y".repeat(113)}`;
const collected = collectDebugNoteIds([
  event({
    operationId: "op-ids",
    action: "extract_source_note",
    status: "error",
    sourceNoteId: "source_a",
    error: { message: "record 11111111-2222-3333-4444-555555555555 missing" },
    details: {
      summary: "world_lantern_guild_v2 and character_mara_missing ready",
      targetNoteIds: [
        "world_target_only",
        "single",
        atCapId,
        overlongId,
        "",
        "World_uppercase",
        "world__invalid",
        "world_bad-id",
        "world_newline\n",
        "11111111-2222-3333-4444-555555555555",
        null,
        42,
      ],
    },
  }),
]);
assert.deepEqual(collected, [
  "character_mara_missing",
  "single",
  "source_a",
  atCapId,
  "world_lantern_guild_v2",
  "world_target_only",
]);

// A prose token past the 120-char id cap is not requested, so one long word
// cannot fail the whole batch and blank every title.
assert.equal(atCapId.length, 120);
assert.deepEqual(
  collectDebugNoteIds([
    event({
      operationId: "op-overlong",
      action: "extract_source_note",
      status: "error",
      error: { message: `${overlongId} ${atCapId}` },
    }),
  ]),
  [atCapId],
);

// Durations read in the unit that fits: ms under a second, seconds (one decimal under
// 10 s) under a minute, then minutes and seconds.
for (const [ms, expected] of [
  [0, "0 ms"],
  [999, "999 ms"],
  [1_000, "1.0 s"],
  [9_999, "9.9 s"],
  [10_000, "10 s"],
  [59_999, "59 s"],
  [60_000, "1 min 0 s"],
  [74_000, "1 min 14 s"],
] as const) {
  assert.equal(formatDuration(ms, "en", translate), expected, `${ms} ms`);
}

// Ages round down to whole seconds, minutes, hours and days; a timestamp ahead of the clock reads as now.
const ageNow = Date.parse("2026-10-12T12:00:00.000Z");
for (const [ago, expected] of [
  [0, "0 sec. ago"],
  [59_000, "59 sec. ago"],
  [60_000, "1 min. ago"],
  [3_599_000, "59 min. ago"],
  [3_600_000, "1 hr. ago"],
  [86_399_000, "23 hr. ago"],
  [86_400_000, "1 day ago"],
  [-5_000, "0 sec. ago"],
] as const) {
  assert.equal(formatAge(new Date(ageNow - ago).toISOString(), "en", ageNow), expected, `${ago} ms ago`);
}
assert.equal(formatAge("not a date", "en", ageNow), "");

// Slurp's memory switches: the ask happens only when Slurp answers with that switch off, and it changes nothing itself.
const offer = async (
  read: () => Promise<{ flavourFromAgents?: boolean; shareWithMemory?: boolean }>,
  answer: boolean,
  setting: "flavourFromAgents" | "shareWithMemory" = "flavourFromAgents",
) => {
  const calls = { confirm: 0 };
  const outcome = await askSlurpMemories({
    setting,
    read,
    confirm: () => (calls.confirm++, answer),
  });
  return { outcome, ...calls };
};
void (async () => {
  assert.deepEqual(await offer(async () => ({ flavourFromAgents: false }), true), {
    outcome: "accepted",
    confirm: 1,
  });
  assert.deepEqual(await offer(async () => ({ flavourFromAgents: false }), false), {
    outcome: "declined",
    confirm: 1,
  });
  assert.deepEqual(await offer(async () => ({ flavourFromAgents: true }), true), {
    outcome: "skipped",
    confirm: 0,
  });
  assert.deepEqual(
    await offer(async () => {
      throw new Error("Slurp is not installed");
    }, true),
    { outcome: "skipped", confirm: 0 },
  );
  // Each switch is read on its own: the add offer ignores the read switch, and an older Slurp without it skips.
  assert.deepEqual(
    await offer(async () => ({ flavourFromAgents: false, shareWithMemory: true }), true, "shareWithMemory"),
    { outcome: "skipped", confirm: 0 },
  );
  assert.deepEqual(
    await offer(async () => ({ flavourFromAgents: true, shareWithMemory: false }), true, "shareWithMemory"),
    {
      outcome: "accepted",
      confirm: 1,
    },
  );
  assert.deepEqual(await offer(async () => ({ flavourFromAgents: false }), true, "shareWithMemory"), {
    outcome: "skipped",
    confirm: 0,
  });
  console.log("long-term-memory slurp memory offer: ok");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

// soup/ltm-settings-tidy: a form saved as Custom resets to the preset its weights are closest to.
{
  const weights = (semantic: number, lexical: number, graph: number, keyword: number) => ({
    longTermMemorySemanticWeight: semantic,
    longTermMemoryLexicalWeight: lexical,
    longTermMemoryGraphWeight: graph,
    longTermMemoryKeywordWeight: keyword,
  });
  assert.equal(nearestRecallPreset(weights(0.7, 0.42, 0.105, 0.56)), "balanced", "untouched Balanced stays Balanced");
  assert.equal(nearestRecallPreset(weights(0.91, 0.525, 0.42, 0.56)), "story", "a tweaked Story weight stays Story");
  assert.equal(nearestRecallPreset(weights(0.7, 0.525, 0, 0.56)), "story", "Story with links switched off stays Story");
  assert.equal(nearestRecallPreset(weights(0.2, 0.7, 0, 0.56)), "exact", "a tweaked Exact weight stays Exact");
  assert.equal(nearestRecallPreset(weights(0.7, 0.28, 0.25, 0.5)), "broad", "a tweaked Broad weight stays Broad");
}

// The card names at most one problem, in a fixed order, and counts what a limit cut from the recall's explanation.
{
  const attempt = (outcome: "completed" | "skipped" | "failed" | "cancelled", extra: Record<string, unknown> = {}) =>
    ({
      version: 1,
      chatId: "c",
      attemptId: "a",
      at: "2026-01-01T00:00:00.000Z",
      outcome,
      debugEnabled: true,
      confirmed: false,
      ...extra,
    }) as never;
  const saveFailed = { cause: "Provider error" };
  const leftOut = { count: 2, limit: "budget" } as const;
  const all = { recall: attempt("failed"), saveFailed, needsSetup: true, leftOut };
  assert.equal(pickCardProblem(all)?.kind, "recall", "all four at once: recall first");
  assert.equal(pickCardProblem({ ...all, recall: null })?.kind, "saveFailed", "then a failed save");
  assert.equal(pickCardProblem({ ...all, recall: null, saveFailed: null })?.kind, "setup", "then no extraction model");
  assert.equal(pickCardProblem({ ...all, recall: null, saveFailed: null, needsSetup: false })?.kind, "leftOut");
  assert.equal(pickCardProblem({ recall: null, saveFailed: null, needsSetup: false, leftOut: null }), null);
  assert.equal(
    pickCardProblem({ recall: null, saveFailed: null, needsSetup: false, leftOut: { count: 0, limit: "budget" } }),
    null,
    "nothing cut is no problem",
  );
  const base = "ui.longTermMemory.lastinjectionsummary.";
  assert.equal(recallProblemKey(attempt("cancelled")), `${base}recallCancelled`);
  assert.equal(recallProblemKey(attempt("failed")), `${base}recallFailed`);
  assert.equal(recallProblemKey(attempt("skipped", { reason: "empty_query" })), `${base}recallSkippedEmptyQuery`);
  assert.equal(recallProblemKey(attempt("skipped", { reason: "prompt_budget" })), `${base}recallSkippedPromptBudget`);
  assert.equal(
    recallProblemKey(attempt("skipped", { reason: "chat_not_found" })),
    `${base}recallSkippedChatUnavailable`,
  );
  assert.equal(recallProblemKey(attempt("skipped")), `${base}recallSkipped`);
  assert.equal(recallProblemKey(attempt("completed")), `${base}recallNotConfirmed`);
  for (const key of Object.keys(english).filter((k) => k.startsWith(`${base}recall`)))
    assert.ok(!/^The latest recall/u.test((english as Record<string, string>)[key]!), `${key} says the reason only`);

  const explanation = (selected: unknown[], rejected: unknown[]) => ({ details: { selected, rejected } });
  assert.equal(leftOutFromExplanation(undefined), null, "explanations off: nothing to say");
  assert.equal(leftOutFromExplanation(explanation([], [{ noteId: "x", rejectionReason: "score_threshold" }])), null);
  assert.deepEqual(
    leftOutFromExplanation(
      explanation(
        [{ noteId: "a" }],
        [
          { noteId: "b", rejectionReason: "budget" },
          { noteId: "b", rejectionReason: "budget" },
          { noteId: "c", rejectionReason: "lower_rank" },
          { noteId: "d", rejectionReason: "lower_rank" },
          { noteId: "a", rejectionReason: "budget" },
          { noteId: "e", rejectionReason: "prompt_budget" },
        ],
      ),
    ),
    { count: 3, limit: "lower_rank" },
    "each memory once, none already added, the limit that cut more",
  );
  assert.equal(
    leftOutFromExplanation(
      explanation(
        [],
        [
          { noteId: "a", rejectionReason: "budget" },
          { noteId: "b", rejectionReason: "lower_rank" },
        ],
      ),
    )?.limit,
    "budget",
    "a tie names the token limit",
  );
}

// Part 3 of the card: what "new" means (after the last recall), and the one sentence for a hide.
{
  const saved = (chatId: string, ts: string, applied: number, action = "auto_import") =>
    ({ ts, action, status: "ok", chatId, counts: { applied } }) as never;
  const events = [
    saved("c", "2026-01-01T10:00:00.000Z", 3),
    saved("c", "2026-01-01T12:00:00.000Z", 2),
    saved("other", "2026-01-01T12:00:00.000Z", 9),
    saved("c", "2026-01-01T12:00:00.000Z", 5, "import_sources"),
  ];
  const noon = Date.parse("2026-01-01T11:00:00.000Z");
  assert.equal(autoImportSavedSince(events, "c", noon), 2, "this chat's background saves after the recall");
  assert.equal(autoImportSavedSince(events, "c", 0), 5, "no recall yet counts them all");
  assert.equal(autoImportSavedSince(events, "c", Date.parse("2026-01-02T00:00:00.000Z")), 0);
  assert.equal(lastRecallAt(null), 0);
  assert.equal(lastRecallAt({ dispatchedAt: null, attempt: null }), 0);
  assert.equal(
    lastRecallAt({ dispatchedAt: "2026-01-01T10:00:00.000Z", attempt: { at: "2026-01-01T11:00:00.000Z" } }),
    noon,
    "a later attempt that sent nothing still counts as the next reply",
  );
  const hidden = { from: 12, to: 25, at: "2026-01-01T12:00:00.000Z" };
  assert.equal(hiddenSince(hidden, noon), hidden);
  assert.equal(hiddenSince(hidden, Date.parse(hidden.at)), null, "gone once a reply's recall ran after the hide");
  assert.equal(hiddenSince(null, 0), null);
  assert.deepEqual(ltmHiddenLine({ from: 12, to: 25 }), [
    "ui.longTermMemory.lastinjectionsummary.hiddenRange",
    { from: 12, to: 25 },
  ]);
  assert.deepEqual(ltmHiddenLine({ from: 7, to: 7 }), [
    "ui.longTermMemory.lastinjectionsummary.hiddenOne",
    { from: 7 },
  ]);
  const closeA = markLtmCardOpen("c");
  const closeB = markLtmCardOpen("c");
  closeA();
  assert.ok(isLtmCardOpen("c"), "two cards open: one closing leaves the chat open");
  closeB();
  assert.ok(!isLtmCardOpen("c"));
  // The hidden-messages toast: the first read of a chat is silent, a new hide speaks once, an open card keeps it quiet.
  const first = hiddenToastStep(undefined, { at: "t1" }, false);
  assert.deepEqual(first, { seen: "t1", say: false });
  assert.deepEqual(hiddenToastStep(first.seen, { at: "t1" }, false), { seen: "t1", say: false });
  assert.deepEqual(hiddenToastStep("t1", { at: "t2" }, false), { seen: "t2", say: true });
  assert.deepEqual(hiddenToastStep("t1", { at: "t2" }, true), { seen: "t2", say: false });
  assert.deepEqual(hiddenToastStep("t2", null, false), { seen: "t2", say: false });
  assert.deepEqual(hiddenToastStep(undefined, null, false), { seen: "", say: false });
}

// The Agent activity icon: it spins while memory reads and shows a dot when saving failed, and nothing else lights it.
{
  assert.deepEqual(activitySignalOf({ reading: false, saveFailed: null }), { busy: false, alert: false });
  assert.deepEqual(activitySignalOf({ reading: true, saveFailed: null }), { busy: true, alert: false });
  assert.deepEqual(activitySignalOf({ reading: false, saveFailed: { cause: null } }), { busy: false, alert: true });
  assert.deepEqual(activitySignalOf({ reading: true, saveFailed: { cause: "Timed out" } }), {
    busy: true,
    alert: true,
  });
  // Try again is kept per chat and tells every listener, so the surface's dot clears when the panel retries.
  let heard = 0;
  const stop = subscribeRetried(() => (heard += 1));
  assert.equal(retriedAtOf("chat-a"), 0);
  assert.equal(retriedAtOf(null), 0);
  markRetried("chat-a", 123);
  assert.equal(retriedAtOf("chat-a"), 123);
  assert.equal(retriedAtOf("chat-b"), 0, "a retry in one chat leaves the others");
  assert.equal(heard, 1);
  stop();
  markRetried("chat-a", 456);
  assert.equal(heard, 1, "a stopped listener hears nothing");
  // Try again marks the failed read's own time: that failure is hidden, a later one shows again.
  const failedAt = Date.parse("2026-11-14T10:00:00.000Z");
  markRetried("chat-c", failedAt);
  assert.equal(
    failedAt > retriedAtOf("chat-c"),
    false,
    "the retried failure is hidden whatever the browser clock says",
  );
  assert.equal(failedAt + 1 > retriedAtOf("chat-c"), true, "a later failure shows again");
  // The entry is cleared only when the last mount for the chat leaves, once.
  const surface = claimActivityOwner("chat-a");
  const panel = claimActivityOwner("chat-a");
  const other = claimActivityOwner("chat-b");
  assert.equal(surface(), false, "the panel still owns the chat");
  assert.equal(surface(), false, "a second release of the same mount counts nothing");
  assert.equal(other(), true, "another chat has its own count");
  assert.equal(panel(), true, "the last mount clears");
  assert.equal(claimActivityOwner("chat-a")(), true, "a later mount starts a new count");
}

{
  // An event dated past today shows its date, not "Today".
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  const keys = (key: string) => key;
  assert.notEqual(dayLabel(tomorrow, keys, "en"), "ui.longTermMemory.activityview.groupToday");
  assert.equal(whenLabel(tomorrow, keys, "en").startsWith(dayLabel(tomorrow, keys, "en")), true);

  // The recorded memory total is used when the log cut the section rows.
  assert.deepEqual(
    recallMemoryCounts(
      event({
        operationId: "op-cut",
        action: "recall_explanation",
        status: "ok",
        counts: { selected: 81, selectedMemories: 40, rejected: 0, rejectedMemories: 0 },
      }),
    ),
    { selected: 40, rejected: 0 },
  );

  // Search finds the not-added label, the change summary, a problem's advice and the sent text.
  const [run] = groupOperations(
    [
      event({
        operationId: "op-search",
        action: "recall_explanation",
        status: "ok",
        details: { selected: [], rejected: [{ noteId: "n1" }], sentText: ["the lantern ", "is lit"] },
      }),
      event({
        operationId: "op-search",
        action: "evidence_units_compiled",
        status: "ok",
        details: { mutationKinds: { create_note: 2 } },
      }),
      event({ operationId: "op-search", action: "extract_source_note", status: "error" }),
    ],
    Date.parse("2026-10-07T10:30:00.000Z"),
  );
  const text = operationSearchText(run!, new Map(), (id) => id, keys, "en");
  for (const shown of ["notaddedcount", "changesnew", "tryrecordedproblem", "the lantern is lit"])
    assert.equal(text.includes(shown), true, shown);
}

console.log("long-term-memory debug-activity helpers: ok");
