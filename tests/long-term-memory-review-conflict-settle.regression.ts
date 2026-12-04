// Focused regression for what a conflict choice writes (soup/review-manual-fix item 9).
// Run via the LTM runner: test-ltm.sh review-conflict-settle
import assert from "node:assert/strict";
import {
  addKeepsSavedText,
  keptConflictText,
  locateConflict,
  settleMutationConflict,
  storedConflictPatch,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/review/conflict-settle.ts";

const conflict = {
  field: "facts",
  existing: "Saved fact",
  proposed: "New fact",
  resolution: "pending" as const,
  policy: "manual review",
};
const unmatched = { ...conflict, field: "timeline" };
const section = (text: string) => ({ text, importance: "major" as const, updatedAt: "2026-07-30T00:00:00.000Z" });
const now = "2026-12-04T00:00:00.000Z";

const note = (sections: Record<string, ReturnType<typeof section>>, conflicts: unknown[]) =>
  ({
    id: "world_a",
    title: "A",
    type: "world",
    status: "active",
    modes: ["roleplay"],
    scope: {},
    tags: [],
    keywords: [],
    links: [],
    sections,
    conflicts,
    createdAt: now,
    updatedAt: now,
    version: 1,
  }) as any;
const create = (sections: Record<string, ReturnType<typeof section>>, conflicts: unknown[]) =>
  ({
    id: "m1",
    kind: "create_note",
    claimKind: "static",
    risk: "low",
    confidence: 0.9,
    summary: "s",
    evidence: [],
    note: note(sections, conflicts),
  }) as any;

// A conflict on the proposed note: keeping the existing text takes the matched section out, so Add leaves the saved one.
const two = create({ facts: section("New fact text"), mood: section("Calm") }, [conflict]);
const savedWithFacts = note({ facts: section("Saved fact") }, []);
const keptExisting = settleMutationConflict(two, conflict, "existing", savedWithFacts);
assert.deepEqual(Object.keys(keptExisting.note.sections), ["mood"]);
assert.equal(keptExisting.note.conflicts[0].resolution, "user_decided");
assert.equal(keptExisting.note.conflicts[0].existing, "Saved fact");

// Left with no section, the matched section carries the saved text, never the new text.
const only = create({ facts: section("New fact text") }, [conflict]);
const fallback = settleMutationConflict(only, conflict, "existing", savedWithFacts);
assert.deepEqual(Object.keys(fallback.note.sections), ["facts"]);
assert.equal(fallback.note.sections.facts.text, "Saved fact");
assert.equal(fallback.note.sections.facts.updatedAt, "2026-07-30T00:00:00.000Z");

// The saved section was edited since the conflict was recorded: Add keeps its text as it is now, and so does the record.
const editedSaved = note({ facts: section("Edited saved fact") }, []);
const keptEdited = settleMutationConflict(only, conflict, "existing", editedSaved);
assert.equal(keptEdited.note.sections.facts.text, "Edited saved fact");
assert.equal(keptEdited.note.conflicts[0].existing, "Edited saved fact");

// A section matches a conflict's field only as a whole word: "facts" names no "fact" section, a path to it does.
const named = (field: string, sections: Record<string, ReturnType<typeof section>>) =>
  locateConflict({ ...conflict, field }, create(sections, [{ ...conflict, field }]), undefined).mutationKeys;
assert.deepEqual(named("facts", { fact: section("Other") }), []);
assert.deepEqual(named("sections.facts.text", { facts: section("New") }), ["facts"]);
assert.deepEqual(named("factsheet", { facts: section("New") }), []);

// A saved note without that section has nothing to leave alone: the section carries the saved text, so it is not dropped.
const unsaved = settleMutationConflict(two, conflict, "existing", note({ mood: section("Calm") }, []));
assert.deepEqual(Object.keys(unsaved.note.sections), ["facts", "mood"]);
assert.equal(unsaved.note.sections.facts.text, "Saved fact");
assert.equal(unsaved.note.sections.mood.text, "Calm");
assert.equal(settleMutationConflict(two, conflict, "existing").note.sections.facts.text, "Saved fact");

// Using the new text keeps the section and records the new text.
const keptNew = settleMutationConflict(two, conflict, "proposed");
assert.equal(keptNew.note.sections.facts.text, "New fact text");
assert.equal(keptNew.note.conflicts[0].existing, "New fact");
assert.equal(keptNew.note.conflicts[0].resolution, "user_decided");

// A conflict whose field names no section is only marked settled: sections stay, no kept text is recorded.
const noMatch = create({ facts: section("New fact text") }, [unmatched]);
assert.deepEqual(locateConflict(unmatched, noMatch, undefined).mutationKeys, []);
assert.equal(keptConflictText(unmatched, "settled"), null);
const settledOnly = settleMutationConflict(noMatch, unmatched, "settled");
assert.deepEqual(settledOnly.note.sections, noMatch.note.sections);
assert.equal(settledOnly.note.conflicts[0].resolution, "user_decided");
assert.equal(settledOnly.note.conflicts[0].existing, "Saved fact");

// A conflict stored on the saved memory: using the new text sends the whole section with its text and updatedAt changed.
const stored = note({ facts: { ...section("Saved fact"), evidence: ["e1"] }, mood: section("Calm") }, [conflict]);
const located = locateConflict(conflict, create({ mood: section("x") }, []), stored);
assert.equal(located.inStored, true);
assert.deepEqual(located.storedKeys, ["facts"]);
const patchNew = storedConflictPatch(stored, conflict, "proposed", now);
assert.deepEqual(patchNew.sections, { facts: { ...stored.sections.facts, text: "New fact", updatedAt: now } });
assert.equal(patchNew.conflicts[0].resolution, "user_decided");
assert.equal(patchNew.conflicts[0].existing, "New fact");

// Keeping the existing text leaves the sections alone and records the section's current text, as the Vault's button does.
const edited = note({ facts: section("Edited saved fact") }, [conflict]);
const patchKeep = storedConflictPatch(edited, conflict, "existing", now);
assert.equal("sections" in patchKeep, false);
assert.equal(patchKeep.conflicts[0].existing, "Edited saved fact");
assert.equal(keptConflictText(conflict, "existing", edited), "Edited saved fact");

// No matched section on the saved memory: marking it settled sends the conflict alone.
const patchSettled = storedConflictPatch(note({ facts: section("x") }, [unmatched]), unmatched, "settled", now);
assert.equal("sections" in patchSettled, false);
assert.equal(patchSettled.conflicts[0].resolution, "user_decided");

// Add merges a new note into a saved memory instead of replacing it: an additive section keeps the saved text and gains
// the new one, and a user-owned section keeps the saved text. Only those cases say "Add new text"; others keep "Use".
const savedSource = { owner: "source" as const, sourceNoteId: "s", sourceHash: "h", ...section("Saved fact") };
const savedManual = { owner: "manual" as const, ...section("Saved fact") };
const withContribution = (type: string, key: string, contributions?: unknown[]) =>
  ({ ...note({ [key]: { ...section("Saved fact"), ...(contributions ? { contributions } : {}) } }, []), type }) as any;
const factsMutation = create({ facts: section("New fact text") }, [conflict]);
const stateConflict = { ...conflict, field: "state" };
const stateMutation = create({ state: section("New state") }, [stateConflict]);
// An additive section (a world note's facts) is saved text plus new text.
assert.equal(addKeepsSavedText(conflict, factsMutation, withContribution("world", "facts", [savedSource])), true);
// A non-additive section is replaced by the new text, unless the saved text is user-owned.
const savedState = (contributions?: unknown[]) => withContribution("relationship", "state", contributions);
assert.equal(addKeepsSavedText(stateConflict, stateMutation, savedState([savedSource])), false);
assert.equal(addKeepsSavedText(stateConflict, stateMutation, savedState([savedSource, savedManual])), true);
assert.equal(addKeepsSavedText(stateConflict, stateMutation, savedState()), true);
// An anchor note's sections are never additive.
const anchored = { ...savedState([savedSource]), tags: ["anchor"] };
assert.equal(addKeepsSavedText(stateConflict, stateMutation, anchored), false);
// Nothing saved to keep, a saved note lacking the section, a conflict settled on the saved memory, or no section
// match: Add replaces or only marks the conflict, so the label stays.
assert.equal(addKeepsSavedText(conflict, factsMutation, undefined), false);
assert.equal(addKeepsSavedText(conflict, factsMutation, withContribution("world", "mood", [savedSource])), false);
assert.equal(
  addKeepsSavedText(conflict, create({ mood: section("Calm") }, []), withContribution("world", "facts")),
  false,
);
assert.equal(addKeepsSavedText(unmatched, factsMutation, withContribution("world", "facts")), false);

console.log("LTM review conflict settle regression OK");
