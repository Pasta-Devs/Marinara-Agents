import assert from "node:assert/strict";
import type { SpatialContextDefinition, SpatialLocation } from "@marinara-engine/shared";
import {
  buildOwnerSpatialProjection,
  formatOwnerSpatialPrompt,
} from "../packages/hierarchical-maps/src/engine/packages/maps-shared/src/runtime-prompt";

const place = (
  id: string,
  parentId: string | null,
  name = id,
  status: "active" | "archived" = "active",
): SpatialLocation => ({
  id,
  parentId,
  name,
  kind: "place",
  description: "",
  lorebookEntryIds: [],
  childPresentation: "list",
  links: [],
  status,
  sortOrder: 0,
});

const knownBlock = (locations: SpatialLocation[]): string[] => {
  const definition: SpatialContextDefinition = {
    schemaVersion: 1,
    ownerMode: "roleplay",
    enabled: true,
    revision: 0,
    startingLocationId: locations[0]!.id,
    locations,
  };
  const prompt = formatOwnerSpatialPrompt(buildOwnerSpatialProjection("chat", definition, locations[0]!.id)!);
  const lines = prompt.split("\n");
  const start = lines.indexOf(
    "Known map locations (indented under the place that contains them; exact IDs in brackets):",
  );
  assert.ok(start >= 0, "the known-location header is missing");
  return lines.slice(
    start + 1,
    lines.findIndex((line) => line.startsWith("Treat this as")),
  );
};

// Depth first, two spaces per level, siblings in definition order even when a child is defined before its parent.
assert.deepEqual(
  knownBlock([
    place("earth", null, "Earth-616"),
    place("penthouse", "nyc", "Fel's Penthouse"),
    place("nyc", "earth", "New York City"),
    place("moon", null, "Moon"),
    place("boston", "earth", "Boston"),
  ]),
  [
    "- Earth-616 [earth]",
    "  - New York City [nyc]",
    "    - Fel's Penthouse [penthouse]",
    "  - Boston [boston]",
    "- Moon [moon]",
  ],
);

// An archived place is not listed, and its active children keep their full path at the top level.
assert.deepEqual(
  knownBlock([
    place("earth", null, "Earth"),
    place("wing", "earth", "Old Wing", "archived"),
    place("lab", "wing", "Lab"),
    place("bench", "lab", "Bench"),
  ]),
  ["- Earth [earth]", "- Earth > Old Wing > Lab [lab]", "  - Bench [bench]"],
);

// Names are XML-escaped on their own line and inside a full path.
assert.deepEqual(
  knownBlock([
    place("root", null, "Salt & <Pepper"),
    place("child", "root", "A <B> & C"),
    place("gone", "root", "Gone & Lost", "archived"),
    place("orphan", "gone", "Nook"),
  ]),
  [
    "- Salt &amp; &lt;Pepper [root]",
    "  - A &lt;B> &amp; C [child]",
    "- Salt &amp; &lt;Pepper > Gone &amp; Lost > Nook [orphan]",
  ],
);

// The first 100 active places are listed once each; a child whose parent was cut keeps its full path.
const capped = knownBlock([
  place("root", null, "Root"),
  place("early", "late", "Early"),
  ...Array.from({ length: 98 }, (_, index) => place(`room-${index}`, "root", `Room ${index}`)),
  place("late", "root", "Late"),
  place("later", "root", "Later"),
]);
assert.equal(capped.length, 101);
assert.equal(capped.at(-1), "- 2 additional known locations omitted.");
assert.ok(capped.includes("- Root > Late > Early [early]"));
assert.equal(new Set(capped.slice(0, -1).map((line) => line.slice(line.lastIndexOf("[")))).size, 100);

// A cyclic parent chain has no top, but must neither loop nor drop a place.
const cyclic = knownBlock([place("start", null, "Start"), place("a", "b", "A"), place("b", "a", "B")]);
assert.equal(cyclic.length, 3);
for (const id of ["start", "a", "b"]) assert.equal(cyclic.filter((line) => line.endsWith(`[${id}]`)).length, 1);

console.log("World Maps known-location tree regression passed.");
