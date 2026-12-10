import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const definitions = JSON.parse(
  await readFile(new URL("../packages/inventory-tracker/agents.json", import.meta.url), "utf8"),
);
assert.equal(definitions.length, 1);
const [tracker] = definitions;
assert.equal(tracker.id, "inventory-tracker");
assert.equal(tracker.category, "tracker");
assert.equal(tracker.phase, "post_processing");
assert.equal(tracker.defaultInjectAsSection, true);

const prompt = tracker.defaultPromptTemplate;
for (const contract of [
  '"currencies"',
  '"equipped"',
  '"inventory"',
  "Output only changed groups using updates and removed",
  "Omit locked rows from updates and removed",
  "never also in inventory",
  "Only a new item may omit qty for 1",
]) {
  assert.ok(prompt.includes(contract), `Prompt is missing contract: ${contract}`);
}

for (const packageId of ["world-state", "character-tracker", "custom-tracker", "inventory-tracker", "persona-stats"]) {
  const [definition] = JSON.parse(
    await readFile(new URL(`../packages/${packageId}/agents.json`, import.meta.url), "utf8"),
  );
  const prompt = definition.defaultPromptTemplate;
  assert.doesNotMatch(prompt, /tracker_incremental_updates|Legacy full-output|Without that host marker/);
  assert.match(prompt, /"updates":/);
  assert.match(prompt, /return \{\} (?:for no changes|if nothing changed)/);
  const manifest = JSON.parse(
    await readFile(new URL(`../packages/${packageId}/manifest.json`, import.meta.url), "utf8"),
  );
  assert.equal(manifest.schemaVersion, 2);
  // Persona Stats 1.2.0 sends pools, outfit and customFields, which the host saves from capability API 1.854.
  assert.deepEqual(manifest.capabilityApi, { major: 1, minor: packageId === "persona-stats" ? 854 : 852 });
  if (packageId === "persona-stats") {
    // The host cuts a switched-off field by its schema key, so each field keeps its own top-level entry.
    for (const key of ["stats", "pools", "status", "outfit", "customFields"])
      assert.match(prompt, new RegExp(`\n  "${key}": `));
  }
}
// #2077: the Engine reads only the group keys, so a bare root envelope is dropped.
const nestedExample = prompt.match(/lantern: (\{.*?\})\. Every update and removal sits under its group/);
assert.ok(nestedExample, "Prompt shows the incremental shape nested under each group");
const nested = JSON.parse(nestedExample[1]);
assert.deepEqual(Object.keys(nested), ["currencies", "equipped", "inventory"]);
for (const group of Object.values(nested)) assert.ok(Array.isArray(group.updates), "each group nests its updates");
assert.deepEqual(nested.inventory.removed, ["Lantern"]);
assert.match(prompt, /never put "updates" or "removed" at the top level/);
assert.match(prompt, /Every existing quantity change MUST include qty, including qty:1/);
assert.match(prompt, /Only new items may omit qty for 1/);
const example = JSON.parse(prompt.split("Schema:\n")[1].split("\nRules:")[0]);
assert.equal(typeof example.inventory.updates[0].description, "string");
assert.equal(typeof example.inventory.updates[0].location, "string");
assert.match(prompt, /never invent item properties or storage locations/);
assert.match(prompt, /Omit unchanged details/);

console.log("Inventory Tracker package contract regression passed.");
