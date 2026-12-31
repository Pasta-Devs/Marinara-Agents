// Focused regression for the Memories editor's keyword split and its link picker: what the keyword key counts, which
// rows a memory's links make, the link type a new link starts with, and the order and search of the picker.
import assert from "node:assert/strict";
import { ltmLinkRelationSchema } from "../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts";
import type { LtmNote } from "../packages/long-term-memory/src/engine/packages/shared/src/features/agents/long-term-memory/schema.ts";
import {
  activeKeywords,
  activeKeywordValues,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/vault/active-keywords.ts";
import {
  LINK_RELATIONS,
  linkSuggestions,
  linkedMemoryEntries,
  matchesLinkSearch,
  memoryWords,
  sortLinkCandidates,
  usualLinkRelation,
} from "../packages/long-term-memory/src/engine/packages/client/src/features/long-term-memory/vault/memory-links.ts";

const memory = (id: string, title: string, text: string, extra: Partial<LtmNote> = {}) =>
  ({
    id,
    title,
    type: "timeline_event",
    status: "active",
    createdAt: "2026-12-01T00:00:00.000Z",
    links: [],
    tags: [],
    keywords: [],
    sections: { summary: { text } },
    ...extra,
  }) as unknown as LtmNote;

// Keywords: a keyword both lists hold counts as generated, and a removed one counts nowhere.
const keywords = memory("k", "Keys", "", {
  keywords: ["lantern", "Harbor", "removed"],
  manualKeywords: ["storm", "harbor"],
  suppressedKeywords: ["removed"],
});
assert.deepEqual(activeKeywords(keywords), { manual: ["storm"], generated: ["lantern", "Harbor"] });
assert.deepEqual(activeKeywordValues(keywords), ["lantern", "Harbor", "storm"]);

// Linked list: this memory's own links first and removable, then one row for every link that lives on another memory.
const own = { target: "b", relation: "involves" } as const;
assert.deepEqual(
  linkedMemoryEntries(
    "a",
    [own],
    [
      memory("c", "C", "", {
        links: [
          { target: "a", relation: "caused_by" },
          { target: "b", relation: "involves" },
          { target: "a", relation: "blocks" },
        ],
      }),
    ],
  ),
  [
    { id: "b", relation: "involves", link: own },
    { id: "c", relation: "caused_by" },
    { id: "c", relation: "blocks" },
  ],
);

// Every relation but the app's own can be chosen, once.
assert.deepEqual([...LINK_RELATIONS, "extracted_from"].sort(), [...ltmLinkRelationSchema.options].sort());
assert.equal(usualLinkRelation("timeline_event", "timeline_event"), "caused_by");
assert.equal(usualLinkRelation("timeline_event", "world"), "occurred_in");
assert.equal(usualLinkRelation("character", "character"), "involves");

// Words: short and common ones say nothing, a possessive is its name, and a Korean word needs two letters.
assert.deepEqual([...memoryWords(memory("w", "Mira’s lantern", "It was with the old lantern. 등대 옆"))].sort(), [
  "lantern",
  "mira",
  "등대",
]);

// A contraction is its common first word, so two memories that only share one have nothing in common.
assert.deepEqual([...memoryWords(memory("c", "Didn't", "They’re sure it wouldn't isn't lantern"))].sort(), [
  "lantern",
  "sure",
]);
assert.deepEqual(
  linkSuggestions(memory("a", "Ann", "She didn't go."), [memory("b", "Bo", "He didn't ask.")]).get("b"),
  { score: 0, shared: [] },
);

// Suggested: rare shared words put a memory on top and are the ones shown; a source note comes last.
const from = memory("from", "The lighthouse key", "Mira hid the lighthouse key under the harbor stairs.");
const pool = [
  memory("harbor1", "Harbor market", "The harbor market opened.", { createdAt: "2026-12-05T00:00:00.000Z" }),
  memory("harbor2", "Harbor storm", "A storm hit the harbor."),
  memory("stairs", "Hidden stairs", "The stairs below the lighthouse."),
  memory("none", "A picnic", "Bread and plums.", { createdAt: "2026-12-09T00:00:00.000Z" }),
  memory("source", "Chat", "Mira lighthouse harbor stairs", {
    type: "source",
    createdAt: "2026-12-10T00:00:00.000Z",
  }),
];
const suggestions = linkSuggestions(from, pool);
const order = (sort: "suggested" | "newest" | "title") =>
  sortLinkCandidates(pool, sort, suggestions, (note) => note.title, "en").map((note) => note.id);
assert.deepEqual(order("suggested"), ["stairs", "harbor1", "harbor2", "none", "source"]);
assert.deepEqual([...suggestions.get("stairs")!.shared].sort(), ["lighthouse", "stairs"]);
assert.deepEqual(suggestions.get("harbor1")!.shared, ["harbor"]);
assert.deepEqual(suggestions.get("source"), { score: 0, shared: [] });
assert.deepEqual(order("newest").slice(0, 2), ["source", "none"]);
assert.deepEqual(order("title"), ["none", "source", "harbor1", "harbor2", "stairs"]);

// Search: every typed word has to be in the title, a keyword, the text or the type.
const search = memory("s", "Storm at sea", "The mast broke.", { keywords: [], manualKeywords: ["lantern"] });
assert.equal(matchesLinkSearch(search, "", []), true);
assert.equal(matchesLinkSearch(search, "MAST storm", []), true);
assert.equal(matchesLinkSearch(search, "lantern event", ["Storm at sea", "Event"]), true);
assert.equal(matchesLinkSearch(search, "storm anchor", []), false);

console.log("long-term-memory link picker regression OK");
