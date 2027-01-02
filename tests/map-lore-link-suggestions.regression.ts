import assert from "node:assert/strict";
import type { SpatialContextDefinition, SpatialLocation } from "@marinara-engine/shared";
import {
  buildSpatialLoreLinkPrompt,
  readSpatialLoreLinkSuggestions,
} from "../packages/hierarchical-maps/src/engine/packages/server/src/services/spatial-context/ai-suggest";
import { applySpatialLoreLinks } from "../packages/hierarchical-maps/src/engine/packages/maps-shared/src/ai-suggestions";
import {
  hierarchyOrderedActiveLocations,
  placesInScope,
  suggestionsForPlaces,
} from "../packages/hierarchical-maps/src/engine/packages/client/src/features/spatial-context/place-options";

const place = (id: string, parentId: string | null, extra: Partial<SpatialLocation> = {}): SpatialLocation => ({
  id,
  parentId,
  name: id,
  kind: "place",
  description: `About ${id}.`,
  lorebookEntryIds: [],
  childPresentation: "map",
  links: [],
  status: "active",
  sortOrder: 0,
  ...extra,
});
const definition: SpatialContextDefinition = {
  schemaVersion: 1,
  ownerMode: "roleplay",
  enabled: true,
  revision: 3,
  startingLocationId: "school",
  locations: [
    place("town", null, { sortOrder: 1 }),
    place("diner", "town"),
    place("school", null, { modelMemory: "SECRET" }),
    place("kitchen", "school", { lorebookEntryIds: ["entry-school"] }),
    place("ruin", "school", { status: "archived", sortOrder: 2 }),
    place("lab", "school", { sortOrder: 1 }),
  ],
};

// Scope: tree order, archived places left out, "everything inside" stops at the next neighbour.
const options = hierarchyOrderedActiveLocations(definition);
const ids = (locations: SpatialLocation[]) => locations.map(({ id }) => id);
assert.deepEqual(ids(placesInScope(options, "all", "")), ["school", "kitchen", "lab", "town", "diner"]);
assert.deepEqual(ids(placesInScope(options, "inside", "school")), ["school", "kitchen", "lab"]);
assert.deepEqual(ids(placesInScope(options, "inside", "town")), ["town", "diner"]);
assert.deepEqual(ids(placesInScope(options, "place", "school")), ["school"]);
assert.deepEqual(ids(placesInScope(options, "place", "gone")), []);
// An import moved the kitchen out of the school while its suggestion was open for review: it must not be applied unseen.
const moved = hierarchyOrderedActiveLocations({
  ...definition,
  locations: definition.locations.map((location) =>
    location.id === "kitchen" ? { ...location, parentId: "town" } : location,
  ),
});
assert.deepEqual(
  suggestionsForPlaces([{ locationId: "kitchen" }, { locationId: "lab" }], placesInScope(moved, "inside", "school")),
  [{ locationId: "lab" }],
);

const places = placesInScope(options, "all", "").map((location) => ({
  id: location.id,
  name: location.name,
  path: location.name,
  kind: location.kind,
  description: location.description,
  lorebookEntryIds: location.lorebookEntryIds,
  parentId: location.parentId,
  placesInside: location.id === "school" ? 2 : location.id === "town" ? 1 : 0,
  insideEntryIds: [] as string[],
  inheritedEntryIds: [] as string[],
}));
const entryIdsBySourceKey = new Map(
  ["entry-school", "entry-beast", "entry-maria", "entry-pie", "entry-jukebox"].map((id, index) => [
    `source_${index + 1}`,
    id,
  ]),
);
const prompt = buildSpatialLoreLinkPrompt({
  places,
  loreCatalog: "CATALOG",
  sourceKeysByEntryId: new Map(Array.from(entryIdsBySourceKey, ([key, id]) => [id, key])),
});
const user = prompt.messages[1]!.content;
assert.match(user, /"place":"place_2","path":"kitchen".*"alreadyLinked":\["source_1"\]/u);
assert.ok(user.includes("CATALOG"));
assert.ok(!user.includes("entry-school"), "The model sees short keys, never entry IDs");
assert.ok(!user.includes("SECRET"), "Linking does not send private memory");

