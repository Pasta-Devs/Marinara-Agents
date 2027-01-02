import assert from "node:assert/strict";
import type { SpatialContextDefinition, SpatialLocation } from "@marinara-engine/shared";
import { remapPortableLoreInside } from "../packages/hierarchical-maps/src/engine/packages/client/src/features/spatial-context/portable-lore";
import { duplicateSpatialSubtree } from "../packages/hierarchical-maps/src/engine/packages/client/src/features/spatial-context/editor-state";
import {
  estimatedLoreTokensByPlace,
  placesNewlyOverLoreBudget,
  readableLoreEntries,
} from "../packages/hierarchical-maps/src/engine/packages/client/src/features/spatial-context/lore-budget";
import {
  applyLoreTidyProposals,
  createSpatialLoreResolver,
  findLoreTidyProposals,
  setLoreInside,
} from "../packages/hierarchical-maps/src/engine/packages/maps-shared/src/lore-inside";
import {
  copyHierarchyProfileLocations,
  createSpatialSharedWorldData,
  defaultHierarchyProfile,
  instantiateSpatialSharedWorld,
  normalizeHierarchyProfile,
  withLocationHierarchyType,
} from "../packages/hierarchical-maps/src/engine/packages/maps-shared/src/maps-model";
import { buildOwnerSpatialProjection } from "../packages/hierarchical-maps/src/engine/packages/maps-shared/src/runtime-prompt";

const place = (
  id: string,
  parentId: string | null,
  lorebookEntryIds: string[] = [],
  extra: Partial<SpatialLocation> = {},
): SpatialLocation => ({
  id,
  parentId,
  name: id,
  kind: "place",
  description: "",
  lorebookEntryIds,
  childPresentation: "list",
  links: [],
  status: "active",
  sortOrder: 0,
  ...extra,
});
const map = (locations: SpatialLocation[]): SpatialContextDefinition => ({
  schemaVersion: 1,
  ownerMode: "roleplay",
  enabled: true,
  revision: 1,
  startingLocationId: locations[0]!.id,
  locations,
});

const definition = map([
  place("town", null, ["town-history"]),
  place("school", "town", ["school", "headmistress"]),
  place("floor", "school", ["floor-rules"]),
  place("kitchen", "floor", ["cook", "school"]),
  place("lab", "floor", ["beast"]),
  place("diner", "town", ["maria"]),
]);
const plain = defaultHierarchyProfile(definition);
const reads = (locationId: string, profile = plain, source = definition) =>
  buildOwnerSpatialProjection("chat", source, locationId, null, profile)!.lorebookEntryIds;

// Off by default: only what the place links itself, and a profile without the field, which older versions can read.
assert.deepEqual(reads("lab"), ["beast"]);
assert.deepEqual(buildOwnerSpatialProjection("chat", definition, "lab")!.lorebookEntryIds, ["beast"]);
assert.ok(!("loreInside" in normalizeHierarchyProfile(plain, definition)));

// On: every depth inside, own links first, then the nearest place, nothing twice, neighbours untouched.
let profile = setLoreInside(plain, "school", "school", true);
profile = setLoreInside(profile, "floor", "floor-rules", true);
assert.deepEqual(reads("lab", profile), ["beast", "floor-rules", "school"]);
assert.deepEqual(reads("kitchen", profile), ["cook", "school", "floor-rules"]);
assert.deepEqual(reads("school", profile), ["school", "headmistress"]);
assert.deepEqual(reads("diner", profile), ["maria"]);
assert.deepEqual(createSpatialLoreResolver(definition, profile).inherited("lab"), [
  { entryId: "floor-rules", fromLocationId: "floor" },
  { entryId: "school", fromLocationId: "school" },
]);
// Off again leaves no trace.
assert.deepEqual(setLoreInside(setLoreInside(plain, "school", "school", true), "school", "school", false), plain);

