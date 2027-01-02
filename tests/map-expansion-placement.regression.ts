import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import type { SpatialContextDefinition, SpatialLocation } from "@marinara-engine/shared";
import { resolveSpatialRoute } from "@marinara-engine/shared";

// The map drafting module needs nanoid only to make new IDs, and this repository does not install it.
const nanoidStub = new URL("./fixtures/nanoid.cjs", pathToFileURL(__filename)).href;
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    specifier === "nanoid"
      ? { url: nanoidStub, format: "commonjs", shortCircuit: true }
      : nextResolve(specifier, context),
});

async function main() {
  const { buildSpatialMapExpansionPrompt, normalizeSpatialMapExpansionPlan } =
    await import("../packages/hierarchical-maps/src/engine/packages/server/src/services/spatial-context/ai-draft");

  const place = (id: string, parentId: string | null, extra: Partial<SpatialLocation> = {}): SpatialLocation => ({
    id,
    parentId,
    name: id,
    kind: "region",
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
    startingLocationId: "town",
    locations: [
      place("earth-616", null, { modelMemory: "SECRET-616" }),
      place("county", "earth-616", { placement: { x: 50, y: 50 } }),
      place("town", "county", { kind: "settlement", placement: { x: 20, y: 20 } }),
      place("school", "county", { kind: "building", placement: { x: 80, y: 80 } }),
    ],
  };

  type Link = { targetKey: string; label: string; bidirectional: boolean; state: string };
  const plan = (links: Link[] = []) => ({
    locations: [
      { key: "new-top", parentKey: null, name: "New Top", kind: "region", childPresentation: "list", links },
      {
        key: "new-inner",
        parentKey: "new-top",
        name: "New Inner",
        kind: "place",
        childPresentation: "list",
        links: [],
      },
    ],
  });
  const expand = (targetLocationId: string, placement?: "inside" | "beside", links?: Link[]) => {
    const result = normalizeSpatialMapExpansionPlan(plan(links), {
      definition,
      targetLocationId,
      placement,
      size: "small",
    });
    assert.deepEqual(result.locations.slice(0, definition.locations.length), definition.locations);
    const top = result.locations.find((location) => location.name === "New Top")!;
    const inner = result.locations.find((location) => location.name === "New Inner")!;
    assert.equal(inner.parentId, top.id);
    return { result, top, inner };
  };

  // Without a placement the new places still go inside.
  assert.equal(expand("earth-616").top.parentId, "earth-616");
  assert.equal(expand("earth-616", "inside").top.parentId, "earth-616");

  // Next to the top place: a second top place, reachable through one crossing.
  const world = expand("earth-616", "beside");
  assert.equal(world.top.parentId, null);
  assert.equal(world.top.placement, undefined);
  assert.deepEqual(world.top.links, [
    { targetId: "earth-616", label: "Crossing", bidirectional: true, state: "available" },
  ]);
  assert.ok(resolveSpatialRoute(world.result, "town", world.inner.id));
  assert.ok(resolveSpatialRoute(world.result, world.inner.id, "town"));

  // The model's own crossing is kept, and a blocked one does not get an open one beside it.
  const portal = expand("earth-616", "beside", [
    { targetKey: "earth-616", label: "Rift", bidirectional: true, state: "available" },
  ]);
  assert.deepEqual(
    portal.top.links.map(({ label }) => label),
    ["Rift"],
  );
  const sealed = expand("earth-616", "beside", [
    { targetKey: "earth-616", label: "Sealed Rift", bidirectional: true, state: "blocked" },
  ]);
  assert.equal(sealed.top.links.length, 1);
  assert.equal(resolveSpatialRoute(sealed.result, "town", sealed.inner.id), null);

  // A crossing to another world is no way from the chosen one.
  const definitionWithTwin = {
    ...definition,
    locations: [
      ...definition.locations.map((location) =>
        location.id === "earth-616"
          ? {
              ...location,
              links: [{ targetId: "twin", label: "Wall", bidirectional: true, state: "blocked" as const }],
            }
          : location,
      ),
      place("twin", null),
    ],
  };
  const toTwin = plan([{ targetKey: "twin", label: "Tunnel", bidirectional: true, state: "available" }]);
  const between = normalizeSpatialMapExpansionPlan(toTwin, {
    definition: definitionWithTwin,
    targetLocationId: "earth-616",
    placement: "beside",
    size: "small",
  });
  assert.deepEqual(
    between.locations.find(({ name }) => name === "New Top")!.links.map(({ targetId }) => targetId),
    ["twin", "earth-616"],
  );

  // Next to a nested place: the same parent, linked to the chosen neighbor and not to the nearest one.
  for (const neighbor of ["town", "school"]) {
    const { top } = expand(neighbor, "beside");
    assert.equal(top.parentId, "county");
    assert.ok(top.placement);
    assert.deepEqual(
      top.links.map(({ targetId }) => targetId),
      [neighbor],
    );
  }

  const promptFor = (targetLocationId: string, placement?: "inside" | "beside") =>
    buildSpatialMapExpansionPrompt({ definition, targetLocationId, placement, size: "small", sourceContext: "" })
      .messages.map(({ content }) => content)
      .join("\n");
  const inside = promptFor("earth-616");
  assert.equal(inside, promptFor("earth-616", "inside"));
  assert.ok(inside.includes("SECRET-616") && !inside.includes("placeNextTo"));
  const beside = promptFor("earth-616", "beside");
  assert.ok(beside.includes("Top level of the map") && beside.includes('go next to "earth-616"'));
  assert.ok(!beside.includes("SECRET-616"), "the neighbor's private memory stays out of the prompt");

  assert.throws(() => expand("missing", "beside"), /active location/);
  const chain = Array.from({ length: 20 }, (_, index) => place(`level-${index}`, index ? `level-${index - 1}` : null));
  const deep = { ...definition, startingLocationId: "level-0", locations: chain };
  const single = { locations: [plan().locations[0]] };
  const atLimit = { definition: deep, targetLocationId: "level-19", size: "small" as const };
  assert.throws(() => normalizeSpatialMapExpansionPlan(single, atLimit), /maximum nesting depth/);
  assert.equal(
    normalizeSpatialMapExpansionPlan(single, { ...atLimit, placement: "beside" }).locations.at(-1)!.parentId,
    "level-18",
  );

  console.info("map expansion placement: inside, beside and top level OK");
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
