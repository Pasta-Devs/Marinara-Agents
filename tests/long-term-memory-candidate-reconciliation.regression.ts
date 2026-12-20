import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runRegressionToCompletion } from "./regression-helpers.ts";
import { ltmTestRuntime } from "./long-term-memory-package-files.ts";

// Issue #1085: bounded, deterministic post-extraction reconciliation for the
// non-character streams that currently derive their target from the model-chosen
// subjectId. Character/relationship resolution stays in subject-identity.ts.
async function main() {
  const source = "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory";
  const { reconcileEvidenceUnitCandidates } = await import(`${source}/extraction/candidate-reconciliation.ts`);
  const { compileEvidenceUnitExtraction } = await import(`${source}/extraction/evidence-unit-extraction.ts`);
  const { sourceHashForLtmSourceNote } = await import(`${source}/extraction/source-hash.ts`);
  const { chunkNotes } = await import(`${source}/recall/chunking.ts`);
  const { buildLtmMetadataIndex } = await import(`${source}/recall/metadata-index.ts`);
  const { buildLtmBm25Index } = await import(`${source}/recall/bm25.ts`);
  const { buildLtmKeywordIndex } = await import(`${source}/recall/keyword-index.ts`);
  const { buildLtmGraphIndex } = await import(`${source}/recall/graph.ts`);
  const { configurePackageRuntime, logger } = await import(`${source}/package-runtime.ts`);

  const timestamp = "2026-07-21T00:00:00.000Z";
  const scopeA = { chatId: "chat-a", chatIds: ["chat-a"] };
  const scopeB = { chatId: "chat-b", chatIds: ["chat-b"] };
  const dataDir = await mkdtemp(join(tmpdir(), "marinara-ltm-reconcile-"));
  const releaseHost = configurePackageRuntime({ ...ltmTestRuntime(dataDir), logger });
  const root = join(dataDir, "long-term-memory");

  const note = (input: {
    id: string;
    type: string;
    title: string;
    text: string;
    scope?: Record<string, unknown>;
    sectionKey?: string;
    keywords?: string[];
    links?: Array<{ target: string; relation: string }>;
    tags?: string[];
  }) => ({
    id: input.id,
    title: input.title,
    type: input.type,
    status: "active",
    modes: ["roleplay"],
    scope: input.scope ?? scopeA,
    tags: input.tags ?? [],
    keywords: input.keywords ?? [],
    links: input.links ?? [],
    sections: { [input.sectionKey ?? "facts"]: { text: input.text, updatedAt: timestamp } },
    createdAt: timestamp,
    updatedAt: timestamp,
    version: 1,
  });

  const sourceNote = note({
    id: "source_session_1",
    type: "source",
    title: "Session 1",
    text: "The party reached the observatory and spoke of the cobalt archive.",
    tags: ["source_summary"],
  });
  const notes = [
    sourceNote,
    note({
      id: "world_cobalt_archive",
      type: "world",
      title: "Cobalt Archive",
      keywords: ["cobalt archive"],
      text: "The cobalt archive vault key is buried below the observatory floorboards.",
    }),
    note({
      id: "world_obsidian_gate",
      type: "world",
      title: "Obsidian Gate",
      text: "The obsidian gate opens only to the moonlit oath.",
    }),
    note({
      id: "thread_lost_caravan",
      type: "thread",
      title: "Lost Caravan",
      text: "The lost caravan still has not reached the northern pass.",
    }),
    note({
      id: "timeline_tobin_arrival",
      type: "timeline_event",
      title: "Tobin Arrival",
      sectionKey: "event",
      text: "Tobin arrived at the northern gate before dusk.",
      links: [{ target: sourceNote.id, relation: "extracted_from" }],
    }),
    note({
      id: "world_hidden_ledger",
      type: "world",
      title: "Hidden Ledger",
      scope: scopeB,
      keywords: ["hidden ledger"],
      text: "The hidden ledger belongs to the eastern guild.",
    }),
    note({
      id: "world_twin_moons_a",
      type: "world",
      title: "Twin Moons Prophecy",
      keywords: ["twin moons prophecy"],
      text: "The first twin moons prophecy names a silver crown.",
    }),
    note({
      id: "world_twin_moons_b",
      type: "world",
      title: "Twin Moons Prophecy",
      keywords: ["twin moons prophecy"],
      text: "The second twin moons prophecy names a broken throne.",
    }),
    note({
      id: "scene_mirror_hall",
      type: "scene",
      title: "Mirror Hall",
      text: "The mirror hall reflects every spoken promise.",
    }),
    note({
      id: "location_deep_archive",
      type: "world",
      title: "Deep Archive",
      text: "The deep archive holds the drowned map.",
    }),
    note({
      id: "world_echo_pair_a",
      type: "world",
      title: "Echo Pair",
      text: "The echo pair repeats the same vow.",
    }),
    note({
      id: "world_echo_pair_b",
      type: "world",
      title: "Echo Pair",
      text: "The echo pair repeats the same vow.",
    }),
  ];
  const notesById = new Map(notes.map((item) => [item.id, item]));

  const buildIndex = (corpus: typeof notes) => {
    const chunks = chunkNotes(corpus as never, { includeSourceNotes: false, stopWords: [] });
    return {
      version: 1 as const,
      generatedAt: timestamp,
      sourceHash: "0".repeat(64),
      metadata: buildLtmMetadataIndex(chunks),
      bm25: buildLtmBm25Index(chunks),
      graph: buildLtmGraphIndex(corpus as never, chunks),
      keywords: buildLtmKeywordIndex(chunks),
      embeddings: { version: 1 as const, model: "unavailable", dimension: null, embeddedChunkCount: 0, chunks: [] },
    };
  };
  const index = buildIndex(notes);
  const storage = {
    getNotesByIds: async (ids: string[]) =>
      new Map(ids.filter((id) => notesById.has(id)).map((id) => [id, notesById.get(id)!])),
  };

  const unit = (input: {
    bucket: string;
    subjectId: string;
    sectionKey: string;
    text: string;
    title?: string;
    claimKind?: string;
    links?: Array<{ target: string; relation: string }>;
    keywords?: string[];
    subjectNames?: string[];
  }) => ({
    id: randomUUID(),
    bucket: input.bucket,
    subjectId: input.subjectId,
    sectionKey: input.sectionKey,
    ...(input.title ? { title: input.title } : {}),
    text: input.text,
    claimKind: input.claimKind ?? "static",
    importance: "major",
    keywords: input.keywords ?? [],
    evidence: [`source_note:${sourceNote.id}`],
    confidence: 0.95,
    salience: 0.8,
    status: "active",
    links: input.links ?? [],
    sourceHash: sourceHashForLtmSourceNote(sourceNote as never),
    ...(input.subjectNames ? { subjectNames: input.subjectNames } : {}),
  });

  // Every group ends in exactly one bucket, so `groups` is the sum of the other four.
  const assertCounts = (
    result: { counts: Record<string, number> },
    expected: Partial<Record<"groups" | "matched" | "created" | "ambiguous" | "incomplete", number>>,
  ) => {
    const { groups, matched, created, ambiguous, incomplete } = result.counts;
    assert.deepEqual(
      { groups: 0, matched: 0, created: 0, ambiguous: 0, incomplete: 0, ...expected },
      { groups, matched, created, ambiguous, incomplete },
    );
    assert.equal(groups, matched + created + ambiguous + incomplete, "every group must land in one bucket");
  };

  const reconcile = (units: unknown[], overrides: Record<string, unknown> = {}) =>
    reconcileEvidenceUnitCandidates({
      units: units as never,
      root,
      scope: scopeA,
      mode: "roleplay",
      storage,
      index,
      ...overrides,
    });

  try {
    // The exact derived id is owned downstream by scoped-targets; this pass must not claim it.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "cobalt_archive",
          sectionKey: "facts",
          text: "The cobalt archive vault key is buried below the observatory floorboards.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "an exact derived id must be left to scoped-targets");
    }

    // A model that reuses a listed subjectId names a note that exists: a same-title lookalike must neither pull the
    // claim away from it nor send it to review, on the bounded index and on the complete commit-time set.
    for (const overrides of [{}, { candidateNotes: notes }]) {
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "echo_pair_a",
            sectionKey: "facts",
            title: "Echo Pair",
            text: "The echo pair repeats the same vow.",
          }),
        ],
        overrides,
      );
      assert.equal(result.remaps.size, 0, "the unit's own existing note stays its target");
      assert.deepEqual(result.diagnostics, [], "a lookalike does not send a reused subjectId to review");
      assertCounts(result, { groups: 1, created: 1 });
    }

    // Identity match: the model invents a different subjectId but names the same subject.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "cobalt_vault",
          sectionKey: "facts",
          title: "Cobalt Archive",
          text: "An unrelated sentence about the observatory floorboards.",
        }),
      ]);
      assert.equal(
        result.remaps.get("world_cobalt_vault"),
        "world_cobalt_archive",
        "an identity match must reuse the existing note id",
      );
      assert.deepEqual(result.matches, [
        { derivedNoteId: "world_cobalt_vault", noteId: "world_cobalt_archive", matchKind: "identity" },
      ]);
      assertCounts(result, { groups: 1, matched: 1 });
    }

    // Content match: no usable identity, but the indexed section text is the same claim.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "obsidian_gate_rule",
          sectionKey: "facts",
          text: "The obsidian gate opens only to the moonlit oath.",
        }),
      ]);
      assert.equal(
        result.remaps.get("world_obsidian_gate_rule"),
        "world_obsidian_gate",
        "a content match must reuse the existing note id",
      );
      assert.equal(result.matches[0]!.matchKind, "content");
    }

    // No compatible target is a likely create with no diagnostic.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "silver_moon_ritual",
          sectionKey: "facts",
          title: "Silver Moon Ritual",
          text: "The silver moon ritual requires three uncut garnets.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "a genuinely new candidate must create");
      assert.equal(result.diagnostics.length, 0, "a single create is not ambiguous");
      assertCounts(result, { groups: 1, created: 1 });
    }

    // Same subject reaching two existing notes stays unattached and warns.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "twin_moons",
          sectionKey: "facts",
          title: "Twin Moons Prophecy",
          text: "Twin moons prophecy is being studied.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "an ambiguous candidate must not attach silently");
      const diagnostic = result.diagnostics.find(
        (candidate) => candidate.code === "candidate_reconciliation_ambiguous",
      );
      assert.ok(diagnostic, "an ambiguous candidate must warn");
      assert.deepEqual(diagnostic!.details?.candidateTargetNoteIds, ["world_twin_moons_a", "world_twin_moons_b"]);
      assertCounts(result, { groups: 1, ambiguous: 1 });
    }

    // Scope-incompatible notes are never selected.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "hidden_ledger",
          sectionKey: "facts",
          title: "Hidden Ledger",
          text: "The hidden ledger belongs to the eastern guild.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "a note from another scope must not be reused");
      assert.equal(result.diagnostics.length, 0, "a scope-excluded note is not an ambiguity");
    }

    // Scene/source notes are excluded even when their text matches.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "mirror_hall",
          sectionKey: "facts",
          title: "Mirror Hall",
          text: "The mirror hall reflects every spoken promise.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "scene/source notes must never be reconciliation targets");
    }

    // Target and same-response links are remapped together, keeping event closure intact.
    {
      const result = await reconcile([
        unit({
          bucket: "timeline_event",
          subjectId: "tobin_gate_arrival",
          sectionKey: "event",
          title: "Tobin Arrival",
          text: "Tobin arrived at the northern gate before dusk.",
          links: [{ target: sourceNote.id, relation: "extracted_from" }],
        }),
        unit({
          bucket: "world_fact",
          subjectId: "gate_witness",
          sectionKey: "facts",
          text: "The northern gate was opened for Tobin.",
          links: [{ target: "timeline_tobin_gate_arrival", relation: "evidenced_by" }],
        }),
      ]);
      assert.equal(result.remaps.get("timeline_tobin_gate_arrival"), "timeline_tobin_arrival");
      const dependent = result.units.find((candidate) => candidate.subjectId === "gate_witness");
      assert.deepEqual(
        dependent!.links.map((link) => link.target),
        ["timeline_tobin_arrival"],
        "links to a remapped candidate must follow the resolved note id",
      );
    }

    // Character/relationship candidates stay with their existing resolver.
    {
      const result = await reconcile([
        unit({
          bucket: "character_fact",
          subjectId: "cobalt_vault",
          sectionKey: "facts",
          title: "Cobalt Archive",
          text: "An unrelated sentence about the observatory floorboards.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "character candidates are owned by subject-identity.ts");
    }

    // Mutation compilation keeps the reconciled note and creates only the new one.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "cobalt_vault",
          sectionKey: "facts",
          title: "Cobalt Archive",
          text: "An unrelated sentence about the observatory floorboards.",
        }),
        unit({
          bucket: "world_fact",
          subjectId: "silver_moon_ritual",
          sectionKey: "facts",
          title: "Silver Moon Ritual",
          text: "The silver moon ritual requires three uncut garnets.",
        }),
      ]);
      const compiled = compileEvidenceUnitExtraction({
        unitResponse: { summary: "", units: result.units },
        sourceText: sourceNote.sections.facts.text,
        sourceNote: sourceNote as never,
        existingNotes: notes as never,
        scope: scopeA,
        modes: ["roleplay"],
        mode: "roleplay",
        sourceHash: sourceHashForLtmSourceNote(sourceNote as never),
        allowedBuckets: ["world_fact"],
        skipStructuredBackfill: true,
      });
      const mutations = compiled.compiledResponse.mutations;
      assert.equal(
        mutations.some((mutation) => mutation.kind === "create_note" && mutation.note.id === "world_cobalt_archive"),
        false,
        "a reconciled candidate must not create a duplicate note",
      );
      assert.ok(
        mutations.some(
          (mutation) =>
            (mutation.kind === "append_section" || mutation.kind === "update_section") &&
            mutation.noteId === "world_cobalt_archive",
        ),
        "a reconciled candidate must update the existing note",
      );
      assert.ok(
        mutations.some(
          (mutation) => mutation.kind === "create_note" && mutation.note.id === "world_silver_moon_ritual",
        ),
        "a genuinely new candidate must still create",
      );
    }

    // Boundedness: a crowded identity yields a bounded, sorted candidate list.
    {
      const crowded = [
        note({
          id: "world_echo_chamber",
          type: "world",
          title: "Echo Chamber",
          keywords: ["echo chamber"],
          text: "The echo chamber repeats the first spoken word.",
        }),
        ...Array.from({ length: 11 }, (_, index) =>
          note({
            id: `world_echo_chamber_${index + 2}`,
            type: "world",
            title: "Echo Chamber",
            keywords: ["echo chamber"],
            text: `The echo chamber variant ${index + 2} repeats a different word.`,
          }),
        ),
      ];
      const crowdedById = new Map(crowded.map((item) => [item.id, item]));
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "echo_chamber_study",
            sectionKey: "facts",
            title: "Echo Chamber",
            text: "The echo chamber is being studied again.",
          }),
        ],
        {
          index: buildIndex(crowded),
          storage: {
            getNotesByIds: async (ids: string[]) =>
              new Map(ids.filter((id) => crowdedById.has(id)).map((id) => [id, crowdedById.get(id)!])),
          },
        },
      );
      assert.equal(result.remaps.size, 0, "a crowded identity must not attach silently");
      const diagnostic = result.diagnostics.find(
        (candidate) => candidate.code === "candidate_reconciliation_ambiguous",
      );
      const candidateIds = diagnostic?.details?.candidateTargetNoteIds as string[] | undefined;
      assert.ok(
        candidateIds && candidateIds.length > 1 && candidateIds.length <= 8,
        "the candidate list must stay bounded",
      );
      assert.deepEqual(
        candidateIds,
        [...candidateIds].sort((left, right) => left.localeCompare(right)),
      );
    }

    // Determinism: identical inputs produce identical decisions.
    {
      const makeUnits = () => [
        unit({
          bucket: "world_fact",
          subjectId: "cobalt_vault",
          sectionKey: "facts",
          title: "Cobalt Archive",
          text: "An unrelated sentence about the observatory floorboards.",
        }),
      ];
      const first = await reconcile(makeUnits());
      const second = await reconcile(makeUnits());
      assert.deepEqual(Object.fromEntries(first.remaps), Object.fromEntries(second.remaps));
      assert.deepEqual(first.diagnostics, second.diagnostics);
    }

    // A legacy world id this unit cannot derive must not be remapped, or the match compiles
    // against a different new note.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "deep_archive",
          sectionKey: "facts",
          title: "Deep Archive",
          text: "The deep archive holds the drowned map.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "a legacy-prefixed world note is not a reachable target");
      assert.equal(result.matches.length, 0, "an unreachable match must not be recorded");
    }

    // Two notes with identical text are a genuine ambiguity, not a silent reuse.
    {
      const result = await reconcile([
        unit({
          bucket: "world_fact",
          subjectId: "echo_pair",
          sectionKey: "facts",
          title: "Echo Pair",
          text: "The echo pair repeats the same vow.",
        }),
      ]);
      assert.equal(result.remaps.size, 0, "exact-text duplicates must not attach silently");
      const diagnostic = result.diagnostics.find(
        (candidate) => candidate.code === "candidate_reconciliation_ambiguous",
      );
      assert.ok(diagnostic, "exact-text duplicates must warn");
      assert.deepEqual(diagnostic!.details?.candidateTargetNoteIds, ["world_echo_pair_a", "world_echo_pair_b"]);
    }

    // Unrelated note types must not crowd the bounded window and hide the compatible target.
    {
      const distractors = Array.from({ length: 11 }, (_, index) =>
        note({
          id: `char_distractor_${index + 1}`,
          type: "character",
          title: `Distractor ${index + 1}`,
          text: "The cobalt archive vault key is buried below the observatory floorboards.",
        }),
      );
      const target = note({
        id: "world_cobalt_archive_twin",
        type: "world",
        title: "Cobalt Archive Duplicate",
        text: "The cobalt archive vault key is buried below the observatory floorboards.",
      });
      const corpus = [target, ...distractors];
      const corpusById = new Map(corpus.map((item) => [item.id, item]));
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "cobalt_vault",
            sectionKey: "facts",
            title: "Cobalt Archive",
            text: "The cobalt archive vault key is buried below the observatory floorboards.",
          }),
        ],
        {
          index: buildIndex(corpus),
          storage: {
            getNotesByIds: async (ids: string[]) =>
              new Map(ids.filter((id) => corpusById.has(id)).map((id) => [id, corpusById.get(id)!])),
          },
        },
      );
      assert.equal(
        result.remaps.get("world_cobalt_vault"),
        "world_cobalt_archive_twin",
        "unrelated types must not crowd out the compatible target",
      );
    }

    // The bounded window counts candidate notes, not chunks: several sections of one note
    // must not consume the slate and hide the note that actually matches.
    {
      const noteText =
        "A survey of the cobalt archive found the vault key, the buried observatory entrance, and the floorboards beneath the northern hall.";
      const multiSection = (id: string, title: string) => ({
        ...note({ id, type: "world", title, text: noteText }),
        sections: {
          facts: { text: noteText, updatedAt: timestamp },
          notes: { text: noteText, updatedAt: timestamp },
          history: { text: noteText, updatedAt: timestamp },
        },
      });
      const corpus = [
        multiSection("world_aaa_archive", "AAA Archive"),
        note({ id: "world_cobalt_archive", type: "world", title: "Cobalt Archive", text: noteText }),
      ];
      const corpusById = new Map(corpus.map((item) => [item.id, item]));
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "cobalt_vault",
            sectionKey: "facts",
            title: "Cobalt Archive",
            text: "The cobalt archive vault key is buried below the observatory floorboards.",
          }),
        ],
        {
          maxCandidatesPerUnit: 2,
          index: buildIndex(corpus),
          storage: {
            getNotesByIds: async (ids: string[]) =>
              new Map(ids.filter((id) => corpusById.has(id)).map((id) => [id, corpusById.get(id)!])),
          },
        },
      );
      assert.equal(
        result.remaps.get("world_cobalt_vault"),
        "world_cobalt_archive",
        "a note with several sections must not crowd the compatible target out of the window",
      );
    }

    // Chunk-only truncation hides no note: extra sections of notes already in the window must not
    // mark the candidate set incomplete and block a unique match at the default cap.
    {
      const noteText = "The cobalt archive vault key is buried below the observatory floorboards.";
      const loiterers = Object.fromEntries(
        Array.from({ length: 40 }, (_, index) => [
          `note_${String(index).padStart(2, "0")}`,
          {
            text: `A stray cobalt archive footnote ${index} mentions the observatory floorboards in passing.`,
            updatedAt: timestamp,
          },
        ]),
      );
      const corpus = [
        {
          ...note({
            id: "world_archive_footnotes",
            type: "world",
            title: "Archive Footnotes",
            text: "The footnotes were gathered from the observatory.",
          }),
          sections: loiterers,
        },
        note({ id: "world_cobalt_archive", type: "world", title: "Cobalt Archive", text: noteText }),
      ];
      const corpusById = new Map(corpus.map((item) => [item.id, item]));
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "cobalt_vault",
            sectionKey: "facts",
            title: "Cobalt Archive",
            text: noteText,
          }),
        ],
        {
          index: buildIndex(corpus),
          storage: {
            getNotesByIds: async (ids: string[]) =>
              new Map(ids.filter((id) => corpusById.has(id)).map((id) => [id, corpusById.get(id)!])),
          },
        },
      );
      assert.equal(
        result.remaps.get("world_cobalt_vault"),
        "world_cobalt_archive",
        "dropped chunks of an already-visible note must not block the match",
      );
    }

    // An incomplete window cannot confirm a create: a bounded search that dropped notes must warn
    // even when the visible compatible candidates hold no match.
    {
      const corpus = [
        note({
          id: "world_moonlit_rite",
          type: "world",
          title: "Moonlit Rite",
          text: "The moon ritual at the eastern shrine was abandoned.",
        }),
        note({
          id: "world_garnet_offering",
          type: "world",
          title: "Garnet Offering",
          text: "A garnet ritual offering was left at the eastern shrine.",
        }),
      ];
      const corpusById = new Map(corpus.map((item) => [item.id, item]));
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "silver_moon_ritual",
            sectionKey: "facts",
            title: "Silver Moon Ritual",
            text: "The silver moon ritual requires three uncut garnets.",
          }),
        ],
        {
          maxCandidatesPerUnit: 1,
          index: buildIndex(corpus),
          storage: {
            getNotesByIds: async (ids: string[]) =>
              new Map(ids.filter((id) => corpusById.has(id)).map((id) => [id, corpusById.get(id)!])),
          },
        },
      );
      assert.equal(result.remaps.size, 0, "an incomplete window must not confirm a create");
      const diagnostic = result.diagnostics.find(
        (candidate) => candidate.code === "candidate_reconciliation_incomplete",
      );
      assert.ok(diagnostic, "an incomplete window without a match must warn for review");
      assert.deepEqual(diagnostic!.details?.candidateTargetNoteIds, []);
      assertCounts(result, { groups: 1, incomplete: 1 });
    }

    // A singleton decision is only safe when the candidate set is complete; a window that
    // dropped ranked notes must leave the candidate unattached for review.
    {
      const corpus = [
        note({
          id: "world_cobalt_archive",
          type: "world",
          title: "Cobalt Archive",
          text: "The cobalt archive vault key is buried below the observatory floorboards.",
        }),
        note({
          id: "world_cobalt_ledger",
          type: "world",
          title: "Cobalt Ledger",
          text: "The cobalt archive ledger mentions a vault key kept elsewhere.",
        }),
      ];
      const corpusById = new Map(corpus.map((item) => [item.id, item]));
      const result = await reconcile(
        [
          unit({
            bucket: "world_fact",
            subjectId: "cobalt_vault",
            sectionKey: "facts",
            title: "Cobalt Archive",
            text: "The cobalt archive vault key is buried below the observatory floorboards.",
          }),
        ],
        {
          maxCandidatesPerUnit: 1,
          index: buildIndex(corpus),
          storage: {
            getNotesByIds: async (ids: string[]) =>
              new Map(ids.filter((id) => corpusById.has(id)).map((id) => [id, corpusById.get(id)!])),
          },
        },
      );
      assert.equal(result.remaps.size, 0, "an incomplete candidate set must not auto-remap");
      assert.equal(result.matches.length, 0, "an incomplete candidate set must not record a match");
      const diagnostic = result.diagnostics.find(
        (candidate) => candidate.code === "candidate_reconciliation_incomplete",
      );
      assert.ok(diagnostic, "an incomplete candidate set must warn for review");
      assertCounts(result, { groups: 1, incomplete: 1 });
    }

    // The complete commit-time set (`candidateNotes`) keeps the bounded path's rules: the same
    // filters, identity keys, content threshold and candidate order.
    {
      const words = Array.from({ length: 33 }, (_, index) => `token${index}`);
      const text = (count: number) => words.slice(0, count).join(" ");
      const worldUnit = (subjectId: string, extra: { title?: string; text?: string; subjectNames?: string[] } = {}) =>
        unit({
          bucket: "world_fact",
          subjectId,
          sectionKey: "facts",
          text: extra.text ?? "An unrelated sentence about the observatory floorboards.",
          ...(extra.title ? { title: extra.title } : {}),
          ...(extra.subjectNames ? { subjectNames: extra.subjectNames } : {}),
        });
      const lantern = (id: string, overrides: Record<string, unknown> = {}) => ({
        ...note({ id, type: "world", title: "Lantern Bridge", text: "The lantern bridge spans the river." }),
        ...overrides,
      });
      const cases: Array<{
        name: string;
        units: unknown[];
        candidateNotes: unknown[];
        scope?: Record<string, unknown>;
        remap?: [string, string];
        matchKind?: "identity" | "content";
        ambiguous?: string[];
      }> = [
        {
          name: "identity by title",
          units: [worldUnit("river_crossing", { title: "Lantern Bridge" })],
          candidateNotes: [lantern("world_lantern_bridge_old")],
          remap: ["world_river_crossing", "world_lantern_bridge_old"],
          matchKind: "identity",
        },
        {
          name: "identity by subjectId",
          units: [worldUnit("lantern_bridge")],
          candidateNotes: [lantern("world_lantern_bridge_old")],
          remap: ["world_lantern_bridge", "world_lantern_bridge_old"],
          matchKind: "identity",
        },
        {
          name: "identity by subjectNames",
          units: [worldUnit("river_crossing", { subjectNames: ["Lantern Bridge"] })],
          candidateNotes: [lantern("world_lantern_bridge_old")],
          remap: ["world_river_crossing", "world_lantern_bridge_old"],
          matchKind: "identity",
        },
        {
          name: "same content with other case and punctuation",
          units: [worldUnit("river_span", { text: "the LANTERN bridge, spans the river!" })],
          candidateNotes: [lantern("world_lantern_bridge_old", { title: "Old Crossing" })],
          remap: ["world_river_span", "world_lantern_bridge_old"],
          matchKind: "content",
        },
        {
          name: "content overlap at the 0.85 threshold",
          units: [worldUnit("token_set", { text: text(17) })],
          candidateNotes: [note({ id: "world_token_note", type: "world", title: "Token Note", text: text(20) })],
          remap: ["world_token_set", "world_token_note"],
          matchKind: "content",
        },
        {
          name: "content overlap just below the threshold",
          units: [worldUnit("token_set", { text: text(28) })],
          candidateNotes: [note({ id: "world_token_note", type: "world", title: "Token Note", text: text(33) })],
        },
        {
          name: "a note with an empty title or no sections",
          units: [worldUnit("punctuation_only", { title: "!!!", text: "The lantern bridge spans the river." })],
          candidateNotes: [
            lantern("world_empty_title", { title: "!!!", sections: {} }),
            lantern("world_no_sections", { title: "Quiet Ford", sections: {} }),
          ],
        },
        {
          name: "archived, resolved, source, scene, global, other-scope, other-mode and other-type notes",
          units: [worldUnit("river_crossing", { title: "Lantern Bridge" })],
          candidateNotes: [
            lantern("world_archived", { status: "archived" }),
            lantern("world_resolved", { status: "resolved" }),
            lantern("source_lantern", { type: "source" }),
            lantern("scene_lantern", { type: "scene" }),
            lantern("world_global", { scope: {} }),
            lantern("world_other_chat", { scope: scopeB }),
            lantern("world_shared_wider", { scope: { ...scopeA, characterIds: ["character-x"] } }),
            lantern("world_game_mode", { modes: ["game"] }),
            lantern("thread_lantern", { type: "thread" }),
            lantern("world_lantern_bridge_old"),
          ],
          remap: ["world_river_crossing", "world_lantern_bridge_old"],
          matchKind: "identity",
        },
        {
          name: "a note in a narrower scope than the source",
          units: [worldUnit("river_crossing", { title: "Lantern Bridge" })],
          scope: { ...scopeA, characterIds: ["character-x"] },
          candidateNotes: [lantern("world_lantern_bridge_old")],
          remap: ["world_river_crossing", "world_lantern_bridge_old"],
          matchKind: "identity",
        },
        {
          name: "the derived id",
          units: [worldUnit("lantern_bridge", { title: "Lantern Bridge" })],
          candidateNotes: [lantern("world_lantern_bridge")],
        },
        {
          // The diagnostic keeps the first eight plausible notes in candidate order, then sorts them.
          name: "nine plausible notes",
          units: [worldUnit("river_crossing", { title: "Lantern Bridge" })],
          candidateNotes: ["8", "7", "6", "5", "4", "3", "2", "1", "0"].map((suffix) =>
            lantern(`world_lantern_${suffix}`),
          ),
          ambiguous: ["1", "2", "3", "4", "5", "6", "7", "8"].map((suffix) => `world_lantern_${suffix}`),
        },
      ];
      for (const testCase of cases) {
        const result = await reconcile(testCase.units, {
          candidateNotes: testCase.candidateNotes,
          ...(testCase.scope ? { scope: testCase.scope } : {}),
        });
        assert.deepEqual(
          [...result.remaps],
          testCase.remap ? [testCase.remap] : [],
          `candidateNotes, ${testCase.name}: remap`,
        );
        assert.deepEqual(
          result.matches.map((match: { matchKind: string }) => match.matchKind),
          testCase.matchKind ? [testCase.matchKind] : [],
          `candidateNotes, ${testCase.name}: match kind`,
        );
        const ambiguity = result.diagnostics.find(
          (candidate: { code: string }) => candidate.code === "candidate_reconciliation_ambiguous",
        );
        assert.deepEqual(
          ambiguity?.details?.candidateTargetNoteIds,
          testCase.ambiguous,
          `candidateNotes, ${testCase.name}: ambiguity`,
        );
        assert.equal(
          result.diagnostics.some(
            (candidate: { code: string }) => candidate.code === "candidate_reconciliation_incomplete",
          ),
          false,
          `candidateNotes, ${testCase.name}: a complete set is never incomplete`,
        );
      }
    }

    // A commit-time reconciliation filters and reads each candidate note once per call, not once
    // per candidate group, so its cost stays one pass over the vault however many groups a source has.
    {
      let scopeReads = 0;
      let sectionReads = 0;
      const counted = (id: string) => {
        const plain = note({ id, type: "world", title: `Counted ${id}`, text: `The ${id} ledger is sealed.` });
        const { scope, sections, ...rest } = plain;
        return Object.defineProperties(rest, {
          scope: { enumerable: true, get: () => (scopeReads++, scope) },
          sections: { enumerable: true, get: () => (sectionReads++, sections) },
        });
      };
      const candidateNotes = ["world_count_a", "world_count_b", "world_count_c", "world_count_d"].map(counted);
      const result = await reconcile(
        ["first_group", "second_group", "third_group"].map((subjectId) =>
          unit({ bucket: "world_fact", subjectId, sectionKey: "facts", text: `The ${subjectId} harbor is flooded.` }),
        ),
        { candidateNotes },
      );
      assertCounts(result, { groups: 3, created: 3 });
      assert.ok(
        scopeReads <= candidateNotes.length,
        `each candidate's scope must be checked once per call, not per group (${scopeReads} reads)`,
      );
      assert.ok(
        sectionReads <= candidateNotes.length,
        `each candidate's sections must be read once per call, not per group (${sectionReads} reads)`,
      );
    }

    process.stdout.write(
      "Long-Term Memory candidate reconciliation regression: bounded reuse, create, ambiguity, scope, link closure, mutation kinds ok\n",
    );
  } finally {
    releaseHost();
    await rm(dataDir, { recursive: true, force: true });
  }
}