// An archived place passes nothing on, but does not block what comes from further out. A parent loop ends.
const archivedFloor = map(
  definition.locations.map((location) => (location.id === "floor" ? { ...location, status: "archived" } : location)),
);
assert.deepEqual(reads("lab", profile, archivedFloor), ["beast", "school"]);
const loop = map([place("a", "b", ["one"]), place("b", "a", ["two"])]);
assert.deepEqual(createSpatialLoreResolver(loop, { loreInside: { a: ["one"], b: ["two"] } }).entryIds("a"), [
  "one",
  "two",
]);
// Place IDs that are also names of built-in object members.
assert.deepEqual(
  createSpatialLoreResolver(map([place("constructor", null, ["x"]), place("in", "constructor")]), {
    loreInside: {},
  }).entryIds("in"),
  [],
);

// A flag lives only as long as its link: detached, unknown entry, removed place. The order never matters.
const detached = map(
  definition.locations.map((location) =>
    location.id === "school" ? { ...location, lorebookEntryIds: ["headmistress"] } : location,
  ),
);
assert.deepEqual(reads("lab", profile, detached), ["beast", "floor-rules"]);
assert.deepEqual(normalizeHierarchyProfile(profile, detached).loreInside, { floor: ["floor-rules"] });
assert.equal(
  JSON.stringify(
    normalizeHierarchyProfile(
      { ...plain, loreInside: { gone: ["x"], floor: ["floor-rules"], school: ["school"] } },
      definition,
    ),
  ),
  JSON.stringify(normalizeHierarchyProfile(profile, definition)),
);
// A field from a newer version costs that field, not the user's own place types.
const custom = withLocationHierarchyType(
  { ...plain, mode: "custom", types: [...plain.types, { id: "lair", label: "Lair", baseKind: "place" }] },
  "lab",
  "lair",
);
const fromNewer = normalizeHierarchyProfile({ ...custom, somethingNewer: true }, definition);
assert.equal(fromNewer.locationTypeIds.lab, "lair");
assert.ok(!("somethingNewer" in fromNewer));

// Shared worlds keep the flags and the place IDs, both ways.
const shared = createSpatialSharedWorldData(definition, profile);
const linked = instantiateSpatialSharedWorld(shared, "game", 4);
assert.deepEqual(linked.hierarchyProfile.loreInside, { school: ["school"], floor: ["floor-rules"] });
assert.deepEqual(reads("lab", linked.hierarchyProfile, linked.definition), ["beast", "floor-rules", "school"]);

// Import: the flag follows the entry to its new ID, place by place. An entry that stays unresolved keeps its flag.
const bundle = {
  schemaVersion: 1,
  mode: "linked-entries",
  books: [],
  references: [
    { locationId: "school", originalEntryId: "school", entryKey: "entry-1" },
    { locationId: "floor", originalEntryId: "floor-rules", entryKey: null },
  ],
} as never;
const imported = remapPortableLoreInside(profile, bundle, new Map([["entry-1", "new-school"]]));
assert.deepEqual((imported as typeof profile).loreInside, { school: ["new-school"], floor: ["floor-rules"] });
assert.deepEqual(remapPortableLoreInside(plain, bundle, new Map()), plain);
assert.equal(remapPortableLoreInside(null, bundle, new Map()), null);
assert.deepEqual(remapPortableLoreInside({ loreInside: { a: "broken" } }, bundle, new Map()), {
  loreInside: { a: "broken" },
});

// A duplicated place keeps its flags and its own type.
const copy = duplicateSpatialSubtree(definition, "floor")!;
const copied = copyHierarchyProfileLocations(
  { ...custom, loreInside: profile.loreInside },
  copy.copyIdByOriginalId,
  copy.definition,
);
assert.deepEqual(copied.loreInside![copy.rootId], ["floor-rules"]);
assert.equal(copied.locationTypeIds[copy.copyIdByOriginalId.get("lab")!], "lair");
assert.deepEqual(copied.loreInside!.floor, ["floor-rules"]);

