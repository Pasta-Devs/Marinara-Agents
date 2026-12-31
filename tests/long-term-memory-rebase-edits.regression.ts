import assert from "node:assert/strict";

import { rebaseEdits } from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/vault/rebase-edits.ts";
import type { LtmNote } from "../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts";

const stamp = "2026-07-30T00:00:00.000Z";
const base = {
  id: "world_harbor",
  title: "Harbor",
  type: "world",
  status: "active",
  modes: ["roleplay"],
  scope: {},
  tags: [],
  keywords: ["harbor", "boats"],
  links: [{ target: "char_nyra", relation: "involves" }],
  sections: {
    facts: { text: "The harbor is open.", importance: "minor", updatedAt: stamp },
    hooks: { text: "A ledger is missing.", updatedAt: stamp },
  },
  createdAt: stamp,
  updatedAt: stamp,
  version: 1,
} as LtmNote;
const section = (text: string, extra = {}) => ({ text, updatedAt: stamp, ...extra }) as LtmNote["sections"][string];
const none = { fields: [], sections: [] };

// Without edits the editor takes the newer copy exactly, so it does not look unsaved.
const theirs = {
  ...base,
  version: 2,
  status: "archived",
  scope: { chatIds: ["chat-a"] },
  keywords: ["boats", "tide"],
  links: [...base.links, { target: "char_otto", relation: "involves" }],
  sections: { facts: section("The harbor is closed.", { importance: "major" }), weather: section("Fog at dawn.") },
} as LtmNote;
{
  const { note, overwritten } = rebaseEdits(structuredClone(base), base, theirs);
  assert.equal(JSON.stringify(note), JSON.stringify(theirs));
  assert.deepEqual(overwritten, none);
}

// Edits to other parts stay, and everything I did not touch is the newer copy's.
{
  const mine = {
    ...base,
    title: "Old harbor",
    keywords: ["harbor", "boats", "pier"],
    links: [],
    sections: { ...base.sections, rumors: section("Smugglers land here.") },
  } as LtmNote;
  const { note, overwritten } = rebaseEdits(mine, base, theirs);
  assert.equal(note.version, 2, "the next save is based on the newer copy");
  assert.equal(note.title, "Old harbor");
  assert.equal(note.status, "archived", "an archive made elsewhere is not undone");
  assert.deepEqual(note.scope, { chatIds: ["chat-a"] }, "where it is available is the newer choice");
  assert.deepEqual(note.keywords, ["boats", "tide", "pier"], "my added keyword joins theirs, their removal holds");
  assert.deepEqual(note.links, [theirs.links[1]], "my removed link stays removed, their added one stays");
  assert.deepEqual(Object.keys(note.sections), ["facts", "weather", "rumors"], "a detail they deleted stays deleted");
  assert.equal(note.sections.facts?.text, "The harbor is closed.");
  assert.deepEqual(overwritten, none);
}

// Text we both rewrote keeps mine and is named, so the writer can look before saving over it.
{
  const mine = {
    ...base,
    title: "Old harbor",
    sections: { ...base.sections, facts: { ...base.sections.facts!, text: "The harbor is mine." } },
  } as LtmNote;
  const { note, overwritten } = rebaseEdits(mine, base, { ...theirs, title: "New harbor" });
  assert.equal(note.title, "Old harbor");
  assert.equal(note.sections.facts?.text, "The harbor is mine.");
  assert.equal(note.sections.facts?.importance, "major", "a part of the detail I did not edit is the newer one");
  assert.deepEqual(overwritten, { fields: ["title"], sections: ["facts"] });
}

// Deleting a detail someone rewrote, and editing one someone deleted, are both overlaps.
{
  const mine = {
    ...base,
    sections: { hooks: { ...base.sections.hooks!, text: "The ledger is found." } },
  } as LtmNote;
  const { note, overwritten } = rebaseEdits(mine, base, theirs);
  assert.equal(note.sections.facts, undefined);
  assert.equal(note.sections.hooks?.text, "The ledger is found.");
  assert.deepEqual([...overwritten.sections].sort(), ["facts", "hooks"]);
}

// My own status change goes through when nobody else changed it. When someone did, theirs stands and the writer is told.
{
  const statusOf = (mine: LtmNote["status"], newer: LtmNote["status"]) => {
    const { note, statusReplaced } = rebaseEdits({ ...base, status: mine }, base, { ...theirs, status: newer });
    return [note.status, statusReplaced];
  };
  assert.deepEqual(statusOf("resolved", "active"), ["resolved", false]);
  assert.deepEqual(statusOf("resolved", "archived"), ["archived", true]);
  assert.deepEqual(statusOf("archived", "archived"), ["archived", false]);
  assert.deepEqual(statusOf("active", "archived"), ["archived", false]);
}

console.log("long-term-memory rebase-edits regression OK");