// Issue #1085 proof: reconciliation recall must not depend on the prompt-sized
// `existingTypedNotes` window. This builds a vault larger than the default
// existing-note budget (12 chunks), proves the prompt window misses the matching
// notes, and proves per-candidate bounded retrieval still reconciles every one.
async function recallBeyondPromptWindow() {
  const source = "../packages/long-term-memory/src/engine/packages/server/src/services/long-term-memory";
  const { reconcileEvidenceUnitCandidates } = await import(`${source}/extraction/candidate-reconciliation.ts`);
  const { LongTermMemoryStorage } = await import(`${source}/persistence/storage.ts`);
  const { rebuildLongTermMemoryIndexes, loadOrRebuildLongTermMemoryIndexes } = await import(
    `${source}/recall/rebuild.ts`
  );
  const { retrieveLongTermMemory } = await import(`${source}/recall/retrieval.ts`);
  const { sourceHashForLtmSourceNote } = await import(`${source}/extraction/source-hash.ts`);
  const { configurePackageRuntime } = await import(`${source}/package-runtime.ts`);
  const { prepareLongTermMemorySource } = await import(`${source}/extraction/source-processing.ts`);
  const { readLtmDebugLog } = await import(`${source}/maintenance/debug-log.ts`);

  const timestamp = "2026-07-21T00:00:00.000Z";
  const scope = { chatId: "chat-a", chatIds: ["chat-a"] };
  const dataDir = await mkdtemp(join(tmpdir(), "marinara-ltm-reconcile-recall-"));
  const releaseHost = configurePackageRuntime({
    isDebugAgentsEnabled: () => false,
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    ...ltmTestRuntime(dataDir),
    resources: {
      listCharacters: async () => [],
      listPersonas: async () => [],
      listLorebooks: async () => [],
    },
    persistence: {
      getChat: async () => null,
      listChats: async () => [],
      updateChatMetadata: async () => {},
    },
  });
  const root = join(dataDir, "long-term-memory");

  const noteInput = (input: {
    id: string;
    type: string;
    title: string;
    text: string;
    scope?: Record<string, unknown>;
    tags?: string[];
    sectionKey?: string;
    provenance?: { kind: string; sourceId: string; entryId: string };
  }) => ({
    id: input.id,
    title: input.title,
    type: input.type,
    status: "active",
    modes: ["roleplay"],
    scope: input.scope ?? scope,
    tags: input.tags ?? [],
    keywords: [],
    links: [],
    sections: { [input.sectionKey ?? "facts"]: { text: input.text, updatedAt: timestamp } },
    ...(input.provenance ? { provenance: input.provenance } : {}),
    createdAt: timestamp,
    updatedAt: timestamp,
    version: 1,
  });

  try {
    const storage = new LongTermMemoryStorage(root);
    const sourceText = "The observatory archive ledger records the cobalt vault survey.";
    await storage.createNote(
      noteInput({
        id: "source_session_recall",
        type: "source",
        title: "Session recall",
        text: sourceText,
        tags: ["source_summary"],
        sectionKey: "source",
        provenance: { kind: "chat_summary", sourceId: "chat-a", entryId: "entry-1" },
      }) as never,
    );
    const sourceNote = (await storage.getNote("source_session_recall"))!;

    // 16 distractors share the source vocabulary, so the prompt-sized window is filled by them.
    // The 12 targets carry a unique marker that only their own candidate query reaches.
    for (let index = 0; index < 16; index += 1) {
      await storage.createNote(
        noteInput({
          id: `world_ledger_entry_${index + 1}`,
          type: "world",
          title: `Ledger Entry ${index + 1}`,
          text: `Observatory archive ledger entry ${index + 1} records a routine vault survey.`,
        }) as never,
      );
    }
    const targets = [
      "granite",
      "marble",
      "basalt",
      "quartzite",
      "feldspar",
      "amethyst",
      "topaz",
      "garnet",
      "jade",
      "onyx",
      "opal",
      "jasper",
    ].map((marker, index) => ({
      noteId: `world_marker_${index + 1}`,
      marker,
    }));
    const markerText = (marker: string) =>
      `The ${marker} sigil and ${marker} ward and ${marker} altar mark the ${marker} vault.`;
    for (const target of targets) {
      await storage.createNote(
        noteInput({
          id: target.noteId,
          type: "world",
          title: `Marker ${target.marker}`,
          text: markerText(target.marker),
        }) as never,
      );
    }
    // A same-subject note in another scope must never be selected.
    await storage.createNote(
      noteInput({
        id: "world_marker_1_other_chat",
        type: "world",
        title: "Marker granite",
        text: markerText("granite"),
        scope: { chatId: "chat-b", chatIds: ["chat-b"] },
      }) as never,
    );
    // Two same-title notes make a candidate genuinely ambiguous at extraction time.
    await storage.createNote(
      noteInput({
        id: "world_ambiguous_sigil_a",
        type: "world",
        title: "Ambiguous Sigil",
        text: "The ambiguous sigil first reading points north.",
      }) as never,
    );
    await storage.createNote(
      noteInput({
        id: "world_ambiguous_sigil_b",
        type: "world",
        title: "Ambiguous Sigil",
        text: "The ambiguous sigil second reading points south.",
      }) as never,
    );

    await rebuildLongTermMemoryIndexes({ root });
    const index = await loadOrRebuildLongTermMemoryIndexes(root);

    // The prompt-sized window misses every target.
    const promptWindow = await retrieveLongTermMemory({
      root,
      queryText: sourceText,
      scope,
      mode: "roleplay",
      maxChunks: 12,
      maxTokens: 4_096,
    });
    const promptNoteIds = new Set(promptWindow.chunks.map((chunk) => chunk.chunk.noteId));
    assert.equal(
      targets.some((target) => promptNoteIds.has(target.noteId)),
      false,
      "the fixture must exceed the prompt-sized existing-note window",
    );

    const unit = (target: (typeof targets)[number]) => ({
      id: randomUUID(),
      bucket: "world_fact",
      subjectId: `sealed_vault_${target.marker}`,
      sectionKey: "facts",
      text: markerText(target.marker),
      claimKind: "static",
      importance: "major",
      keywords: [],
      evidence: [`source_note:${sourceNote.id}`],
      confidence: 0.95,
      salience: 0.8,
      status: "active",
      links: [],
      sourceHash: sourceHashForLtmSourceNote(sourceNote as never),
    });

    const resolved = await Promise.all(
      targets.map(async (target) => {
        const result = await reconcileEvidenceUnitCandidates({
          units: [unit(target)] as never,
          root,
          scope,
          mode: "roleplay",
          storage,
          index,
          // The cap must cover the whole ranked note set: a smaller window is correctly treated
          // as an incomplete candidate set and left for review instead of being remapped.
          maxCandidatesPerUnit: 32,
        });
        return { target, result };
      }),
    );

    const recalled = resolved.filter(
      ({ target, result }) => result.remaps.get(`world_sealed_vault_${target.marker}`) === target.noteId,
    );
    assert.equal(recalled.length, targets.length, "every recorded candidate must meet the recall floor");
    assert.equal(
      resolved.some(({ result }) => [...result.remaps.values()].includes("world_marker_1_other_chat")),
      false,
      "scope-incompatible notes must never be reconciled",
    );
    assert.equal(
      resolved.every(({ result }) => result.diagnostics.length === 0),
      true,
      "an unambiguous candidate set must not warn",
    );

    // An ambiguous reconciliation must gate auto-apply on review.
    const ambiguousContent = JSON.stringify({
      summary: "One ambiguous claim.",
      units: [
        {
          bucket: "world_fact",
          subjectId: "ambiguous_sigil",
          sectionKey: "facts",
          title: "Ambiguous Sigil",
          text: "The ambiguous sigil points north and south.",
          claimKind: "static",
          importance: "major",
          evidence: [`source_note:${sourceNote.id}`],
          confidence: 0.95,
          salience: 0.8,
          status: "active",
          links: [],
          sourceHash: sourceHashForLtmSourceNote(sourceNote as never),
        },
      ],
    });
    let capturedMessages: unknown[] = [];
    const languageModel = {
      name: "FixtureModel",
      model: "fixture-model",
      maxContext: null,
      maxOutputTokens: null,
      fitContext(messages: unknown[], fitOptions: { maxTokens: number }) {
        return {
          messages,
          maxTokens: fitOptions.maxTokens,
          estimatedTokensBefore: 20,
          estimatedTokensAfter: 20,
          trimmed: false,
        };
      },
      async chatComplete(messages: unknown[]) {
        capturedMessages = messages;
        return { content: ambiguousContent, finishReason: "stop" };
      },
    };
    const prepared = await prepareLongTermMemorySource({
      sourceNote: sourceNote as never,
      languageModel: languageModel as never,
      scope,
      modes: ["roleplay"],
      mode: "roleplay",
      extractionMode: "roleplay",
      operationId: randomUUID(),
      root,
    });
    assert.equal(prepared.reviewRequired, true, "an ambiguous reconciliation must require review");
    assert.ok(
      prepared.diagnostics.some((diagnostic) => diagnostic.code === "candidate_reconciliation_ambiguous"),
      "the ambiguity diagnostic must reach the draft",
    );

    // Issue #1449 proof: a create-only preparation still records the outcome counts. The vault holds
    // no timeline notes, so this candidate has nothing to match in a complete window.
    const createOnlyOperationId = randomUUID();
    const createOnlyContent = JSON.stringify({
      summary: "One new claim.",
      units: [
        {
          bucket: "timeline_event",
          subjectId: "brand_new_beacon",
          sectionKey: "event",
          title: "Brand New Beacon",
          text: "The brand new beacon burns green at dusk.",
          claimKind: "static",
          importance: "major",
          evidence: [`source_note:${sourceNote.id}`],
          confidence: 0.95,
          salience: 0.8,
          status: "active",
          links: [],
          sourceHash: sourceHashForLtmSourceNote(sourceNote as never),
        },
      ],
    });
    await prepareLongTermMemorySource({
      sourceNote: sourceNote as never,
      languageModel: {
        ...languageModel,
        chatComplete: async () => ({ content: createOnlyContent, finishReason: "stop" }),
      } as never,
      scope,
      modes: ["roleplay"],
      mode: "roleplay",
      extractionMode: "roleplay",
      operationId: createOnlyOperationId,
      root,
    });
    const reconciliationEvents = (await readLtmDebugLog({ operationId: createOnlyOperationId }, root)).filter(
      (event) => event.action === "candidate_reconciliation",
    );
    assert.equal(reconciliationEvents.length, 1, "a create-only run must still record one reconciliation event");
    assert.equal(reconciliationEvents[0]!.status, "ok");
    assert.deepEqual(reconciliationEvents[0]!.counts, {
      groups: 1,
      matched: 0,
      created: 1,
      ambiguous: 0,
      incomplete: 0,
    });

    // Issue #1086 proof: the prompt must not serialize the broad existing-note
    // collection. This vault is larger than the prompt window, so the removed
    // `existingTypedNotes` block and its note text would otherwise be present.
    const promptBody = JSON.stringify(capturedMessages);
    assert.equal(
      promptBody.includes("existingTypedNotes"),
      false,
      "the extraction prompt must not serialize existingTypedNotes",
    );
    assert.equal(
      promptBody.includes("records a routine vault survey"),
      false,
      "existing note text must not be serialized into the extraction prompt",
    );
    assert.ok(promptBody.includes(sourceText), "the extraction prompt must still carry the source text");

    process.stdout.write(
      `Long-Term Memory reconciliation recall regression: ${recalled.length}/${targets.length} beyond the prompt window, bounded, scope-safe, review-gated ok\n`,
    );
  } finally {
    releaseHost();
    await rm(dataDir, { recursive: true, force: true });
  }
}

void runRegressionToCompletion("long-term-memory-candidate-reconciliation", async () => {
  await main();
  await recallBeyondPromptWindow();
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