// Unknown places and entries, repeats, existing links and a fourth link for one place are dropped.
const suggestions = readSpatialLoreLinkSuggestions(
  {
    links: [
      { place: "place_2", source: "source_1", reason: "Already linked" },
      { place: "place_3", source: "source_2", reason: "  Beast works\n here. " },
      { place: "place_3", source: "source_2", reason: "Twice" },
      { place: "place_9", source: "source_2", reason: "No such place" },
      { place: "place_3", source: "source_99", reason: "No such entry" },
      { place: "place_5", source: "source_3" },
      { place: "place_5", source: "source_4" },
      { place: "place_5", source: "source_5" },
      { place: "place_5", source: "source_1", reason: "One too many" },
      "noise",
    ],
  },
  { places, entryIdsBySourceKey },
);
assert.deepEqual(suggestions, [
  { locationId: "lab", entryId: "entry-beast", reason: "Beast works here." },
  { locationId: "diner", entryId: "entry-maria", reason: "" },
  { locationId: "diner", entryId: "entry-pie", reason: "" },
  { locationId: "diner", entryId: "entry-jukebox", reason: "" },
]);
// A place with 49 links has room for one more, not three.
const nearlyFull = [{ ...places[0]!, lorebookEntryIds: Array.from({ length: 49 }, (_, index) => `old-${index}`) }];
assert.deepEqual(
  readSpatialLoreLinkSuggestions(
    {
      links: [
        { place: "place_1", source: "source_2" },
        { place: "place_1", source: "source_3" },
      ],
    },
    { places: nearlyFull, entryIdsBySourceKey },
  ).map(({ entryId }) => entryId),
  ["entry-beast"],
);
// A long reason is cut before an emoji, not through it.
assert.equal(
  readSpatialLoreLinkSuggestions(
    { links: [{ place: "place_1", source: "source_2", reason: `${"a".repeat(158)}🏠🏠` }] },
    { places, entryIdsBySourceKey },
  )[0]?.reason,
  `${"a".repeat(158)}…`,
);
assert.deepEqual(readSpatialLoreLinkSuggestions({ links: [] }, { places, entryIdsBySourceKey }), []);
assert.throws(
  () => readSpatialLoreLinkSuggestions({ note: "no" }, { places, entryIdsBySourceKey }),
  /no list of links/u,
);

// "inside" goes to a place that has places in it, and spares those places the same link, whatever the order of the answer.
const ask = (links: unknown[], from = places) =>
  readSpatialLoreLinkSuggestions({ links }, { places: from, entryIdsBySourceKey }).map(
    ({ reason: _reason, ...link }) => link,
  );
assert.deepEqual(
  ask([
    { place: "place_3", source: "source_2" },
    { place: "place_1", source: "source_2", inside: true },
    { place: "place_4", source: "source_2" },
    { place: "place_5", source: "source_3", inside: true },
  ]),
  [
    { locationId: "school", entryId: "entry-beast", inside: true },
    { locationId: "town", entryId: "entry-beast" },
    { locationId: "diner", entryId: "entry-maria" },
  ],
);
// The same link twice, once with "inside", is one suggestion with it.
assert.deepEqual(
  ask([
    { place: "place_1", source: "source_2" },
    { place: "place_1", source: "source_2", inside: true },
    { place: "place_3", source: "source_2" },
  ]),
  [{ locationId: "school", entryId: "entry-beast", inside: true }],
);
// A link that is there already can be widened once. What a place gets from around it is never suggested for it.
const schoolLinked = places.map((entry) =>
  entry.id === "school"
    ? { ...entry, lorebookEntryIds: ["entry-school"] }
    : entry.id === "diner"
      ? { ...entry, inheritedEntryIds: ["entry-pie"] }
      : entry,
);
const widen = [
  { place: "place_1", source: "source_1", inside: true },
  { place: "place_3", source: "source_1" },
  { place: "place_5", source: "source_4" },
];
assert.deepEqual(ask(widen, schoolLinked), [{ locationId: "school", entryId: "entry-school", inside: true }]);
assert.deepEqual(
  ask(
    widen.slice(0, 1),
    schoolLinked.map((entry) => ({ ...entry, insideEntryIds: entry.lorebookEntryIds })),
  ),
  [],
);

// Applying adds to the end, keeps what was there, and leaves every other place and the input alone.
const before = structuredClone(definition);
const next = applySpatialLoreLinks(definition, [
  { locationId: "kitchen", entryId: "entry-pie" },
  { locationId: "kitchen", entryId: "entry-school" },
  { locationId: "gone", entryId: "entry-pie" },
]);
assert.deepEqual(definition, before);
assert.deepEqual(next.locations.find(({ id }) => id === "kitchen")!.lorebookEntryIds, ["entry-school", "entry-pie"]);
assert.deepEqual(
  next.locations.filter(({ id }) => id !== "kitchen"),
  before.locations.filter(({ id }) => id !== "kitchen"),
);

console.log("World Maps lore link suggestion regression passed.");
