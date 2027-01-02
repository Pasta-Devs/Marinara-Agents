import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runRegressionToCompletion, runWithSafeCleanup } from "./regression-helpers.ts";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";
import { fittingModel } from "./fixtures/fitting-model.ts";

const source = "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory";

async function main() {
  const { configurePackageRuntime } = await import(`${source}/package-runtime.ts`);
  const { LongTermMemoryStorage } = await import(`${source}/persistence/storage.ts`);
  const { applyLtmTidy, previewLtmTidy, scopeLtmTidy, tidyCascadeHeldIds } = await import(
    `${source}/maintenance/tidy.ts`
  );
  const { previewLtmDuplicatePeople } = await import(`${source}/maintenance/duplicate-people.ts`);
  const { previewLtmRelationshipLinks } = await import(`${source}/maintenance/link-relationships.ts`);
  const { readLtmDebugLog } = await import(`${source}/maintenance/debug-log.ts`);
  const { applyLtmSectionTidy, previewLtmSectionTidy, sectionTidyRevision } = await import(
    `${source}/maintenance/tidy-sections.ts`
  );
  const { projectLtmDraftMutationGroup } = await import(`${source}/drafts/draft-projector.ts`);
  const { absorbedPieceEvidence, absorbsSource, sourceContribution } = await import(
    `${source}/persistence/section-contributions.ts`
  );
  const { LongTermMemoryDraftStore } = await import(`${source}/drafts/draft-store.ts`);
  const {
    LTM_TIDY_APPLY_MAX_NOTES,
    ltmAiCheckPreviewRequestSchema,
    ltmTidyApplyRequestSchema,
    ltmTidyPreviewRequestSchema,
  } =
    await import("../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts");

  const dataDir = await mkdtemp(join(tmpdir(), "marinara-ltm-tidy-"));
  const root = join(dataDir, "long-term-memory");
  const logger = { debug() {}, info() {}, warn() {}, error() {} };
  const releaseHost = configurePackageRuntime({ ...ltmTestRuntime(dataDir), logger });
  const timestamp = "2026-10-20T00:00:00.000Z";
  const chatA = { chatId: "chat-a", chatIds: ["chat-a"] };
  const chatB = { chatId: "chat-b", chatIds: ["chat-b"] };
  let counter = 0;
  const note = (
    type: string,
    title: string,
    text: string,
    scope: Record<string, unknown> = chatA,
    extra: Record<string, unknown> = {},
  ) => ({
    id: `${type}_${(counter++).toString(16).padStart(8, "0")}`,
    title,
    type,
    modes: ["roleplay"],
    scope,
    tags: [],
    keywords: [],
    links: [],
    sections: { facts: { text, updatedAt: timestamp } },
    ...extra,
  });
  const storage = new LongTermMemoryStorage(root);
  const model = { name: "Fictional Provider", model: "fictional-model-1", maxOutputTokens: 4000 };

  await runWithSafeCleanup(
    "LTM tidy",
    async () => {
      await storage.initializeLtmStore();
      const bell1 = await storage.createNote(note("world", "Harbor bell rings", "The harbor bell rings at dusk."));
      const bell2 = await storage.createNote(note("world", "Dusk bell", "At dusk the harbor bell rings twice."));
      const empty = await storage.createNote(note("world", "Nothing happened", "Nothing happened."));
      const lamp = await storage.createNote(note("world", "Lamp oil", "Lamps burn whale oil in Brindle Cove."));
      const otherChat1 = await storage.createNote(note("world", "Harbor bell", "The harbor bell rings.", chatB));
      const otherChat2 = await storage.createNote(note("world", "Bell at dusk", "A bell rings at dusk.", chatB));
      const tone1 = await storage.createNote(note("tone", "Gentle tone", "The mood is gentle."));
      const archived = await storage.createNote(note("world", "Old bell", "Old bell.", chatA, { status: "archived" }));
      const sourceNote = await storage.createNote(
        note("source", "Harbor log", "Harbor log text.", chatA, {
          tags: ["source_summary"],
          provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "harbor-1" },
        }),
      );
      const derived = await storage.createNote(
        note("world", "Derived bell", "Derived from the log.", chatA, {
          links: [{ relation: "extracted_from", target: sourceNote.id }],
        }),
      );

      // Which memories reach the model: same type and place only; sources and archived notes never do.
      const prompts: string[] = [];
      const reply = (keep: string, archive: string[], reason = "duplicate") =>
        JSON.stringify({ groups: [{ keep, archive, reason }] });
      const shortIdOf = (prompt: string, title: string) =>
        prompt
          .split("\n")
          .find((line) => line.includes(title))
          ?.split(" | ")[0];
      const before = JSON.stringify(await storage.listNotes());
      const preview = await previewLtmTidy({
        root,
        storage,
        languageModel: model as never,
        complete: async (messages) => {
          const prompt = messages[1]!.content;
          prompts.push(prompt);
          if (prompt.includes("Harbor bell rings")) {
            // Reply with short ids (and one id from nowhere, a repeat of a kept id, and bad JSON-shaped noise).
            return `\`\`\`json\n${JSON.stringify({
              groups: [
                {
                  keep: shortIdOf(prompt, "Harbor bell rings"),
                  archive: [shortIdOf(prompt, "Dusk bell")],
                  reason: "duplicate",
                },
                { keep: null, archive: [shortIdOf(prompt, "Nothing happened")], reason: "placeholder" },
                { keep: "m1", archive: ["m99"], reason: "covered" },
                {
                  keep: shortIdOf(prompt, "Lamp oil"),
                  archive: [shortIdOf(prompt, "Harbor bell rings")],
                  reason: "covered",
                },
                "junk",
              ],
            })}\n\`\`\``;
          }
          return reply(shortIdOf(prompt, "Harbor bell")!, [shortIdOf(prompt, "Bell at dusk")!]);
        },
      });
      assert.equal(JSON.stringify(await storage.listNotes()), before, "preview changes nothing");
      assert.equal(
        prompts.length,
        2,
        "one call per same-place group with two or more memories; the lone tone note is skipped",
      );
      for (const prompt of prompts) {
        assert.ok(!prompt.includes("Old bell"), "archived notes are not sent");
        assert.ok(!prompt.includes("Harbor log"), "source notes are not sent");
        assert.ok(!prompt.includes(bell1.id), "real ids are never sent to the model");
        assert.ok(!(prompt.includes("Harbor bell rings") && prompt.includes("Bell at dusk")), "chats are not mixed");
      }
      assert.equal(preview.total, 8, "every non-source, non-archived memory counts");
      assert.equal(preview.checked, 7);
      assert.equal(preview.truncated, false);
      assert.equal(preview.failedChunks, 0);
      const byReason = (reason: string) => preview.suggestions.filter((suggestion) => suggestion.reason === reason);
      assert.deepEqual(
        byReason("duplicate").map((suggestion) => [suggestion.keep?.id, suggestion.archive.map((item) => item.id)]),
        [
          [bell1.id, [bell2.id]],
          [otherChat1.id, [otherChat2.id]],
        ],
      );
      assert.deepEqual(
        byReason("placeholder").map((suggestion) => suggestion.archive.map((item) => item.id)),
        [[empty.id]],
      );
      assert.equal(byReason("placeholder")[0]!.keep, null);
      assert.deepEqual(
        byReason("duplicate").map((suggestion) => suggestion.scope?.chatIds),
        [["chat-a"], ["chat-b"]],
        "each suggestion says where its memories are available",
      );
      assert.equal(
        preview.suggestions.length,
        3,
        "invalid groups, unknown ids and a kept memory archived later are dropped",
      );
      assert.ok(!JSON.stringify(preview).includes(lamp.id), "lamp memory is not suggested");
      assert.ok(!JSON.stringify(preview).includes(tone1.id));

      // The scope shown before Start is the count the preview reads, and asking for it calls no model and writes nothing.
      const logBeforeScope = JSON.stringify(await readLtmDebugLog(root));
      assert.deepEqual(await scopeLtmTidy({ storage }), { count: preview.checked });
      assert.equal(JSON.stringify(await storage.listNotes()), before, "scope changes no notes");
      assert.equal(JSON.stringify(await readLtmDebugLog(root)), logBeforeScope, "scope records no debug event");

      // From a Vault list filtered to one chat, the scope and the preview read only the memories that list shows.
      const chatPrompts: string[] = [];
      const filtered = await previewLtmTidy({
        root,
        storage,
        languageModel: model as never,
        scope: chatB,
        complete: async (messages) => {
          const prompt = messages[1]!.content;
          chatPrompts.push(prompt);
          return reply(shortIdOf(prompt, "Harbor bell")!, [shortIdOf(prompt, "Bell at dusk")!]);
        },
      });
      assert.equal(chatPrompts.length, 1, "only chat B's group is sent");
      assert.ok(!chatPrompts[0]!.includes("Harbor bell rings"), "chat A's memories are not read");
      assert.deepEqual([filtered.total, filtered.checked], [2, 2]);
      assert.deepEqual(
        filtered.suggestions.map((suggestion) => [suggestion.keep?.id, suggestion.archive.map((item) => item.id)]),
        [[otherChat1.id, [otherChat2.id]]],
      );
      assert.deepEqual(await scopeLtmTidy({ storage, scope: chatB }), { count: 2 });
      assert.equal(JSON.stringify(await storage.listNotes()), before, "a filtered preview changes nothing");

      // Each check reads long memories to their end. Where they do not fit the model, the longest ones end sooner: every
      // memory keeps its line and the instructions arrive whole.
      const wholeRoot = join(dataDir, "whole");
      const wholeStorage = new LongTermMemoryStorage(wholeRoot);
      await wholeStorage.initializeLtmStore();
      const longMemory = (name: string) => `${`${name} walks the harbor wall. `.repeat(500)}${name} hid the key.`;
      for (const [type, title] of [
        ["character", "Orla"],
        ["character", "Perrin"],
        ["relationship", "Old rivals"],
        ["world", "Harbor wall"],
      ] as const)
        await wholeStorage.createNote(
          note(type, title, longMemory(title), chatA, {
            id: `${{ character: "char", relationship: "rel", world: "world" }[type]}_${title.toLowerCase().replace(" ", "_")}`,
          }),
        );
      await wholeStorage.createNote(note("world", "Harbor key", "The harbor key is brass."));
      const answers = '{"groups":[],"links":[]}';
      for (const [check, titles] of [
        [previewLtmTidy, ["Orla", "Perrin"]],
        [previewLtmTidy, ["Harbor wall", "Harbor key"]],
        [previewLtmDuplicatePeople, ["Orla", "Perrin"]],
        [previewLtmRelationshipLinks, ["Orla", "Perrin", "Old rivals"]],
      ] as const) {
        const prompts = await Promise.all(
          [200_000, 6_000].map(async (window) => {
            const languageModel = { ...fittingModel(window, () => answers), name: "Fictional", model: "fictional-1" };
            const result = await check({
              root: wholeRoot,
              storage: wholeStorage,
              languageModel: languageModel as never,
            });
            assert.equal(result.failedChunks, 0);
            assert.equal(languageModel.trimmed.length, 0, `${check.name} fits a window of ${window} tokens itself`);
            return languageModel.asked.find((messages) =>
              titles.every((title) => messages[1]!.content.includes(title)),
            )!;
          }),
        );
        const [wide, narrow] = prompts.map(([system, user]) => ({ system: system!.content, user: user!.content }));
        for (const title of titles.filter((title) => title !== "Harbor key"))
          assert.ok(wide!.user.includes(` | ${title} | ${longMemory(title)}`), `${check.name} reads all of ${title}`);
        assert.equal(narrow!.system, wide!.system);
        assert.equal(narrow!.user.split("\n").length, wide!.user.split("\n").length);
        for (const title of titles)
          assert.ok(narrow!.user.includes(` | ${title} | `), `${check.name} still lists ${title}`);
        if (titles.includes("Harbor key" as never)) assert.ok(narrow!.user.includes("The harbor key is brass."));
      }

      // Failures: bad JSON in one chunk and a thrown call in another are counted; all failing is an error.
      const flaky = await previewLtmTidy({
        root,
        storage,
        languageModel: model as never,
        complete: async (messages) => {
          if (messages[1]!.content.includes("Harbor bell rings")) return "I think these are fine.";
          return reply("m1", ["m2"]);
        },
      });
      assert.equal(flaky.failedChunks, 1);
      assert.equal(flaky.checked, 2, "memories the model could not read are not counted as checked");
      assert.equal(flaky.suggestions.length, 1);
      await assert.rejects(
        previewLtmTidy({
          root,
          storage,
          languageModel: model as never,
          complete: async () => {
            throw new Error("provider down");
          },
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_model_output_unusable" && error.statusCode === 400,
      );
      // An aborted request stops without calling the model again.
      const controller = new AbortController();
      let calls = 0;
      await assert.rejects(
        previewLtmTidy({
          root,
          storage,
          languageModel: model as never,
          signal: controller.signal,
          complete: async () => {
            calls += 1;
            controller.abort();
            return reply("m1", ["m2"]);
          },
        }),
      );
      assert.equal(calls, 1);

      // The debug log records counts and model names, never memory text.
      const log = JSON.stringify(await readLtmDebugLog(root));
      assert.ok(log.includes("tidy_chunk") && log.includes("fictional-model-1"));
      for (const text of ["harbor bell rings", "Lamps burn", "Nothing happened"])
        assert.ok(!log.toLowerCase().includes(text.toLowerCase()), `debug log must not hold memory text: ${text}`);

      // Apply archives like DELETE /notes/:id (a memory is archived, links kept), skips what it should, rebuilds once.
      let rebuilds = 0;
      const result = await applyLtmTidy({
        root,
        storage,
        noteIds: [bell2.id, empty.id, archived.id, sourceNote.id, "world_00ffffff", bell2.id],
        rebuild: async () => {
          rebuilds += 1;
          return {
            status: "complete" as const,
            generatedAt: timestamp,
            noteCount: 1,
            chunkCount: 1,
            embeddedChunkCount: 0,
            embeddingsAvailable: false,
          } as never;
        },
      });
      assert.deepEqual(result.archived, [bell2.id, empty.id]);
      assert.deepEqual(result.skipped, [archived.id, sourceNote.id, "world_00ffffff"]);
      assert.equal(rebuilds, 1, "one rebuild for the whole batch");
      assert.equal(result.rebuild?.status, "complete");
      assert.equal((await storage.getNote(bell2.id))?.status, "archived");
      assert.equal((await storage.getNote(bell1.id))?.status, "active");
      assert.equal(
        (await storage.getNote(sourceNote.id))?.status,
        "active",
        "a source record is never archived by tidy",
      );
      assert.equal((await storage.getNote(derived.id))?.status, "active");
      const nothing = await applyLtmTidy({
        root,
        storage,
        noteIds: [archived.id],
        rebuild: async () => assert.fail("no rebuild"),
      });
      assert.deepEqual(nothing, { archived: [], skipped: [archived.id], rebuild: null });
      const applyLog = JSON.stringify(await readLtmDebugLog(root));
      assert.ok(applyLog.includes("tidy_apply"));

      // An apply for one chat skips a memory outside it, so another chat's memories are never archived.
      const chatOnly = await applyLtmTidy({
        root,
        storage,
        noteIds: [bell1.id, otherChat2.id],
        scope: chatB,
        rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
      });
      assert.deepEqual([chatOnly.archived, chatOnly.skipped], [[otherChat2.id], [bell1.id]]);
      assert.equal((await storage.getNote(bell1.id))?.status, "active", "chat A's memory stays");
      // Archiving a memory also archives what was extracted from it, so one whose cascade leaves the chat is skipped.
      const rope = await storage.createNote(note("world", "Rope", "The rope is frayed.", chatB));
      const ropeChild = await storage.createNote(
        note("world", "Rope knot", "The rope holds a knot.", chatA, {
          links: [{ target: rope.id, relation: "extracted_from" }],
        }),
      );
      const cascade = await applyLtmTidy({
        root,
        storage,
        noteIds: [rope.id],
        scope: chatB,
        rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
      });
      assert.deepEqual([cascade.archived, cascade.skipped], [[], [rope.id]]);
      assert.equal((await storage.getNote(ropeChild.id))?.status, "active", "the cascade never leaves the chat");
      // An archived memory outside the chat does not hold its parent back, and the cascade leaves it as it is.
      const shade = await storage.createNote(note("world", "Shade", "The shade is blue.", chatA));
      const shadeChild = await storage.createNote(
        note("world", "Shade dye", "The shade is dyed.", chatB, {
          status: "archived",
          links: [{ target: shade.id, relation: "extracted_from" }],
        }),
      );
      const shadeApply = await applyLtmTidy({
        root,
        storage,
        noteIds: [shade.id],
        scope: chatA,
        rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
      });
      assert.deepEqual([shadeApply.archived, shadeApply.skipped], [[shade.id], []]);
      assert.equal(
        (await storage.getNote(shadeChild.id))?.version,
        shadeChild.version,
        "an archived child is not updated",
      );
      // One invalid memory file elsewhere fails the strict scan; the requested memories are skipped, not the request.
      const brokenFile = join(root, "vault", "world", "world_00000bad.json");
      await mkdir(join(root, "vault", "world"), { recursive: true });
      await writeFile(brokenFile, "{not-json\n");
      try {
        const scanFailed = await applyLtmTidy({
          root,
          storage,
          noteIds: [otherChat1.id, otherChat1.id],
          scope: chatB,
          rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
        });
        assert.deepEqual([scanFailed.archived, scanFailed.skipped, scanFailed.rebuild], [[], [otherChat1.id], null]);
      } finally {
        await rm(brokenFile, { force: true });
      }
      // The scoped preview never offers what apply would skip, though that memory can still be the one kept.
      const heldPreview = async (keep: string, archive: string) =>
        (
          await previewLtmTidy({
            root,
            storage,
            languageModel: model as never,
            scope: chatB,
            complete: async (messages) => {
              const prompt = messages[1]!.content;
              return reply(shortIdOf(prompt, keep)!, [shortIdOf(prompt, archive)!]);
            },
          })
        ).suggestions.map((suggestion) => [suggestion.keep?.id, suggestion.archive.map((item) => item.id)]);
      assert.deepEqual(await heldPreview("Harbor bell", "Rope"), [], "the memory whose cascade leaves is not offered");
      assert.deepEqual(await heldPreview("Rope", "Harbor bell"), [[rope.id, [otherChat1.id]]]);
      // The held memories come from one pass over the reverse links, not one pass over every memory per memory.
      let linkReads = 0;
      const counted = (await storage.listNotes()).map(({ links, ...rest }) =>
        Object.defineProperty(rest, "links", { enumerable: true, get: () => (linkReads++, links) }),
      );
      const heldIds = tidyCascadeHeldIds(counted, chatB);
      assert.ok(heldIds.has(rope.id) && !heldIds.has(otherChat1.id));
      assert.ok(linkReads <= counted.length, `links read ${linkReads} times for ${counted.length} memories`);
      assert.equal(tidyCascadeHeldIds(counted, undefined).size, 0, "an unscoped run holds nothing back");

      // Only Tidy's preview takes a scope; the other AI checks' shared request is unchanged.
      assert.ok(ltmTidyPreviewRequestSchema.safeParse({ after: "x", scope: chatB }).success);
      assert.ok(!ltmTidyPreviewRequestSchema.safeParse({ chatId: "chat-b" }).success);
      assert.ok(!ltmAiCheckPreviewRequestSchema.safeParse({ scope: chatB }).success);
      assert.ok(ltmTidyApplyRequestSchema.safeParse({ noteIds: [bell1.id], scope: chatB }).success);
      assert.ok(!ltmTidyPreviewRequestSchema.safeParse({ scope: {} }).success, "a filter names a place");
      assert.ok(!ltmTidyApplyRequestSchema.safeParse({ noteIds: [bell1.id], scope: { chatIds: [] } }).success);

      // Memories available everywhere are not in a chat's list, so a chat's Tidy neither reads nor archives them.
      const withGlobal = new LongTermMemoryStorage(join(dataDir, "global"));
      await withGlobal.initializeLtmStore();
      // New memories must name a place, so these older ones are written as they were stored before that rule.
      const legacyGlobal = async (title: string, text: string) => {
        const created = await withGlobal.createNote(note("world", title, text, chatB));
        await withGlobal.projectNote(created.id, "world", (current: any) => ({ ...current, scope: {} }));
        return created;
      };
      const global1 = await legacyGlobal("Tide chart", "High tide is at noon.");
      await legacyGlobal("Tide table", "The tide is high at noon.");
      await withGlobal.createNote(note("world", "Ferry times", "The ferry leaves at six.", chatB));
      const ferry2 = await withGlobal.createNote(note("world", "Ferry", "The ferry goes at six.", chatB));
      const globalPrompts: string[] = [];
      const chatOnlyPreview = await previewLtmTidy({
        root,
        storage: withGlobal,
        languageModel: model as never,
        scope: chatB,
        complete: async (messages) => {
          globalPrompts.push(messages[1]!.content);
          return '{"groups":[]}';
        },
      });
      assert.deepEqual([chatOnlyPreview.total, globalPrompts.length], [2, 1]);
      assert.ok(!globalPrompts[0]!.includes("Tide"), "memories available everywhere are not read");
      assert.deepEqual(await scopeLtmTidy({ storage: withGlobal, scope: chatB }), { count: 2 });
      const globalApply = await applyLtmTidy({
        root,
        storage: withGlobal,
        noteIds: [global1.id, ferry2.id],
        scope: chatB,
        rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
      });
      assert.deepEqual([globalApply.archived, globalApply.skipped], [[ferry2.id], [global1.id]]);

      // "Combine with place" shows the memories both places hold, so Tidy reads, counts and archives only those.
      const chatC = { chatId: "chat-c", chatIds: ["chat-c"] };
      const both = { chatId: "chat-b", chatIds: ["chat-b", "chat-c"] };
      await withGlobal.createNote(note("world", "Lamp", "The lamp is lit.", both));
      const lamp2 = await withGlobal.createNote(note("world", "Lamp light", "The lamp is burning.", both));
      const kettle1 = await withGlobal.createNote(note("world", "Kettle", "The kettle whistles.", chatC));
      await withGlobal.createNote(note("world", "Kettle sound", "The kettle sings.", chatC));
      const combinedPrompts: string[] = [];
      await previewLtmTidy({
        root,
        storage: withGlobal,
        languageModel: model as never,
        scope: [chatB, chatC],
        complete: async (messages) => {
          combinedPrompts.push(messages[1]!.content);
          return '{"groups":[]}';
        },
      });
      assert.equal(combinedPrompts.length, 1, "only the memories in both places are sent");
      assert.ok(combinedPrompts[0]!.includes("Lamp") && !combinedPrompts[0]!.includes("Kettle"));
      assert.ok(!combinedPrompts[0]!.includes("Ferry"), "a memory in one of the places only is not read");
      assert.deepEqual(await scopeLtmTidy({ storage: withGlobal, scope: [chatB, chatC] }), { count: 2 });
      const combinedApply = await applyLtmTidy({
        root,
        storage: withGlobal,
        noteIds: [kettle1.id, lamp2.id],
        scope: [chatB, chatC],
        rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
      });
      assert.deepEqual([combinedApply.archived, combinedApply.skipped], [[lamp2.id], [kettle1.id]]);
      assert.ok(ltmTidyPreviewRequestSchema.safeParse({ scope: [chatB, chatC] }).success);
      assert.ok(!ltmTidyPreviewRequestSchema.safeParse({ scope: [] }).success, "a combined filter names a place");
      assert.ok(!ltmTidyApplyRequestSchema.safeParse({ noteIds: [lamp2.id], scope: [chatA, chatB, chatC] }).success);

      // The request schema caps one apply at 500 memories and rejects repeats.
      assert.ok(ltmTidyApplyRequestSchema.safeParse({ noteIds: [bell1.id] }).success);
      assert.ok(!ltmTidyApplyRequestSchema.safeParse({ noteIds: [] }).success);
      assert.ok(!ltmTidyApplyRequestSchema.safeParse({ noteIds: [bell1.id, bell1.id] }).success);
      const many = Array.from(
        { length: LTM_TIDY_APPLY_MAX_NOTES + 1 },
        (_, index) => `world_${index.toString(16).padStart(8, "0")}`,
      );
      assert.ok(!ltmTidyApplyRequestSchema.safeParse({ noteIds: many }).success);

      // More groups than one run reads: `after: next` reads the rest, so every memory can be reviewed.
      const wide = new LongTermMemoryStorage(join(dataDir, "wide"));
      await wide.initializeLtmStore();
      for (let chat = 0; chat < 14; chat += 1)
        for (const side of ["a", "b"])
          await wide.createNote(
            note("world", `Memory ${chat}${side}`, `Fact ${chat}${side}.`, {
              chatId: `wide-${chat}`,
              chatIds: [`wide-${chat}`],
            }),
          );
      let seen: string[] = [];
      const readWide = (after?: string) =>
        previewLtmTidy({
          root,
          storage: wide,
          languageModel: model as never,
          after,
          complete: async (messages) => {
            seen.push(...messages[1]!.content.split("\n").map((line) => line.split(" | ")[1]!));
            return '{"groups":[]}';
          },
        });
      const firstBatch = await readWide();
      assert.deepEqual([firstBatch.checked, typeof firstBatch.next, firstBatch.truncated], [24, "string", true]);
      const firstSeen = [...seen];
      const secondBatch = await readWide(firstBatch.next!);
      assert.deepEqual([secondBatch.checked, secondBatch.next, secondBatch.truncated], [4, null, false]);
      assert.equal(new Set(seen).size, 28, "each memory is read exactly once across the two batches");
      assert.equal(seen.length, 28);
      assert.equal((await readWide("\uffff")).checked, 0, "a cursor past the last memory reads nothing");
      assert.equal((await readWide("not a cursor from this check")).total, 28, "an unknown cursor does not throw");

      // Apply archives memories the first batch read: the next call still reads exactly what the first did not.
      seen = [];
      const readByFirst = (await wide.listNotes({ skipInvalid: true })).filter((entry) =>
        firstSeen.includes(entry.title ?? ""),
      );
      assert.equal(readByFirst.length, 24);
      await applyLtmTidy({
        root,
        storage: wide,
        noteIds: readByFirst.filter((entry) => entry.title?.endsWith("a")).map((entry) => entry.id),
        rebuild: async () => ({ status: "deferred" as const, error: "test" }) as never,
      });
      const afterApply = await readWide(firstBatch.next!);
      assert.equal(afterApply.next, null);
      const unread = (await wide.listNotes({ skipInvalid: true }))
        .map((entry) => entry.title ?? "")
        .filter((title) => !firstSeen.includes(title));
      assert.deepEqual(
        [...seen].sort(),
        unread.sort(),
        "after an apply, the next batch reads exactly what the first did not",
      );
      assert.equal(seen.length, 4);

      // Tidy sections: one character memory, rewritten so each fact appears once; nothing is written before apply.
      const people = new LongTermMemoryStorage(join(dataDir, "people"));
      await people.initializeLtmStore();
      const mira = await people.createNote(
        note("character", "Mira", "Mira is a sailor.", chatA, {
          id: "char_0000a001",
          sections: { identity: { text: "Mira is a sailor.", updatedAt: timestamp } },
        }),
      );
      const hashOf = (digit: string) => digit.repeat(64);
      // A chat piece's facts reach the memory as extraction does: a source-owned contribution per piece.
      const extract = async (
        pieceId: string,
        hash: string,
        sectionKey: string,
        text: string,
        kind: "append_section" | "update_section" | "create_note" = "append_section",
        noteId: string = mira.id,
      ) => {
        const current = await people.getNote(noteId);
        const base = {
          id: crypto.randomUUID(),
          claimKind: "change",
          risk: "low",
          confidence: 0.8,
          summary: "A fact about Mira.",
          evidence: [`source_note:${pieceId}`],
        };
        const section = { text, updatedAt: timestamp };
        const projected = projectLtmDraftMutationGroup({
          existing: current,
          mutations: [
            kind === "append_section"
              ? { ...base, kind, noteId, sectionKey, text }
              : kind === "update_section"
                ? { ...base, kind, noteId, sectionKey, section }
                : {
                    ...base,
                    kind,
                    note: {
                      id: mira.id,
                      title: "Mira",
                      type: "character",
                      status: "active",
                      modes: ["roleplay"],
                      scope: chatA,
                      subjects: current!.subjects,
                      tags: [],
                      keywords: [],
                      links: [],
                      sections: { [sectionKey]: section },
                    },
                  },
          ],
          context: { source: { sourceNoteId: pieceId, sourceHash: hash }, scope: chatA, modes: ["roleplay"] },
          timestamp: new Date().toISOString(),
        });
        if (projected.changed) await people.projectNote(noteId, "character", () => projected.after);
        return projected.changed;
      };
      assert.equal(await extract("source_000000a1", hashOf("a"), "traits", "Mira is brave."), true);
      assert.equal(await extract("source_000000a2", hashOf("b"), "facts", "Mira is brave.\nMira has blue eyes."), true);
      assert.equal(await extract("source_000000a3", hashOf("c"), "traits", "Mira is timid."), true);
      const beforeSections = JSON.stringify(await people.getNote(mira.id));
      const sectionPrompts: string[] = [];
      const sectionsPreview = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        languageModel: model as never,
        complete: async (messages) => {
          sectionPrompts.push(messages[1]!.content);
          return JSON.stringify({
            sections: {
              identity: "Mira is a sailor.",
              personality: "Mira is brave.",
              appearance: "Mira has blue eyes.",
              made_up_key: "Mira hums at night.",
            },
            // A statement the memory never held is the model's own and is dropped.
            contradictions: [
              { sectionKey: " Traits ", statements: ["Mira is brave.", "Mira is timid.", "Mira is a dragon."] },
              { statements: ["Mira is brave.", "Mira can fly."] },
            ],
          });
        },
      });
      assert.equal(JSON.stringify(await people.getNote(mira.id)), beforeSections, "a preview writes nothing");
      assert.equal(sectionPrompts.length, 1, "one model call reads every section");
      assert.ok(sectionPrompts[0]!.includes("Mira is timid.") && sectionPrompts[0]!.includes("blue eyes"));
      assert.deepEqual(Object.keys(sectionsPreview.before).sort(), ["facts", "identity", "traits"]);
      assert.deepEqual(
        sectionsPreview.after,
        {
          identity: "Mira is a sailor.",
          traits: "Mira is brave.\nMira is timid.",
          appearance: "Mira has blue eyes.",
          facts: "Mira hums at night.",
        },
        "a coined key maps to its standard key or to facts, and a contradiction the model dropped is put back",
      );
      assert.deepEqual(sectionsPreview.contradictions, [
        { sectionKey: "traits", statements: ["Mira is brave.", "Mira is timid."] },
      ]);

      // Apply refuses a memory that changed after the preview, and writes nothing.
      const tidyRebuild = async () => ({ status: "deferred" as const, error: "test" }) as never;
      const stale = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        languageModel: model as never,
        complete: async () => JSON.stringify({ sections: { identity: "Mira is a sailor." }, contradictions: [] }),
      });
      await people.updateNote(mira.id, { title: "Mira Vale" });
      const changedNote = JSON.stringify(await people.getNote(mira.id));
      await assert.rejects(
        applyLtmSectionTidy({
          root,
          storage: people,
          noteId: mira.id,
          revision: stale.revision,
          sections: stale.after,
          rebuild: tidyRebuild,
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_section_tidy_changed" && error.statusCode === 409,
      );
      assert.equal(JSON.stringify(await people.getNote(mira.id)), changedNote, "a refused apply writes nothing");

      // Apply writes manual sections, keeps both contradicting statements, and drops sections the rewrite left out.
      const fresh = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        languageModel: model as never,
        complete: async () =>
          JSON.stringify({
            sections: { identity: "Mira is a sailor.", traits: "Mira is brave.\nMira is timid." },
            contradictions: [{ statements: ["Mira is brave.", "Mira is timid."] }],
          }),
      });
      const appliedSections = await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        revision: fresh.revision,
        sections: { ...fresh.after, appearance: "Mira has blue eyes." },
        rebuild: tidyRebuild,
      });
      assert.equal(appliedSections.rebuild.status, "deferred");
      const tidied = (await people.getNote(mira.id))!;
      assert.deepEqual(Object.keys(tidied.sections).sort(), ["appearance", "identity", "traits"]);
      assert.deepEqual(
        tidied.sections.identity,
        JSON.parse(changedNote).sections.identity,
        "a section the rewrite left as it was keeps its pieces",
      );
      assert.equal(tidied.sections.traits!.text, "Mira is brave.\n\nMira is timid.", "both statements are kept");
      assert.deepEqual(
        tidied.sections.traits!.contributions?.map((contribution) => contribution.owner),
        ["source", "source"],
        "a section whose text differs only in line breaks is left as it was",
      );
      assert.deepEqual(
        tidied.sections.appearance!.contributions?.map((contribution) => contribution.owner),
        ["manual"],
        "a rewritten section is a manual section",
      );
      assert.equal(
        tidied.sections.appearance!.evidence?.filter((value) => value.startsWith("absorbed:")).length,
        3,
        "the manual section records every piece the old sections held",
      );

      // Re-reading an absorbed piece's unchanged text brings no repeats back; a piece whose text changed still adds.
      assert.equal(await extract("source_000000a1", hashOf("a"), "traits", "Mira is brave."), false);
      assert.equal(
        await extract("source_000000a2", hashOf("b"), "facts", "Mira is brave.\nMira has blue eyes."),
        false,
      );
      assert.equal(JSON.stringify((await people.getNote(mira.id))!.sections), JSON.stringify(tidied.sections));
      assert.equal(await extract("source_000000a1", hashOf("d"), "traits", "Mira is loyal."), true);
      assert.match((await people.getNote(mira.id))!.sections.traits!.text, /Mira is loyal\./);
      // The same holds when the piece comes back as a section update or as a create that merges into this memory.
      const withLoyal = JSON.stringify((await people.getNote(mira.id))!.sections);
      await extract("source_000000a2", hashOf("b"), "facts", "Mira has blue eyes.", "update_section");
      await extract("source_000000a3", hashOf("c"), "traits", "Mira is timid.", "create_note");
      assert.equal(JSON.stringify((await people.getNote(mira.id))!.sections), withLoyal);

      // A second tidy keeps the pieces the first one absorbed.
      const again = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        languageModel: model as never,
        complete: async () =>
          JSON.stringify({ sections: { identity: "Mira is a sailor.", traits: "Mira is brave, timid and loyal." } }),
      });
      // A suggestion waiting in Review that adds to a section the rewrite removes would be lost, so apply refuses.
      const reviewQueue = new LongTermMemoryDraftStore(people.root);
      const waitingDraft = await reviewQueue.createDraft({
        source: { sourceNoteId: "source_000000a4", chatId: "chat-a" },
        scope: chatA,
        modes: ["roleplay"],
        response: {
          summary: "Mira's eyes.",
          mutations: [
            {
              id: crypto.randomUUID(),
              kind: "append_section",
              claimKind: "change",
              risk: "low",
              confidence: 0.8,
              summary: "Mira's eyes.",
              evidence: ["source_note:source_000000a4"],
              noteId: mira.id,
              sectionKey: "appearance",
              text: "Mira's eyes are grey in winter.",
            },
          ],
        },
      });
      const beforeWaiting = JSON.stringify(await people.getNote(mira.id));
      await assert.rejects(
        applyLtmSectionTidy({
          root,
          storage: people,
          noteId: mira.id,
          revision: again.revision,
          sections: again.after,
          rebuild: tidyRebuild,
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_section_tidy_pending_review" && error.statusCode === 409,
      );
      assert.equal(JSON.stringify(await people.getNote(mira.id)), beforeWaiting);
      assert.equal((await reviewQueue.getDraft(waitingDraft.id))?.status, "pending", "the suggestion stays pending");
      await reviewQueue.deleteDraft(waitingDraft.id);
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        revision: again.revision,
        sections: again.after,
        rebuild: tidyRebuild,
      });
      assert.equal(await extract("source_000000a3", hashOf("c"), "traits", "Mira is timid."), false);
      assert.equal(await extract("source_000000a1", hashOf("d"), "traits", "Mira is loyal."), false);

      // A suggestion waiting in Review from a piece the rewrite absorbs would be skipped as held, so apply refuses.
      const absorbedWaiting = await reviewQueue.createDraft({
        source: { sourceNoteId: "source_000000a3", sourceHash: hashOf("c"), chatId: "chat-a" },
        scope: chatA,
        modes: ["roleplay"],
        response: {
          summary: "Mira's courage.",
          mutations: [
            {
              id: crypto.randomUUID(),
              kind: "append_section",
              claimKind: "change",
              risk: "low",
              confidence: 0.8,
              summary: "Mira's courage.",
              evidence: ["source_note:source_000000a3"],
              noteId: mira.id,
              sectionKey: "traits",
              text: "Mira faces storms.",
            },
          ],
        },
      });
      const afterAgain = (await people.getNote(mira.id))!;
      await assert.rejects(
        applyLtmSectionTidy({
          root,
          storage: people,
          noteId: mira.id,
          revision: sectionTidyRevision(afterAgain),
          sections: { identity: "Mira is a sailor.", traits: "Mira is brave and timid." },
          rebuild: tidyRebuild,
        }),
        (error: { code?: string }) => error.code === "ltm_section_tidy_pending_review",
      );
      await reviewQueue.deleteDraft(absorbedWaiting.id);
      // A suggestion from the same piece that writes to another memory loses nothing here, so it does not block.
      const elsewhereWaiting = await reviewQueue.createDraft({
        source: { sourceNoteId: "source_000000a3", sourceHash: hashOf("c"), chatId: "chat-a" },
        scope: chatA,
        modes: ["roleplay"],
        response: {
          summary: "Harbor weather.",
          mutations: [
            {
              id: crypto.randomUUID(),
              kind: "append_section",
              claimKind: "change",
              risk: "low",
              confidence: 0.8,
              summary: "Harbor weather.",
              evidence: ["source_note:source_000000a3"],
              noteId: "world_0000a0ff",
              sectionKey: "facts",
              text: "Storms reach the harbor.",
            },
          ],
        },
      });
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: mira.id,
        revision: sectionTidyRevision(afterAgain),
        sections: { identity: "Mira is a sailor.", traits: "Mira is brave and timid." },
        rebuild: tidyRebuild,
      });
      assert.equal((await reviewQueue.getDraft(elsewhereWaiting.id))?.status, "pending");
      await reviewQueue.deleteDraft(elsewhereWaiting.id);

      // A rewrite may replace every old section, and a contradiction statement longer than the list shows is put back
      // whole.
      const long = `Tam ${"never sleeps ".repeat(100).trim()}.`;
      const tam = await people.createNote(
        note("character", "Tam", "Tam is quiet.", chatA, {
          id: "char_0000a002",
          sections: {
            identity: { text: "Tam is quiet.", updatedAt: timestamp },
            facts: { text: long, updatedAt: timestamp },
          },
        }),
      );
      const tamPreview = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: tam.id,
        languageModel: model as never,
        complete: async () =>
          JSON.stringify({
            sections: { traits: "Tam is quiet." },
            contradictions: [{ statements: ["Tam is quiet.", long] }],
          }),
      });
      assert.equal(tamPreview.after.facts, long, "the whole statement is put back");
      assert.equal(tamPreview.contradictions[0]!.statements[1]!.length, 1_000);
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: tam.id,
        revision: tamPreview.revision,
        sections: { traits: `Tam is quiet.\n${long}` },
        rebuild: tidyRebuild,
      });
      assert.deepEqual(Object.keys((await people.getNote(tam.id))!.sections), ["traits"]);

      // A cleanup that only removes a section leaves the kept sections as they were.
      const ivy = await people.createNote(
        note("character", "Ivy", "Ivy is tall.", chatA, {
          id: "char_0000a003",
          sections: {
            identity: { text: "Ivy is tall.", updatedAt: timestamp },
            facts: { text: "Ivy is tall.", updatedAt: timestamp },
          },
        }),
      );
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: ivy.id,
        revision: sectionTidyRevision(ivy),
        sections: { identity: "Ivy is tall." },
        rebuild: tidyRebuild,
      });
      const ivyAfter = (await people.getNote(ivy.id))!;
      assert.deepEqual(ivyAfter.sections, { identity: ivy.sections.identity }, "the kept section is unchanged");

      // A removal-only cleanup keeps the removed section's piece supporting the fact a kept section already shows, in
      // one storage write: the removed piece does not come back, the kept section still updates from its own piece,
      // and the fact both pieces state stays when that piece changes.
      const wrenText = { text: "Wren is a pilot.", updatedAt: timestamp };
      const pieceP = { sourceNoteId: "source_000000b1", sourceHash: hashOf("e") };
      const pieceQ = { sourceNoteId: "source_000000b2", sourceHash: hashOf("f") };
      const wrenNote = await people.createNote(
        note("character", "Wren", "Wren is a pilot.", chatA, { id: "char_0000a004" }),
      );
      // Extraction writes source-owned sections through projectNote; createNote would make them manual.
      await people.projectNote(wrenNote.id, "character", () => ({
        ...wrenNote,
        sections: {
          identity: { ...wrenText, contributions: [sourceContribution(wrenText, pieceP)] },
          facts: { ...wrenText, contributions: [sourceContribution(wrenText, pieceQ)] },
        },
      }));
      const wren = (await people.getNote(wrenNote.id))!;
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: wren.id,
        revision: sectionTidyRevision(wren),
        sections: { identity: "Wren is a pilot." },
        rebuild: tidyRebuild,
      });
      const wrenAfter = (await people.getNote(wren.id))!;
      assert.equal(wrenAfter.version, wren.version + 1, "the removal and the kept section's record are one write");
      assert.deepEqual(Object.keys(wrenAfter.sections), ["identity"]);
      assert.ok(absorbsSource(wrenAfter, pieceQ), "the removed section's piece is absorbed");
      assert.ok(!absorbsSource(wrenAfter, pieceP), "the kept section's own piece is not absorbed");
      assert.deepEqual(
        wrenAfter.sections.identity!.contributions?.map((item) => [item.owner, item.sourceNoteId]),
        [
          ["source", pieceP.sourceNoteId],
          ["source", pieceQ.sourceNoteId],
        ],
        "the kept section keeps its source ownership and the removed piece's support",
      );
      assert.equal(wrenAfter.sections.identity!.text, "Wren is a pilot.");
      const wrenExtract = (piece: { sourceNoteId: string; sourceHash: string }, key: string, text: string) =>
        extract(piece.sourceNoteId, piece.sourceHash, key, text, "append_section", wren.id);
      await wrenExtract(pieceQ, "facts", "Wren is a pilot.");
      assert.deepEqual((await people.getNote(wren.id))!.sections, wrenAfter.sections, "the removed piece stays out");
      assert.equal(await wrenExtract({ ...pieceP, sourceHash: hashOf("0") }, "identity", "Wren flies at night."), true);
      const wrenUpdated = (await people.getNote(wren.id))!;
      assert.match(wrenUpdated.sections.identity!.text, /Wren flies at night\./, "the kept section still updates");
      assert.match(wrenUpdated.sections.identity!.text, /Wren is a pilot\./, "the fact both pieces stated stays");
      assert.deepEqual(
        wrenUpdated.sections.identity!.contributions?.map((item) => item.owner),
        ["source", "source"],
      );
      assert.ok(absorbsSource(wrenUpdated, pieceQ), "the record survives the kept piece being read again");

      // A section that replaces its text (items) shows one piece's value: a removed piece's copy must not take it over,
      // yet the removed piece is still recorded as absorbed.
      const lanternText = { text: "Rhea carries a lantern.", updatedAt: timestamp };
      const pieceR = { sourceNoteId: "source_000000b3", sourceHash: hashOf("1") };
      const pieceS = { sourceNoteId: "source_000000b4", sourceHash: hashOf("2") };
      const rheaNote = await people.createNote(
        note("character", "Rhea", "Rhea carries a lantern.", chatA, { id: "char_0000a006" }),
      );
      await people.projectNote(rheaNote.id, "character", () => ({
        ...rheaNote,
        sections: {
          items: { ...lanternText, contributions: [sourceContribution(lanternText, pieceR)] },
          facts: { ...lanternText, contributions: [sourceContribution(lanternText, pieceS)] },
        },
      }));
      const rhea = (await people.getNote(rheaNote.id))!;
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: rhea.id,
        revision: sectionTidyRevision(rhea),
        sections: { items: "Rhea carries a lantern." },
        rebuild: tidyRebuild,
      });
      const rheaAfter = (await people.getNote(rhea.id))!;
      assert.deepEqual(
        rheaAfter.sections.items!.contributions?.map((item) => item.sourceNoteId),
        [pieceR.sourceNoteId],
        "a replacing section keeps only its own piece's contribution",
      );
      assert.ok(absorbsSource(rheaAfter, pieceS), "the removed piece is still recorded as absorbed");
      assert.equal(
        await extract(pieceR.sourceNoteId, hashOf("3"), "items", "Rhea carries a map.", "update_section", rhea.id),
        true,
      );
      assert.equal(
        (await people.getNote(rhea.id))!.sections.items!.text,
        "Rhea carries a map.",
        "the replacing section holds the current value only",
      );
      assert.ok(absorbsSource((await people.getNote(rhea.id))!, pieceS), "the record survives the replacement");

      // A kept section whose evidence is full cannot take the removed piece's marker: the cleanup refuses rather than
      // let an unchanged re-extraction bring the removed section back.
      const fullText = { text: "Sal is a baker.", updatedAt: timestamp };
      const pieceT = { sourceNoteId: "source_000000b5", sourceHash: hashOf("4") };
      const salNote = await people.createNote(
        note("character", "Sal", "Sal is a baker.", chatA, { id: "char_0000a007" }),
      );
      await people.projectNote(salNote.id, "character", () => ({
        ...salNote,
        sections: {
          identity: {
            ...fullText,
            contributions: [
              {
                ...sourceContribution(fullText, pieceT),
                evidence: Array.from({ length: 100 }, (_, index) => `source_note:full_${index}`),
              },
            ],
          },
          facts: { ...fullText, contributions: [sourceContribution(fullText, pieceT)] },
        },
      }));
      const sal = (await people.getNote(salNote.id))!;
      await assert.rejects(
        applyLtmSectionTidy({
          root,
          storage: people,
          noteId: sal.id,
          revision: sectionTidyRevision(sal),
          sections: { identity: "Sal is a baker." },
          rebuild: tidyRebuild,
        }),
        (error: unknown) => (error as { code?: string }).code === "ltm_section_tidy_too_long",
      );
      assert.deepEqual((await people.getNote(sal.id))!.sections, sal.sections, "a refused cleanup writes nothing");

      // A marker the kept section already records needs no new slot, so full evidence does not refuse the cleanup.
      const tessText = { text: "Tess carries a key.", updatedAt: timestamp };
      const pieceU = { sourceNoteId: "source_000000b6", sourceHash: hashOf("5") };
      const pieceV = { sourceNoteId: "source_000000b7", sourceHash: hashOf("6") };
      const tessNote = await people.createNote(
        note("character", "Tess", "Tess carries a key.", chatA, { id: "char_0000a008" }),
      );
      await people.projectNote(tessNote.id, "character", () => ({
        ...tessNote,
        sections: {
          items: {
            ...tessText,
            contributions: [
              {
                ...sourceContribution(tessText, pieceU),
                evidence: [
                  absorbedPieceEvidence(pieceV.sourceNoteId, pieceV.sourceHash),
                  ...Array.from({ length: 99 }, (_, index) => `source_note:full_${index}`),
                ],
              },
            ],
          },
          facts: { ...tessText, contributions: [sourceContribution(tessText, pieceV)] },
        },
      }));
      const tess = (await people.getNote(tessNote.id))!;
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: tess.id,
        revision: sectionTidyRevision(tess),
        sections: { items: "Tess carries a key." },
        rebuild: tidyRebuild,
      });
      assert.ok(
        absorbsSource((await people.getNote(tess.id))!, pieceV),
        "the removed piece stays recorded as absorbed",
      );

      // A rewritten section named like an Object.prototype key is a new section, not a server error.
      const juno = await people.createNote(
        note("character", "Juno", "Juno is a cook.", chatA, { id: "char_0000a005" }),
      );
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: juno.id,
        revision: sectionTidyRevision(juno),
        sections: { facts: "Juno is a cook.", constructor: "Juno builds boats." },
        rebuild: tidyRebuild,
      });
      const junoAfter = (await people.getNote(juno.id))!;
      assert.ok(Object.hasOwn(junoAfter.sections, "constructor"));
      assert.equal(junoAfter.sections.constructor!.text, "Juno builds boats.");

      // A contradiction statement is kept only as a whole statement, not as the start of a longer one.
      const kit = await people.createNote(
        note("character", "Kit", "Kit is a pilot", chatA, {
          id: "char_0000a010",
          sections: { identity: { text: "Kit is a pilot", updatedAt: timestamp } },
        }),
      );
      const kitPreview = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: kit.id,
        languageModel: model as never,
        complete: async () =>
          JSON.stringify({
            sections: { identity: "Kit is a pilot's assistant" },
            contradictions: [{ statements: ["Kit is a pilot", "Kit is a pilot's assistant"] }],
          }),
      });
      assert.deepEqual(
        kitPreview.after,
        { identity: "Kit is a pilot's assistant", facts: "Kit is a pilot" },
        "the whole statement is put back; a longer statement does not stand in for it",
      );
      assert.deepEqual(kitPreview.contradictions[0]!.statements, ["Kit is a pilot", "Kit is a pilot's assistant"]);

      // Closing punctuation does not make a different statement, and a statement the memory never held is not restored.
      const pat = await people.createNote(
        note("character", "Pat", "Pat is a pilot.", chatA, {
          id: "char_0000a014",
          sections: { identity: { text: "Pat is a pilot.", updatedAt: timestamp } },
        }),
      );
      const patPreview = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: pat.id,
        languageModel: model as never,
        complete: async () =>
          JSON.stringify({
            sections: { identity: "Pat is a pilot's assistant" },
            contradictions: [{ statements: ["Pat is a pilot", "Pat is a pilot's assistant"] }],
          }),
      });
      assert.deepEqual(patPreview.after, { identity: "Pat is a pilot's assistant", facts: "Pat is a pilot" });
      // A sentence the memory wrapped across a line break is still one statement, omitted or already rewritten.
      const dee = await people.createNote(
        note("character", "Dee", "Dee is a pilot. Dee is\nnot a baker.", chatA, {
          id: "char_0000a016",
          sections: { identity: { text: "Dee is a pilot. Dee is\nnot a baker.", updatedAt: timestamp } },
        }),
      );
      const wrapped = (identity: string) =>
        previewLtmSectionTidy({
          root,
          storage: people,
          noteId: dee.id,
          languageModel: model as never,
          complete: async () =>
            JSON.stringify({
              sections: { identity },
              contradictions: [{ statements: ["Dee is not a baker.", "Dee is a baker."] }],
            }),
        });
      const deeOmitted = await wrapped("Dee is a pilot. Dee is a baker.");
      assert.equal(deeOmitted.contradictions.length, 1, "the wrapped statement keeps its contradiction");
      assert.match(deeOmitted.after.facts ?? "", /Dee is not a baker\./u, "the omitted wrapped statement is put back");
      const deeKept = await wrapped("Dee is a pilot. Dee is\nnot a baker. Dee is a baker.");
      assert.equal(deeKept.contradictions.length, 1);
      assert.deepEqual(Object.keys(deeKept.after), ["identity"], "a rewritten wrapped statement is not added again");
      const quin = await people.createNote(
        note("character", "Quin", "Quin is a pilot's assistant", chatA, {
          id: "char_0000a015",
          sections: { identity: { text: "Quin is a pilot's assistant", updatedAt: timestamp } },
        }),
      );
      const quinPreview = await previewLtmSectionTidy({
        root,
        storage: people,
        noteId: quin.id,
        languageModel: model as never,
        complete: async () =>
          JSON.stringify({
            sections: { identity: "Quin flies" },
            contradictions: [{ statements: ["Quin is a pilot", "Quin is a pilot's assistant"] }],
          }),
      });
      assert.deepEqual(quinPreview.after, { identity: "Quin flies" });
      assert.deepEqual(quinPreview.contradictions, []);

      // A reply that passes parsing but breaks the preview limits is unusable, and is not logged as ok.
      const legacy = Object.fromEntries(
        Array.from({ length: 40 }, (_, index) => [
          `legacy_${index}`,
          { text: `Lee fact ${index}.`, updatedAt: timestamp },
        ]),
      );
      const lee = await people.createNote(
        note("character", "Lee", "Lee fact 0.", chatA, { id: "char_0000a011", sections: legacy }),
      );
      const logBeforeLee = (await readLtmDebugLog(root)).length;
      await assert.rejects(
        previewLtmSectionTidy({
          root,
          storage: people,
          noteId: lee.id,
          languageModel: model as never,
          complete: async () =>
            JSON.stringify({
              sections: {
                ...Object.fromEntries(Object.entries(legacy).map(([key, section]) => [key, section.text])),
                identity: "Lee is calm.",
              },
            }),
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_model_output_unusable" && error.statusCode === 400,
      );
      const leeEvents = (await readLtmDebugLog(root)).slice(logBeforeLee);
      assert.ok(
        leeEvents.length > 0 && leeEvents.every((event: { status?: string }) => event.status !== "ok"),
        "an over-limit reply is not logged as ok",
      );

      // A pending conflict keeps the last section that shows its resolution control.
      const gus = await people.createNote(
        note("character", "Gus", "Gus is tall.", chatA, {
          id: "char_0000a012",
          sections: {
            identity: { text: "Gus is tall.", updatedAt: timestamp },
            facts: { text: "Gus is short.", updatedAt: timestamp },
          },
          conflicts: [
            {
              field: "facts",
              existing: "Gus is short.",
              proposed: "Gus is tall.",
              resolution: "pending",
              policy: "ask",
            },
          ],
        }),
      );
      const gusBefore = JSON.stringify(await people.getNote(gus.id));
      await assert.rejects(
        applyLtmSectionTidy({
          root,
          storage: people,
          noteId: gus.id,
          revision: sectionTidyRevision(gus),
          sections: { identity: "Gus is tall." },
          rebuild: tidyRebuild,
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_section_tidy_pending_conflict" && error.statusCode === 409,
      );
      assert.equal(JSON.stringify(await people.getNote(gus.id)), gusBefore, "a refused rewrite writes nothing");
      await applyLtmSectionTidy({
        root,
        storage: people,
        noteId: gus.id,
        revision: sectionTidyRevision(gus),
        sections: { identity: "Gus is tall.", facts: "Gus is short." },
        rebuild: tidyRebuild,
      });

      // A pending create that merges into this memory blocks removing a section it adds, as an append does.
      const hal = await people.createNote(
        note("character", "Hal", "Hal is a baker.", chatA, {
          id: "char_0000a013",
          sections: {
            identity: { text: "Hal is a baker.", updatedAt: timestamp },
            appearance: { text: "Hal is stout.", updatedAt: timestamp },
          },
        }),
      );
      const halDraft = await reviewQueue.createDraft({
        source: { sourceNoteId: "source_000000a9", sourceHash: hashOf("e"), chatId: "chat-a" },
        scope: chatA,
        modes: ["roleplay"],
        response: {
          summary: "Hal's looks.",
          mutations: [
            {
              id: crypto.randomUUID(),
              kind: "create_note",
              claimKind: "change",
              risk: "low",
              confidence: 0.8,
              summary: "Hal's looks.",
              evidence: ["source_note:source_000000a9"],
              note: {
                id: hal.id,
                title: "Hal",
                type: "character",
                status: "active",
                modes: ["roleplay"],
                scope: chatA,
                subjects: hal.subjects,
                tags: [],
                keywords: [],
                links: [],
                sections: { appearance: { text: "Hal has a scar.", updatedAt: timestamp } },
              },
            },
          ],
        },
      });
      await assert.rejects(
        applyLtmSectionTidy({
          root,
          storage: people,
          noteId: hal.id,
          revision: sectionTidyRevision(hal),
          sections: { identity: "Hal is a baker." },
          rebuild: tidyRebuild,
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_section_tidy_pending_review" && error.statusCode === 409,
      );
      await reviewQueue.deleteDraft(halDraft.id);

      // Only a character memory can be tidied, and an unusable reply is an error that writes nothing.
      const place = await people.createNote(note("world", "Harbor", "A harbor."));
      await assert.rejects(
        previewLtmSectionTidy({
          root,
          storage: people,
          noteId: place.id,
          languageModel: model as never,
          complete: async () => assert.fail("no model call"),
        }),
        (error: { code?: string }) => error.code === "ltm_section_tidy_unsupported",
      );
      const beforeJunk = JSON.stringify(await people.getNote(mira.id));
      await assert.rejects(
        previewLtmSectionTidy({
          root,
          storage: people,
          noteId: mira.id,
          languageModel: model as never,
          complete: async () => "Looks tidy to me.",
        }),
        (error: { code?: string; statusCode?: number }) =>
          error.code === "ltm_model_output_unusable" && error.statusCode === 400,
      );
      assert.equal(JSON.stringify(await people.getNote(mira.id)), beforeJunk);
      const sectionLog = JSON.stringify(await readLtmDebugLog(root));
      assert.ok(sectionLog.includes("tidy_sections") && sectionLog.includes("tidy_sections_apply"));
      assert.ok(!sectionLog.includes("blue eyes"), "the debug log holds no memory text");
    },
    [() => releaseHost(), () => rm(dataDir, { recursive: true, force: true })],
  );

  process.stdout.write(
    "Long-Term Memory tidy regression: grouping, parsing, chat filter, failures, abort, log, apply, tidy sections ok\n",
  );
}

void runRegressionToCompletion("long-term-memory-tidy", main).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
