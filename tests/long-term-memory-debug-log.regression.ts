import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";
import { runRegressionToCompletion } from "./regression-helpers.ts";

async function main() {
  const {
    LTM_DEBUG_MAX_EVENT_BYTES,
    LTM_DEBUG_MAX_LOG_BYTES,
    LTM_DEBUG_TRIM_TARGET_BYTES,
    clearLtmDebugLog,
    ltmDebugLogHoldsDeletedText,
    readLtmDebugLog,
    recordLtmDebugEvent,
    removeLtmNotesFromDebugLog,
    renameLtmSourceInDebugLog,
  } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/maintenance/debug-log.ts");
  const { recalledMessageId } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/recall/recalled-message.ts");
  const { getLongTermMemoryDirectories } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/persistence/paths.ts");
  const { configurePackageRuntime } =
    await import("../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory/package-runtime.ts");
  const root = await mkdtemp(join(tmpdir(), "marinara-ltm-debug-log-"));
  const runtime = { ...ltmTestRuntime(root), logger: { debug() {}, info() {}, warn() {}, error() {} } };
  const releaseHost = configurePackageRuntime(runtime);
  try {
    const boundedCounts = await recordLtmDebugEvent({
      root,
      phase: "diagnostic",
      action: "bounded-counts",
      status: "ok",
      counts: Object.fromEntries(
        Array.from({ length: 200 }, (_, index) => [`${index}-${"count-key-".repeat(40)}`, index]),
      ),
    });
    assert.ok(boundedCounts?.counts);
    assert.equal(Object.keys(boundedCounts.counts).length, 80);
    assert.equal(
      Object.keys(boundedCounts.counts).every((key) => key.length <= 240),
      true,
    );
    const oversized = await recordLtmDebugEvent({
      root,
      phase: "diagnostic",
      action: "x".repeat(1_000),
      status: "error",
      message: "界".repeat(10_000),
      uiSummary: "界".repeat(10_000),
      error: new Error("e".repeat(10_000)),
      counts: Object.fromEntries(Array.from({ length: 200 }, (_, index) => [`${index}-${"界".repeat(300)}`, index])),
      diagnostics: Array.from({ length: 200 }, (_, index) => ({
        index,
        text: "d".repeat(10_000),
        nested: { one: { two: { three: { four: { five: "too deep" } } } } },
      })),
      details: Object.fromEntries(
        Array.from({ length: 200 }, (_, index) => [`key-${index}`, ["v".repeat(10_000), "discarded"]]),
      ),
    });
    assert.ok(oversized);
    assert.equal(oversized.action.length, 120);
    assert.equal(oversized.message, undefined);
    assert.equal(oversized.counts, undefined);
    assert.equal(oversized.diagnostics, undefined);
    const debugPath = getLongTermMemoryDirectories(root).debugLog;
    const firstLine = (await readFile(debugPath, "utf8")).trim().split("\n")[1]!;
    assert.equal(Buffer.byteLength(`${firstLine}\n`) <= LTM_DEBUG_MAX_EVENT_BYTES, true);
    assert.deepEqual(JSON.parse(firstLine), oversized);

    // Sent text is only recorded while every memory in it exists, so the memories need files.
    const worldFolder = join(getLongTermMemoryDirectories(root).vault, "world");
    await mkdir(worldFolder, { recursive: true });
    for (let index = 0; index < 90; index += 1) await writeFile(join(worldFolder, `world_${index}.json`), "{}");

    // The memory text a recall sent is kept whole when it fits, and never costs the event its other details.
    const candidates = Array.from({ length: 60 }, (_, index) => ({
      noteId: `world_${index}`,
      reasons: ["r".repeat(300)],
    }));
    const recallEvent = (sentText: string) =>
      recordLtmDebugEvent({
        root,
        phase: "retrieval",
        action: "recall_explanation",
        status: "ok",
        sentText,
        details: { selected: candidates, rejected: candidates },
      });
    const shortText = `Memories\n${"One line about the harbour. ".repeat(200)}`;
    const kept = await recallEvent(shortText);
    assert.equal((kept?.details?.sentText as string[]).join(""), shortText);
    assert.equal(kept?.details && "sentTextCut" in kept.details, false);
    for (const longText of ["a".repeat(100_000), "界".repeat(100_000), '"\n'.repeat(50_000)]) {
      const cut = await recallEvent(longText);
      const text = (cut?.details?.sentText as string[]).join("");
      assert.ok(text.length > 1_000 && longText.startsWith(text), "the start of an over-long text is kept");
      assert.equal(cut?.details?.sentTextCut, true, "and the event says it was cut");
      assert.deepEqual(cut?.details?.selected, candidates);
      assert.deepEqual(cut?.details?.rejected, candidates);
      assert.ok(Buffer.byteLength(`${JSON.stringify(cut)}\n`) <= LTM_DEBUG_MAX_EVENT_BYTES);
    }
    // A character of two code units is kept whole or left out, wherever a piece or the kept text ends.
    for (const offset of ["", "a"]) {
      const emojiText = offset + "🌊".repeat(50_000);
      const cut = await recallEvent(emojiText);
      const pieces = cut?.details?.sentText as string[];
      assert.ok(pieces.length > 1 && emojiText.startsWith(pieces.join("")));
      assert.equal(
        pieces.some((piece) => /[\ud800-\udbff]$/.test(piece)),
        false,
      );
    }
    // An event with too little room left for a first piece gives the text up, never its details.
    const withRoomLeft = async (bytes: number) => {
      const details = (fill: number) => ({
        rows: Array.from({ length: 32 }, () => "r".repeat(1_950)),
        fill: ["f".repeat(Math.floor(fill / 2)), "f".repeat(Math.ceil(fill / 2))],
      });
      const record = (fill: number, sentText?: string) =>
        recordLtmDebugEvent({
          root,
          phase: "retrieval",
          action: "recall_explanation",
          status: "ok",
          sentText,
          details: details(fill),
        });
      const size = (event: unknown) =>
        Buffer.byteLength(`${JSON.stringify(event)}
`);
      const fill = LTM_DEBUG_MAX_EVENT_BYTES - size(await record(0)) - bytes;
      const event = await record(fill, "a".repeat(5_000));
      assert.ok(size(event) <= LTM_DEBUG_MAX_EVENT_BYTES);
      const { sentText, sentTextCut, ...rest } = event!.details as Record<string, unknown>;
      assert.deepEqual(rest, details(fill), `the details survive with ${bytes} bytes left`);
      return [(sentText as string[] | undefined)?.length, sentTextCut];
    };
    for (const bytes of [0, 1, 20, 40, 500, 1_000])
      assert.deepEqual(await withRoomLeft(bytes), [undefined, undefined], `${bytes} bytes hold no piece`);
    assert.deepEqual(await withRoomLeft(1_100), [1, true]);

    // A memory deleted while the reply was written: its text is not recorded, the rest is.
    const lateRecall = await recordLtmDebugEvent({
      root,
      phase: "retrieval",
      action: "recall_explanation",
      status: "ok",
      sentText: "Two memories.",
      details: {
        selected: [{ noteId: "world_1", score: 2 }, { noteId: "world_deleted" }],
        rejected: [{ noteId: "world_deleted", reasons: ["keyword:harbour"] }],
      },
    });
    assert.deepEqual(lateRecall?.details, {
      selected: [{ noteId: "world_1", score: 2 }, { noteId: "world_deleted" }],
      rejected: [{ noteId: "world_deleted" }],
      sentTextRemoved: true,
    });

    // Deleting memories for good takes their text out of the log and leaves every other line as it was.
    const deletedNotes = (...ids: string[]) =>
      ids.map((id) => ({ id, type: "world", links: [], sections: {} })) as unknown as Parameters<
        typeof removeLtmNotesFromDebugLog
      >[0];
    await rm(debugPath);
    await removeLtmNotesFromDebugLog(deletedNotes("world_1"), root);
    await assert.rejects(stat(debugPath), "a missing log is not created");
    await writeFile(debugPath, "");
    await removeLtmNotesFromDebugLog(deletedNotes("world_1"), root);
    assert.equal((await stat(debugPath)).size, 0);
    const recalled = (noteIds: string[], sentText: string) =>
      recordLtmDebugEvent({
        root,
        phase: "retrieval",
        action: "recall_explanation",
        status: "ok",
        sentText,
        details: {
          selected: noteIds.map((noteId, index) => ({ noteId, score: index + 1, reasons: [`keyword:${noteId}`] })),
          rejected: [{ noteId: "world_3", score: 0.5, reasons: ["keyword:harbour"] }],
        },
      });
    await recalled(["world_1", "world_2"], "The harbour bell. The tower.");
    await recalled(["world_2"], "The tower.");
    await recalled(["world_3"], "The gate.");
    // The row of this memory is cut from the list, but its text is in the event.
    await recalled(
      Array.from({ length: 90 }, (_, index) => `world_${index}`).filter((id) => !["world_1", "world_3"].includes(id)),
      "Many memories.",
    );
    const recorded = (await readFile(debugPath)).toString("latin1").split("\n").slice(0, -1);
    // Lines that are not events, one with bytes that are not UTF-8, and a last line without its line break.
    const damaged = ['{"half":', '\xff\xfe {"noteId":"world_1"}', "", '{ "spaced" : 1 }'];
    const logLines = async () => (await readFile(debugPath)).toString("latin1").split("\n");
    await writeFile(debugPath, Buffer.from([...recorded, ...damaged].join("\n"), "latin1"));
    await removeLtmNotesFromDebugLog(deletedNotes("world_1", "world_89"), root);
    const cleaned = await logLines();
    assert.deepEqual(JSON.parse(cleaned[0]!).details, {
      selected: [
        { noteId: "world_1", score: 1 },
        { noteId: "world_2", score: 2, reasons: ["keyword:world_2"] },
      ],
      rejected: [{ noteId: "world_3", score: 0.5, reasons: ["keyword:harbour"] }],
      sentTextRemoved: true,
    });
    assert.deepEqual(cleaned.slice(1, 3), recorded.slice(1, 3));
    const { selected: listed, ...longRecall } = JSON.parse(cleaned[3]!).details;
    assert.equal(listed.length, 80);
    assert.equal(longRecall.sentText, undefined);
    assert.equal(longRecall.sentTextRemoved, true);
    assert.deepEqual(cleaned.slice(4), damaged);

    // An event recorded while the log is rewritten is kept.
    await writeFile(debugPath, `${recorded.join("\n")}\n`);
    await Promise.all([
      removeLtmNotesFromDebugLog(deletedNotes("world_1"), root),
      recalled(["world_2"], "During the rewrite."),
      removeLtmNotesFromDebugLog(deletedNotes("world_2"), root),
      recordLtmDebugEvent({ root, phase: "diagnostic", action: "during-delete", status: "ok" }),
    ]);
    const raced = await readLtmDebugLog({}, root);
    assert.equal(raced.length, 6);
    assert.equal(raced.at(-1)?.action, "during-delete");
    assert.deepEqual(
      raced.map((event) => event.details?.sentText),
      [undefined, undefined, ["The gate."], undefined, undefined, undefined],
    );

    // A clean-up that failed is known from a file beside the log, so the next start can finish it.
    const { debugUnclean } = getLongTermMemoryDirectories(root);
    const { files } = runtime;
    const write = files.write;
    const failWrites = (...paths: string[]) => {
      files.write = async (path, data) => {
        if (paths.includes(path)) throw new Error("locked file");
        return write(path, data);
      };
    };
    await writeFile(debugPath, `${recorded.join("\n")}\n`);
    assert.equal(await ltmDebugLogHoldsDeletedText(root), false);
    failWrites(debugPath);
    await assert.rejects(removeLtmNotesFromDebugLog(deletedNotes("world_1"), root), /locked file/u);
    await assert.rejects(removeLtmNotesFromDebugLog(deletedNotes("world_2"), root), /locked file/u);
    files.write = write;
    assert.deepEqual(JSON.parse(await readFile(debugUnclean, "utf8")), {
      deleted: ["world_1", "world_2"],
      sources: ["world_1", "world_2"],
    });
    assert.equal(await ltmDebugLogHoldsDeletedText(root), true);
    // A source renamed in the meantime is still looked for.
    await renameLtmSourceInDebugLog("world_2", "world_renamed", root);
    assert.deepEqual(JSON.parse(await readFile(debugUnclean, "utf8")).sources, ["world_1", "world_2", "world_renamed"]);
    await removeLtmNotesFromDebugLog([], root);
    assert.equal(await ltmDebugLogHoldsDeletedText(root), false);
    await assert.rejects(stat(debugUnclean), "nothing is left to clean");
    assert.deepEqual(
      (await readLtmDebugLog({}, root)).map((event) => event.details?.sentText),
      [undefined, undefined, ["The gate."], undefined],
    );
    // After a restart only the file is left. One that cannot be read is reported and stops no later delete.
    await writeFile(debugPath, `${recorded.join("\n")}\n`);
    await writeFile(debugUnclean, '{"deleted":["world_3"],"sources":["world_3"]}');
    assert.equal(await ltmDebugLogHoldsDeletedText(root), true);
    await removeLtmNotesFromDebugLog([], root);
    assert.equal(await ltmDebugLogHoldsDeletedText(root), false);
    assert.equal((await readLtmDebugLog({}, root))[2]?.details?.sentTextRemoved, true);
    await writeFile(debugPath, `${recorded.join("\n")}\n`);
    for (const damaged of ["{", "{}", '{"deleted":"world_3","sources":[]}']) {
      await writeFile(debugUnclean, damaged);
      await removeLtmNotesFromDebugLog(deletedNotes("world_1"), root);
      assert.equal(await readFile(debugUnclean, "utf8"), damaged);
      assert.equal(await ltmDebugLogHoldsDeletedText(root), true, "what an unreadable file named is not known");
    }
    assert.equal((await readLtmDebugLog({}, root))[0]?.details?.sentTextRemoved, true);
    await clearLtmDebugLog(root);
    assert.equal(await ltmDebugLogHoldsDeletedText(root), false);
    await writeFile(debugPath, `${recorded.join("\n")}\n`);
    // Asked while a clean-up runs, the answer is how it ended.
    for (const locked of [true, false]) {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let reached = () => {};
      const rewriting = new Promise<void>((resolve) => (reached = resolve));
      files.write = async (path, data) => {
        if (path === debugPath) {
          reached();
          await held;
          if (locked) throw new Error("locked file");
        }
        return write(path, data);
      };
      const run = removeLtmNotesFromDebugLog(locked ? deletedNotes("world_1") : [], root).catch(() => "failed");
      await rewriting;
      const answer = ltmDebugLogHoldsDeletedText(root);
      release();
      assert.equal(await answer, locked);
      assert.equal(await run, locked ? "failed" : undefined);
      files.write = write;
    }
    // Without the file this process still remembers, and clearing the log ends it.
    failWrites(debugPath, debugUnclean);
    await assert.rejects(removeLtmNotesFromDebugLog(deletedNotes("world_2"), root), /locked file/u);
    files.write = write;
    await assert.rejects(stat(debugUnclean));
    assert.equal(await ltmDebugLogHoldsDeletedText(root), true);
    await clearLtmDebugLog(root);
    assert.equal(await ltmDebugLogHoldsDeletedText(root), false);
    await rm(debugPath);
    for (const text of ["x", "y"]) await recallEvent(text);

    // The stored message a recall answered: named only when the text and the messages before it leave no doubt.
    type Turn = { role: string; content: string };
    const user = (content: string): Turn => ({ role: "user", content });
    const reply = (content: string): Turn => ({ role: "assistant", content });
    const store = (turns: Array<Turn & { extra?: unknown; agentContent?: string }>) =>
      turns.map((turn, index) => ({
        id: `m${index + 1}`,
        chatId: "chat",
        characterId: null,
        activeSwipeIndex: 0,
        extra: {},
        createdAt: "",
        ...turn,
      }));
    const chat = [user("Hello."), reply("Welcome aboard."), user("ok"), reply("Then we sail."), user("ok")];
    const cases: Array<[string, Turn[], ReturnType<typeof store>, string | undefined]> = [
      ["a new reply answers the last message", [user("Where to?")], store([...chat, user("Where to?")]), "m6"],
      ["blank lines are collapsed by Engine", [user("A\n\nB")], store([user("A\n \n\n\nB\n")]), "m1"],
      ["a repeated message is told apart by the ones before it", chat, store(chat), "m5"],
      ["also when it is the earlier one", chat.slice(0, 3), store(chat), "m3"],
      ["a repeated message with nothing before it is not guessed", [user("ok")], store(chat), undefined],
      ["a continued reply answers itself, mid-chat", chat.slice(0, 2), store(chat), "m2"],
      ["an older message must follow the same message", [user("Hi"), reply("Then we sail.")], store(chat), undefined],
      ["the role has to match", [reply("ok")], store([user("ok")]), undefined],
      ["changed text names nothing", [user("OK!")], store(chat), undefined],
      [
        "messages hidden from the AI are passed over",
        [user("Hello."), user("Go on")],
        store([user("Hello."), { ...reply("Hidden"), extra: '{"hiddenFromAI":true}' }, user("Go on"), user("Go on")]),
        "m3",
      ],
      [
        "a whisper is matched by the text agents read",
        [user("Come here. [Private whisper to Mira: run]")],
        store([{ ...user("Come here."), agentContent: "Come here. [Private whisper to Mira: run]" }]),
        "m1",
      ],
      [
        "a second group reply answers the first one, behind its speaker's name",
        [user("Robin: Hello."), reply("Mira: Welcome aboard.")],
        store(chat.slice(0, 2)),
        "m2",
      ],
      [
        "a conversation turn carries its day, time and speaker",
        [user("[22.12 21:14] Robin: Hello."), user('<date="23.12.2026">\nRobin: Later.\n</date>')],
        store([user("Hello."), user("Later.")]),
        "m2",
      ],
      ["a longer message is not its own ending", [user("I said: go, ok")], store([user("ok")]), undefined],
    ];
    // A row one character cannot see may be missing from the prompt, so an earlier match is not certain.
    cases.push([
      "a row hidden from one character leaves a repeated message unnamed",
      [user("Start"), reply("Welcome"), user("ok"), reply("Welcome"), user("ok")],
      store([
        user("Start"),
        reply("Welcome"),
        user("ok"),
        reply("Welcome"),
        { ...reply("Only B"), extra: { hiddenFromAICharacterIds: ["a"] } },
        user("ok"),
      ]),
      undefined,
    ]);
    for (const [name, recalled, stored, expected] of cases)
      assert.equal(recalledMessageId(recalled, stored), expected, name);

    await Promise.all(
      Array.from({ length: 80 }, (_, index) =>
        recordLtmDebugEvent({
          root,
          phase: index % 2 ? "retrieval" : "rebuild",
          action: `rotation-${index}`,
          status: index % 3 ? "ok" : "error",
          diagnostics: Array.from({ length: 30 }, (_, diagnosticIndex) => ({
            diagnosticIndex,
            payload: `${index}:`.padEnd(2_000, "z"),
          })),
        }),
      ),
    );
    assert.equal((await stat(debugPath)).size <= LTM_DEBUG_MAX_LOG_BYTES, true);
    const content = await readFile(debugPath, "utf8");
    assert.equal(content.endsWith("\n"), true);
    const lines = content.trim().split("\n");
    assert.equal(lines.length < 81, true);
    for (const line of lines) assert.doesNotThrow(() => JSON.parse(line));
    for (const [filter, field, expected] of [
      [{ status: "error" as const }, "status", "error"],
      [{ phase: "retrieval" as const }, "phase", "retrieval"],
    ] as const) {
      const filtered = await readLtmDebugLog(filter, root);
      assert.equal(filtered.length > 0, true);
      assert.equal(
        filtered.every((event) => event[field] === expected),
        true,
      );
    }

    // A full log is trimmed well below the cap, so the lines after a trim are plain appends again.
    const largeEvent = (action: string) =>
      recordLtmDebugEvent({
        root,
        phase: "retrieval",
        action,
        status: "ok",
        diagnostics: Array.from({ length: 30 }, (_, diagnosticIndex) => ({
          diagnosticIndex,
          payload: `${action}:`.padEnd(2_000, "z"),
        })),
      });
    let size = (await stat(debugPath)).size;
    let trimmed = false;
    for (let index = 0; index < 80 && !trimmed; index += 1) {
      await largeEvent(`trim-${index}`);
      const next = (await stat(debugPath)).size;
      trimmed = next < size;
      size = next;
    }
    assert.equal(trimmed, true, "filling the log must trim it");
    assert.equal(size <= LTM_DEBUG_TRIM_TARGET_BYTES, true, "a trimmed log must end at or below the trim target");
    const afterTrim = await readFile(debugPath, "utf8");
    await largeEvent("after-trim");
    const afterNext = await readFile(debugPath, "utf8");
    assert.equal(
      afterNext.startsWith(afterTrim),
      true,
      "the line after a trim must be appended, not trigger another rewrite",
    );
  } finally {
    releaseHost();
    await rm(root, { recursive: true, force: true });
  }
  process.stdout.write("Long-Term Memory debug log regression: bounds, rotation, and filters ok\n");
}

void runRegressionToCompletion("long-term-memory-debug-log", main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
