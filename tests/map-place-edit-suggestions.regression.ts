import assert from "node:assert/strict";
import type { SpatialContextDefinition, SpatialLocation } from "@marinara-engine/shared";
import {
  buildSpatialPlaceEditPrompt,
  readSpatialPlaceEdits,
} from "../packages/hierarchical-maps/src/engine/packages/server/src/services/spatial-context/ai-suggest";
import { applySpatialPlaceEdits } from "../packages/hierarchical-maps/src/engine/packages/maps-shared/src/ai-suggestions";

const place = (id: string, extra: Partial<SpatialLocation> = {}): SpatialLocation => ({
  id,
  parentId: null,
  name: id,
  kind: "place",
  description: "Plain.",
  lorebookEntryIds: ["entry"],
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
  startingLocationId: "id-school",
  locations: [
    place("id-school", { name: "School", modelMemory: "A hidden door.", icon: "🏫", placement: { x: 10, y: 20 } }),
    place("id-diner", { name: "Diner" }),
  ],
};
const places = definition.locations.map((location) => ({
  id: location.id,
  path: location.name,
  kind: location.kind,
  name: location.name,
  description: location.description,
  modelMemory: location.modelMemory ?? "",
  icon: location.icon ?? "",
}));

const prompt = buildSpatialPlaceEditPrompt({ places, fields: ["description", "icon"], request: "Make it winter." });
const [system, user] = prompt.messages.map(({ content }) => content);
assert.match(system!, /"place":"place_1","description":string,"icon":string/u);
assert.doesNotMatch(system!, /- name:|- modelMemory:/u, "Only the allowed fields are offered");
assert.match(user!, /Request:\nMake it winter\.$/u);
assert.ok(!user!.includes("id-school"), "The model sees short keys, never location IDs");

// Fields that were not allowed, unknown places, blanks, unchanged text and overlong text are dropped.
const read = (value: unknown) =>
  readSpatialPlaceEdits(value, { places, fields: ["description", "modelMemory", "icon"] });
const edits = read({
  places: [
    {
      place: "place_1",
      name: "Snow School",
      description: " Snow on the roof. ",
      modelMemory: "",
      icon: "Snowman ⛄!",
    },
    { place: "place_2", description: "Plain.", modelMemory: "Hot soup.", icon: "none" },
    { place: "place_7", description: "Nowhere" },
    "noise",
  ],
});
assert.deepEqual(edits, [
  { locationId: "id-school", field: "description", before: "Plain.", after: "Snow on the roof." },
  { locationId: "id-school", field: "icon", before: "🏫", after: "⛄" },
  { locationId: "id-diner", field: "modelMemory", before: "", after: "Hot soup." },
]);
assert.deepEqual(read({ places: [{ place: "place_1", description: "x".repeat(4_001) }] }), []);
// The flag of Scotland is one emoji made of a black flag and invisible letters.
const scotland = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";
assert.equal(read({ places: [{ place: "place_1", icon: scotland }] })[0]?.after, scotland);
// Words before the icon never cut it in half.
const firefighter = "\u{1F469}\u{1F3FD}\u200D\u{1F692}";
const explained = `${"x".repeat(60)}${firefighter}`;
assert.equal(read({ places: [{ place: "place_1", icon: explained }] })[0]?.after, firefighter);
assert.deepEqual(read({ places: [{ place: "place_1", icon: Array(40).fill("\u{1F469}").join("\u200D") }] }), []);
assert.deepEqual(read({ places: [] }), []);
assert.throws(() => read({ answer: "no" }), /no list of places/u);

// Only the edited fields change. Text the user changed in the meantime wins over the suggestion.
const before = structuredClone(definition);
const applied = applySpatialPlaceEdits(definition, edits);
assert.equal(applied.appliedCount, 3);
assert.deepEqual(definition, before);
assert.deepEqual(applied.definition, {
  ...before,
  locations: [
    { ...before.locations[0]!, description: "Snow on the roof.", icon: "⛄" },
    { ...before.locations[1]!, modelMemory: "Hot soup." },
  ],
});
const changed = structuredClone(definition);
changed.locations[0]!.description = "Written by hand.";
const partly = applySpatialPlaceEdits(changed, edits);
assert.equal(partly.appliedCount, 2);
assert.equal(partly.definition.locations[0]!.description, "Written by hand.");

console.log("World Maps place edit suggestion regression passed.");