// Tidy links: one link where it saves the most, every place that newly gets the entry is named, nobody loses one.
const campus = map([
  place("world", null),
  place("city", "world", ["school"]),
  place("campus", "world", ["school"]),
  place("hall", "campus", ["school", "portrait"]),
  place("library", "campus", ["school"]),
  place("gym", "campus", ["school"]),
  place("attic", "campus"),
  place("ruin", "campus", ["school"], { status: "archived" }),
  place("moon", "world"),
  place("crater", "moon", ["portrait"]),
]);
const campusProfile = defaultHierarchyProfile(campus);
const proposals = findLoreTidyProposals(campus, campusProfile);
assert.deepEqual(proposals, [
  {
    entryId: "school",
    locationId: "campus",
    removedLocationIds: ["hall", "library", "gym"],
    gainedLocationIds: ["attic"],
  },
]);
const everyPlaceReads = (source: SpatialContextDefinition, sourceProfile: typeof plain) => {
  const resolver = createSpatialLoreResolver(source, sourceProfile);
  return new Map(source.locations.map(({ id }) => [id, new Set(resolver.entryIds(id))]));
};
const beforeCampus = structuredClone(campus);
const tidy = applyLoreTidyProposals(campus, campusProfile, proposals);
assert.deepEqual(campus, beforeCampus);
const after = everyPlaceReads(tidy.definition, tidy.hierarchyProfile);
for (const [id, entryIds] of everyPlaceReads(campus, campusProfile)) {
  const gained = Array.from(after.get(id)!).filter((entryId) => !entryIds.has(entryId));
  assert.deepEqual(
    Array.from(entryIds).filter((entryId) => !after.get(id)!.has(entryId)),
    [],
    `${id} loses nothing`,
  );
  assert.deepEqual(gained, id === "attic" ? ["school"] : []);
}
assert.deepEqual(tidy.definition.locations.find(({ id }) => id === "ruin")!.lorebookEntryIds, ["school"]);
assert.deepEqual(findLoreTidyProposals(tidy.definition, tidy.hierarchyProfile), [], "Tidying twice changes nothing");
// Links that an "Everywhere inside" link already covers are offered without any place gaining something.
assert.deepEqual(findLoreTidyProposals(campus, setLoreInside(campusProfile, "campus", "school", true)), [
  { entryId: "school", locationId: "campus", removedLocationIds: ["hall", "library", "gym"], gainedLocationIds: [] },
]);
// A place without its own link can take the one link, but a place that is full cannot.
const siblings = (parentLinks: string[]) =>
  map([
    place("wing", null, parentLinks),
    place("a", "wing", ["x"]),
    place("b", "wing", ["x"]),
    place("c", "wing", ["x"]),
  ]);
const wing = siblings([]);
assert.equal(findLoreTidyProposals(wing, defaultHierarchyProfile(wing))[0]!.locationId, "wing");
const fullWing = siblings(Array.from({ length: 50 }, (_, index) => `old-${index}`));
assert.deepEqual(findLoreTidyProposals(fullWing, defaultHierarchyProfile(fullWing)), []);

// The token estimate counts inherited entries, and names only the places a change pushes over the limit.
const entryById = new Map([
  ["beast", { content: "b".repeat(4_000) }],
  ["school", { content: "s".repeat(6_000) }],
  ["cook", { content: "c".repeat(4_000) }],
]);
const tokensBefore = estimatedLoreTokensByPlace(definition, plain, entryById);
const tokensAfter = estimatedLoreTokensByPlace(definition, profile, entryById);
assert.equal(tokensBefore.get("lab"), 1_000);
assert.equal(tokensAfter.get("lab"), 2_500);
assert.deepEqual(placesNewlyOverLoreBudget(tokensBefore, tokensAfter), ["lab"], "The kitchen was over before");
// What the narrator cannot get does not count: an entry that is off, and everything in a book that is off for this chat.
const entry = (id: string, lorebookId: string, enabled = true) => ({
  id,
  lorebookId,
  enabled,
  content: "x".repeat(400),
});
const readable = readableLoreEntries(
  [entry("beast", "bestiary"), entry("school", "bestiary", false), entry("cook", "excluded")],
  [{ id: "bestiary" }],
);
assert.deepEqual(Array.from(readable.keys()), ["beast"]);
assert.equal(estimatedLoreTokensByPlace(definition, profile, readable).get("lab"), 100);

console.log("World Maps Everywhere inside regression passed.");
